import { describe, expect, it } from 'vitest';
import { getChapterById, getChapterVolatility } from '../../data/ncertCatalog';
import { ChapterStudyState, DoubtItem, LogEntry, MistakeItem } from '../../types/models';
import {
  buildDeterministicFallbackPlan,
  computeChapterVolatilityProfile,
  evaluateChapterRevisionStatus,
  getRevisionScheduleBuckets,
  isChapterEligibleForRevision,
  recordChapterRevisionLogic,
  selectRevisionCandidatesForPrompt,
} from '../revisionLogic';

describe('revisionLogic', () => {
  const todayKey = '2026-12-01';

  it('auto-enrolls chapters by coverage threshold, log count, PYQs, or revision history and respects manual override', () => {
    // Below all thresholds -> not eligible
    expect(
      isChapterEligibleForRevision({
        progress: {
          chapterId: 'phy-12-ray-optics',
          subjectId: 'physics',
          coveragePercent: 20,
          coverageSource: 'manual',
          completedPyqYears: [2024],
          updatedAt: 1000,
        },
        learningLogCount: 1,
      })
    ).toBe(false);

    // Coverage >= 35% -> eligible
    expect(
      isChapterEligibleForRevision({
        progress: {
          chapterId: 'phy-12-ray-optics',
          subjectId: 'physics',
          coveragePercent: 35,
          coverageSource: 'ai',
          completedPyqYears: [],
          updatedAt: 1000,
        },
        learningLogCount: 0,
      })
    ).toBe(true);

    // 2+ Learning logs -> eligible even with 0% coverage
    expect(isChapterEligibleForRevision({ learningLogCount: 2 })).toBe(true);

    // 2+ PYQ years -> eligible
    expect(
      isChapterEligibleForRevision({
        progress: {
          chapterId: 'phy-12-ray-optics',
          subjectId: 'physics',
          coveragePercent: 10,
          coverageSource: 'ai',
          completedPyqYears: [2024, 2023],
          updatedAt: 1000,
        },
        learningLogCount: 0,
      })
    ).toBe(true);

    // Explicit pause override wins even when coverage is 80%
    expect(
      isChapterEligibleForRevision({
        progress: {
          chapterId: 'phy-12-ray-optics',
          subjectId: 'physics',
          coveragePercent: 80,
          coverageSource: 'manual',
          completedPyqYears: [2024, 2023, 2022],
          revisionEnrolled: false,
          updatedAt: 1000,
        },
        learningLogCount: 5,
      })
    ).toBe(false);

    // Explicit enroll override wins even with 0% coverage and 0 logs
    expect(
      isChapterEligibleForRevision({
        progress: {
          chapterId: 'bio-11-the-living-world',
          subjectId: 'biology',
          coveragePercent: 0,
          coverageSource: 'manual',
          completedPyqYears: [],
          revisionEnrolled: true,
          updatedAt: 1000,
        },
        learningLogCount: 0,
      })
    ).toBe(true);
  });

  it('computes volatility from static NCERT metadata plus personal mistakes, doubts, and pending PYQs', () => {
    const highStaticChap = getChapterById('phy-12-ray-optics')!;
    const lowStaticChap = getChapterById('bio-11-the-living-world')!;
    const mediumStaticChap = getChapterById('phy-12-current-electricity')!;

    expect(getChapterVolatility(highStaticChap)).toBe('high');
    expect(getChapterVolatility(lowStaticChap)).toBe('low');
    expect(getChapterVolatility(mediumStaticChap)).toBe('medium');

    const lowClean = computeChapterVolatilityProfile({ chapter: lowStaticChap });
    expect(lowClean.level).toBe('low');
    expect(lowClean.score).toBe(0);

    const highWithSignals = computeChapterVolatilityProfile({
      chapter: highStaticChap,
      progress: {
        chapterId: highStaticChap.id,
        subjectId: 'physics',
        coveragePercent: 70,
        coverageSource: 'manual',
        completedPyqYears: [2024],
        updatedAt: 1000,
      },
      mistakes: [
        {
          id: 'm1',
          subjectId: 'physics',
          chapterId: highStaticChap.id,
          title: 'Lens maker sign slip',
          mistakeText: 'Flipped R2 sign',
          correctionNote: 'R2 < 0 for biconvex lens',
          mistakeType: 'formula',
          status: 'active',
          repeatCount: 2,
          source: 'manual',
          createdAt: 1000,
          updatedAt: 1000,
        },
        {
          id: 'm2',
          subjectId: 'physics',
          chapterId: highStaticChap.id,
          title: 'Fixed mistake ignored',
          mistakeText: 'Already fixed',
          correctionNote: '',
          mistakeType: 'ncert_trap',
          status: 'fixed',
          repeatCount: 3,
          source: 'manual',
          createdAt: 1000,
          updatedAt: 1000,
        },
      ],
      doubts: [
        {
          id: 'd1',
          subjectId: 'physics',
          chapterId: highStaticChap.id,
          title: 'Prism minimum deviation',
          questionText: 'When does i = e happen?',
          status: 'open',
          resolutionNote: '',
          source: 'manual',
          createdAt: 1000,
          updatedAt: 1000,
        },
      ],
    });

    // 35 (high static) + 18 (formula) + 15 (repeated) + 10 (open doubt) + 12 (PYQs pending) = 90
    expect(highWithSignals.level).toBe('high');
    expect(highWithSignals.score).toBe(90);
    expect(highWithSignals.reasons).toContain('High-volatility NCERT');
    expect(highWithSignals.reasons).toContain('1× Formula Mistake');
    expect(highWithSignals.reasons).toContain('Repeated mistake');
    expect(highWithSignals.reasons).toContain('1 Open Doubt');
    expect(highWithSignals.reasons).toContain('PYQs pending');
  });

  it('computes confidence-based spaced repetition intervals and shortens intervals for high-volatility chapters', () => {
    // Medium volatility, R0 -> R1
    const shakyR1 = recordChapterRevisionLogic({
      chapterId: 'phy-12-current-electricity',
      volatilityLevel: 'medium',
      confidence: 'shaky',
      todayKey,
      now: 1000,
    });
    expect(shakyR1.revisionCount).toBe(1);
    expect(shakyR1.revisionIntervalDays).toBe(2);
    expect(shakyR1.nextDueDateKey).toBe('2026-12-03');
    expect(shakyR1.lastConfidence).toBe('shaky');

    const okayR1Med = recordChapterRevisionLogic({
      chapterId: 'phy-12-current-electricity',
      volatilityLevel: 'medium',
      confidence: 'okay',
      todayKey,
      now: 1000,
    });
    expect(okayR1Med.revisionIntervalDays).toBe(3);
    expect(okayR1Med.nextDueDateKey).toBe('2026-12-04');

    const solidR1Med = recordChapterRevisionLogic({
      chapterId: 'phy-12-current-electricity',
      volatilityLevel: 'medium',
      confidence: 'solid',
      todayKey,
      now: 1000,
    });
    expect(solidR1Med.revisionIntervalDays).toBe(4);
    expect(solidR1Med.nextDueDateKey).toBe('2026-12-05');

    // Progressing R1 -> R2 with 'okay': medium = 7d, high volatility = round(7 * 0.75) = 5d, low = round(7 * 1.15) = 8d
    const okayR2Med = recordChapterRevisionLogic({
      chapterId: 'phy-12-current-electricity',
      existing: okayR1Med,
      volatilityLevel: 'medium',
      confidence: 'okay',
      todayKey: '2026-12-04',
      now: 2000,
    });
    expect(okayR2Med.revisionCount).toBe(2);
    expect(okayR2Med.revisionIntervalDays).toBe(7);

    const okayR2High = recordChapterRevisionLogic({
      chapterId: 'phy-12-ray-optics',
      existing: { ...okayR1Med, chapterId: 'phy-12-ray-optics' },
      volatilityLevel: 'high',
      confidence: 'okay',
      todayKey: '2026-12-04',
      now: 2000,
    });
    expect(okayR2High.revisionIntervalDays).toBe(5);
    expect(okayR2High.revisionIntervalDays!).toBeLessThan(okayR2Med.revisionIntervalDays!);

    const solidR2High = recordChapterRevisionLogic({
      chapterId: 'phy-12-ray-optics',
      existing: { ...okayR1Med, chapterId: 'phy-12-ray-optics' },
      volatilityLevel: 'high',
      confidence: 'solid',
      todayKey: '2026-12-04',
      now: 2000,
    });
    expect(solidR2High.revisionIntervalDays).toBe(7);
    expect(solidR2High.revisionIntervalDays!).toBeGreaterThan(okayR2High.revisionIntervalDays!);
  });

  it('buckets eligible chapters into overdue, dueToday, next7Days, later, and unrevisedStudied', () => {
    const chapterProgress: Record<string, ChapterStudyState> = {
      // Overdue R1 chapter (due Nov 28, 3d overdue)
      'phy-12-ray-optics': {
        chapterId: 'phy-12-ray-optics',
        subjectId: 'physics',
        coveragePercent: 75,
        coverageSource: 'ai',
        completedPyqYears: [2024, 2023],
        revisionCount: 1,
        lastRevisedDateKey: '2026-11-25',
        nextDueDateKey: '2026-11-28',
        revisionIntervalDays: 3,
        lastConfidence: 'okay',
        updatedAt: 1000,
      },
      // Due today R2 chapter
      'chem-12-electrochemistry': {
        chapterId: 'chem-12-electrochemistry',
        subjectId: 'chemistry',
        coveragePercent: 60,
        coverageSource: 'manual',
        completedPyqYears: [],
        revisionCount: 2,
        lastRevisedDateKey: '2026-11-26',
        nextDueDateKey: todayKey,
        revisionIntervalDays: 5,
        lastConfidence: 'okay',
        updatedAt: 1000,
      },
      // Next 7 days R2 chapter (due Dec 5)
      'bio-12-principles-of-inheritance': {
        chapterId: 'bio-12-principles-of-inheritance',
        subjectId: 'biology',
        coveragePercent: 80,
        coverageSource: 'manual',
        completedPyqYears: [],
        revisionCount: 2,
        lastRevisedDateKey: '2026-11-30',
        nextDueDateKey: '2026-12-05',
        revisionIntervalDays: 5,
        lastConfidence: 'solid',
        updatedAt: 1000,
      },
      // Later R3 chapter (due Dec 20)
      'bio-11-the-living-world': {
        chapterId: 'bio-11-the-living-world',
        subjectId: 'biology',
        coveragePercent: 95,
        coverageSource: 'manual',
        completedPyqYears: [],
        revisionCount: 3,
        lastRevisedDateKey: '2026-11-30',
        nextDueDateKey: '2026-12-20',
        revisionIntervalDays: 20,
        lastConfidence: 'solid',
        updatedAt: 1000,
      },
      // Unrevised R0 chapter studied on Nov 29 -> implied due Nov 30 (overdue 1d)
      'chem-11-chemical-bonding': {
        chapterId: 'chem-11-chemical-bonding',
        subjectId: 'chemistry',
        coveragePercent: 50,
        coverageSource: 'manual',
        completedPyqYears: [],
        updatedAt: 1000,
      },
    };

    const logs: LogEntry[] = [
      {
        id: 'log_cb',
        dateKey: '2026-11-29',
        title: 'Studied VSEPR and hybridization',
        category: 'Learning',
        subjectId: 'chemistry',
        chapterId: 'chem-11-chemical-bonding',
        source: 'manual',
        linkedTaskId: null,
        createdAt: 1000,
        updatedAt: 1000,
      },
    ];

    const buckets = getRevisionScheduleBuckets({
      chapterProgress,
      logs,
      mistakes: [],
      doubts: [],
      todayKey,
    });

    expect(buckets.eligibleStatuses).toHaveLength(5);
    expect(buckets.overdue.map((s) => s.chapter.id)).toEqual(
      expect.arrayContaining(['phy-12-ray-optics', 'chem-11-chemical-bonding'])
    );
    expect(buckets.dueToday.map((s) => s.chapter.id)).toEqual(['chem-12-electrochemistry']);
    expect(buckets.next7Days.map((s) => s.chapter.id)).toEqual([
      'bio-12-principles-of-inheritance',
    ]);
    expect(buckets.later.map((s) => s.chapter.id)).toEqual(['bio-11-the-living-world']);
    expect(buckets.unrevisedStudied.map((s) => s.chapter.id)).toEqual(['chem-11-chemical-bonding']);

    const cbStatus = evaluateChapterRevisionStatus({
      chapter: getChapterById('chem-11-chemical-bonding')!,
      progress: chapterProgress['chem-11-chemical-bonding'],
      logs,
      mistakes: [],
      doubts: [],
      todayKey,
    });
    expect(cbStatus.nextDueDateKey).toBe('2026-11-30');
    expect(cbStatus.daysOverdue).toBe(1);
    expect(cbStatus.health).toBe('overdue');
  });

  it('selects prompt candidates with mistake/doubt context and builds a deterministic offline fallback plan', () => {
    const chapterProgress: Record<string, ChapterStudyState> = {
      'phy-12-ray-optics': {
        chapterId: 'phy-12-ray-optics',
        subjectId: 'physics',
        coveragePercent: 65,
        coverageSource: 'manual',
        completedPyqYears: [2024],
        updatedAt: 1000,
      },
      'bio-11-plant-kingdom': {
        chapterId: 'bio-11-plant-kingdom',
        subjectId: 'biology',
        coveragePercent: 55,
        coverageSource: 'manual',
        completedPyqYears: [],
        updatedAt: 1000,
      },
    };
    const mistakes: MistakeItem[] = [
      {
        id: 'm1',
        subjectId: 'physics',
        chapterId: 'phy-12-ray-optics',
        title: 'Mirror magnification sign',
        mistakeText: 'Used +v/u',
        correctionNote: 'Mirror m = -v/u',
        mistakeType: 'formula',
        status: 'active',
        repeatCount: 2,
        source: 'manual',
        createdAt: 1000,
        updatedAt: 1000,
      },
    ];
    const doubts: DoubtItem[] = [];

    const candidates = selectRevisionCandidatesForPrompt({
      chapterProgress,
      logs: [],
      mistakes,
      doubts,
      todayKey,
    });

    expect(candidates).toHaveLength(2);
    const phyCand = candidates.find((c) => c.chapterId === 'phy-12-ray-optics')!;
    expect(phyCand.activeMistakes[0].correctionNote).toBe('Mirror m = -v/u');

    const fallbackPlan = buildDeterministicFallbackPlan({
      dateKey: todayKey,
      budget: 'standard',
      candidates,
      now: 5000,
    });

    expect(fallbackPlan.modelUsed).toBe('offline-deterministic');
    expect(fallbackPlan.items).toHaveLength(2);
    const phyItem = fallbackPlan.items.find((i) => i.chapterId === 'phy-12-ray-optics')!;
    expect(phyItem.mode).toBe('mistake_patch');
    expect(phyItem.directive).toContain('Mirror m = -v/u');
  });
});
