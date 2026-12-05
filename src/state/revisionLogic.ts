import {
  ChapterVolatility,
  NcertChapter,
  STUDY_SUBJECTS,
  StudySubjectId,
  getActiveChapters,
  getChapterById,
  getChapterVolatility,
  getSubjectMeta,
  isLearningCategoryName,
} from '../data/ncertCatalog';
import {
  ChapterStudyState,
  DEFAULT_REVISION_COVERAGE_THRESHOLD,
  DailyRevisionPlan,
  DoubtItem,
  LogEntry,
  MistakeItem,
  REVISION_BUDGET_META,
  RevisionActionMode,
  RevisionBudgetPreset,
  RevisionChecklistItem,
  RevisionConfidence,
} from '../types/models';
import { addDaysToDateKey, createId, parseDateKey, toDateKey } from '../utils/date';

const MS_PER_DAY = 1000 * 60 * 60 * 24;

export const REVISION_INTERVAL_LADDER = [1, 3, 7, 15, 30] as const;

export const VOLATILITY_MULTIPLIER: Record<ChapterVolatility, number> = {
  high: 0.75,
  medium: 1.0,
  low: 1.15,
};

export type RevisionScheduleBucketName = 'overdue' | 'dueToday' | 'next7Days' | 'later';
export type RevisionRetentionHealth = 'fresh' | 'due_soon' | 'overdue';

export interface ChapterVolatilityProfile {
  level: ChapterVolatility;
  score: number;
  reasons: string[];
}

export interface ChapterRevisionStatus {
  chapter: NcertChapter;
  progress?: ChapterStudyState;
  eligible: boolean;
  learningLogCount: number;
  coveragePercent: number;
  revisionCount: number;
  lastRevisedDateKey?: string;
  lastActivityDateKey?: string;
  nextDueDateKey?: string;
  daysUntilDue: number | null;
  daysOverdue: number;
  daysSinceLastRevision: number | null;
  daysSinceLastActivity: number | null;
  scheduleBucket: RevisionScheduleBucketName | null;
  health: RevisionRetentionHealth;
  volatility: ChapterVolatilityProfile;
  urgencyScore: number;
  activeMistakeCount: number;
  openDoubtCount: number;
}

export interface RevisionScheduleBuckets {
  eligibleStatuses: ChapterRevisionStatus[];
  overdue: ChapterRevisionStatus[];
  dueToday: ChapterRevisionStatus[];
  next7Days: ChapterRevisionStatus[];
  later: ChapterRevisionStatus[];
  unrevisedStudied: ChapterRevisionStatus[];
  healthCounts: {
    fresh: number;
    dueSoon: number;
    overdue: number;
  };
}

export interface RevisionPromptCandidate {
  chapterId: string;
  subjectId: StudySubjectId;
  classLevel: number;
  chapterTitle: string;
  coveragePercent: number;
  revisionCount: number;
  lastRevisedDateKey?: string;
  nextDueDateKey?: string;
  daysOverdue: number;
  daysUntilDue: number | null;
  daysSinceLastActivity: number | null;
  urgencyScore: number;
  volatilityLevel: ChapterVolatility;
  volatilityScore: number;
  volatilityReasons: string[];
  completedPyqCount: number;
  hasPyqTracker: boolean;
  activeMistakes: Array<{
    title: string;
    mistakeType: MistakeItem['mistakeType'];
    repeatCount: number;
    correctionNote: string;
  }>;
  openDoubts: Array<{
    title: string;
    pyqYear?: number | null;
  }>;
}

/**
 * Signed whole-day difference (toDateKey - fromDateKey) using DST-safe local noon parsing.
 */
export function diffDaysBetweenDateKeys(fromDateKey: string, toDateKeyStr: string): number {
  const fromMs = parseDateKey(fromDateKey).getTime();
  const toMs = parseDateKey(toDateKeyStr).getTime();
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

/**
 * Determines whether a chapter should be actively tracked in the Revision Planner.
 */
export function isChapterEligibleForRevision(params: {
  progress?: ChapterStudyState;
  learningLogCount?: number;
  threshold?: number;
}): boolean {
  const { progress, learningLogCount = 0 } = params;
  const threshold = params.threshold ?? DEFAULT_REVISION_COVERAGE_THRESHOLD;

  if (progress?.revisionEnrolled === false) return false;
  if (progress?.revisionEnrolled === true) return true;

  const coverage = progress?.coveragePercent ?? 0;
  const pyqCount = progress?.completedPyqYears?.length ?? 0;
  const revisionCount = progress?.revisionCount ?? 0;

  return coverage >= threshold || learningLogCount >= 2 || pyqCount >= 2 || revisionCount > 0;
}

/**
 * Combines static NCERT chapter volatility with personal Strike signals (active formula/trap
 * mistakes, repeated mistakes, open doubts, and pending PYQ practice).
 */
export function computeChapterVolatilityProfile(params: {
  chapter: NcertChapter;
  progress?: ChapterStudyState;
  mistakes?: MistakeItem[];
  doubts?: DoubtItem[];
}): ChapterVolatilityProfile {
  const { chapter, progress } = params;
  const staticVolatility = getChapterVolatility(chapter);
  const reasons: string[] = [];

  let score = staticVolatility === 'high' ? 35 : staticVolatility === 'medium' ? 15 : 0;
  if (staticVolatility === 'high') {
    reasons.push('High-volatility NCERT');
  }

  const activeMistakes = (params.mistakes ?? []).filter(
    (m) => m.chapterId === chapter.id && m.status === 'active'
  );
  const openDoubts = (params.doubts ?? []).filter(
    (d) => d.chapterId === chapter.id && d.status === 'open'
  );

  let formulaCount = 0;
  let trapCount = 0;
  let repeatedCount = 0;
  for (const m of activeMistakes) {
    if (m.mistakeType === 'formula') formulaCount += 1;
    if (m.mistakeType === 'ncert_trap') trapCount += 1;
    if (m.repeatCount >= 2) repeatedCount += 1;
  }

  const formulaTrapTotal = formulaCount + trapCount;
  if (formulaTrapTotal > 0) {
    score += Math.min(36, formulaTrapTotal * 18);
    if (formulaCount > 0 && trapCount > 0) {
      reasons.push(`${formulaTrapTotal}× Formula/Trap Mistake`);
    } else if (formulaCount > 0) {
      reasons.push(`${formulaCount}× Formula Mistake`);
    } else {
      reasons.push(`${trapCount}× NCERT Trap`);
    }
  }

  if (repeatedCount > 0) {
    score += Math.min(30, repeatedCount * 15);
    reasons.push(
      repeatedCount === 1 ? 'Repeated mistake' : `${repeatedCount}× Repeated Mistakes`
    );
  }

  if (openDoubts.length > 0) {
    score += Math.min(20, openDoubts.length * 10);
    reasons.push(`${openDoubts.length} Open ${openDoubts.length === 1 ? 'Doubt' : 'Doubts'}`);
  }

  const subjectMeta = getSubjectMeta(chapter.subjectId);
  if (
    subjectMeta.hasPyqTracker &&
    (progress?.coveragePercent ?? 0) >= 60 &&
    (progress?.completedPyqYears?.length ?? 0) < 3
  ) {
    score += 12;
    reasons.push('PYQs pending');
  }

  const level: ChapterVolatility = score >= 35 ? 'high' : score >= 15 ? 'medium' : 'low';
  return { level, score, reasons };
}

/**
 * Evaluates a single NCERT chapter's revision status, due bucket, retention health, and urgency.
 */
export function evaluateChapterRevisionStatus(params: {
  chapter: NcertChapter;
  progress?: ChapterStudyState;
  logs: LogEntry[];
  mistakes: MistakeItem[];
  doubts: DoubtItem[];
  todayKey: string;
  threshold?: number;
}): ChapterRevisionStatus {
  const { chapter, progress, logs, mistakes, doubts, todayKey, threshold } = params;

  let learningLogCount = 0;
  let latestLearningDateKey: string | undefined;
  for (const entry of logs) {
    if (entry.chapterId !== chapter.id || !isLearningCategoryName(entry.category)) continue;
    learningLogCount += 1;
    if (!latestLearningDateKey || entry.dateKey > latestLearningDateKey) {
      latestLearningDateKey = entry.dateKey;
    }
  }

  const chapterActiveMistakes = mistakes.filter(
    (m) => m.chapterId === chapter.id && m.status === 'active'
  );
  const chapterOpenDoubts = doubts.filter((d) => d.chapterId === chapter.id && d.status === 'open');

  const eligible = isChapterEligibleForRevision({
    progress,
    learningLogCount,
    threshold,
  });

  const volatility = computeChapterVolatilityProfile({
    chapter,
    progress,
    mistakes: chapterActiveMistakes,
    doubts: chapterOpenDoubts,
  });

  const revisionCount = progress?.revisionCount ?? 0;
  const lastRevisedDateKey = progress?.lastRevisedDateKey;
  let lastActivityDateKey: string | undefined;
  if (lastRevisedDateKey && latestLearningDateKey) {
    lastActivityDateKey =
      lastRevisedDateKey >= latestLearningDateKey ? lastRevisedDateKey : latestLearningDateKey;
  } else {
    lastActivityDateKey = lastRevisedDateKey ?? latestLearningDateKey;
  }

  let nextDueDateKey: string | undefined = progress?.nextDueDateKey;
  if (eligible && !nextDueDateKey) {
    if (revisionCount === 0) {
      nextDueDateKey = addDaysToDateKey(lastActivityDateKey || todayKey, 1);
    } else if (lastRevisedDateKey) {
      nextDueDateKey = addDaysToDateKey(lastRevisedDateKey, progress?.revisionIntervalDays ?? 3);
    } else {
      nextDueDateKey = todayKey;
    }
  }

  const daysUntilDue =
    eligible && nextDueDateKey ? diffDaysBetweenDateKeys(todayKey, nextDueDateKey) : null;
  const daysOverdue = daysUntilDue !== null && daysUntilDue < 0 ? Math.abs(daysUntilDue) : 0;
  const daysSinceLastRevision = lastRevisedDateKey
    ? Math.max(0, diffDaysBetweenDateKeys(lastRevisedDateKey, todayKey))
    : null;
  const daysSinceLastActivity = lastActivityDateKey
    ? Math.max(0, diffDaysBetweenDateKeys(lastActivityDateKey, todayKey))
    : null;

  let scheduleBucket: RevisionScheduleBucketName | null = null;
  let health: RevisionRetentionHealth = 'fresh';
  if (eligible && nextDueDateKey) {
    const sevenDaysAheadKey = addDaysToDateKey(todayKey, 7);
    const twoDaysAheadKey = addDaysToDateKey(todayKey, 2);

    if (nextDueDateKey < todayKey) {
      scheduleBucket = 'overdue';
      health = 'overdue';
    } else if (nextDueDateKey === todayKey) {
      scheduleBucket = 'dueToday';
      health = 'due_soon';
    } else if (nextDueDateKey <= sevenDaysAheadKey) {
      scheduleBucket = 'next7Days';
      health = nextDueDateKey <= twoDaysAheadKey ? 'due_soon' : 'fresh';
    } else {
      scheduleBucket = 'later';
      health = 'fresh';
    }
  }

  let urgencyScore = 0;
  if (eligible) {
    if (daysOverdue > 0) {
      urgencyScore += 50 + Math.min(60, daysOverdue * 8);
    } else if (daysUntilDue === 0) {
      urgencyScore += 35;
    } else if (daysUntilDue === 1) {
      urgencyScore += 18;
    } else if (daysUntilDue === 2) {
      urgencyScore += 10;
    }

    if (revisionCount === 0) {
      urgencyScore += 24;
    }
    if (progress?.lastConfidence === 'shaky') {
      urgencyScore += 14;
    }
    urgencyScore += volatility.score;
    if (daysSinceLastActivity !== null && daysSinceLastActivity > 0) {
      urgencyScore += Math.min(18, Math.round(daysSinceLastActivity * 1.5));
    }
  }

  return {
    chapter,
    progress,
    eligible,
    learningLogCount,
    coveragePercent: progress?.coveragePercent ?? 0,
    revisionCount,
    lastRevisedDateKey,
    lastActivityDateKey,
    nextDueDateKey,
    daysUntilDue,
    daysOverdue,
    daysSinceLastRevision,
    daysSinceLastActivity,
    scheduleBucket,
    health,
    volatility,
    urgencyScore,
    activeMistakeCount: chapterActiveMistakes.length,
    openDoubtCount: chapterOpenDoubts.length,
  };
}

function compareByUrgencyDesc(a: ChapterRevisionStatus, b: ChapterRevisionStatus): number {
  if (b.urgencyScore !== a.urgencyScore) return b.urgencyScore - a.urgencyScore;
  if (a.nextDueDateKey && b.nextDueDateKey && a.nextDueDateKey !== b.nextDueDateKey) {
    return a.nextDueDateKey.localeCompare(b.nextDueDateKey);
  }
  return a.chapter.id.localeCompare(b.chapter.id);
}

function compareByDueDateAsc(a: ChapterRevisionStatus, b: ChapterRevisionStatus): number {
  if (a.nextDueDateKey && b.nextDueDateKey && a.nextDueDateKey !== b.nextDueDateKey) {
    return a.nextDueDateKey.localeCompare(b.nextDueDateKey);
  }
  return compareByUrgencyDesc(a, b);
}

/**
 * Classifies all eligible NCERT chapters into Overdue, Due Today, Next 7 Days, Later,
 * and Unrevised Studied (R0) buckets plus Retention health counts.
 */
export function getRevisionScheduleBuckets(params: {
  chapterProgress: Record<string, ChapterStudyState>;
  logs: LogEntry[];
  mistakes: MistakeItem[];
  doubts: DoubtItem[];
  todayKey: string;
  includeArchived?: boolean;
  threshold?: number;
}): RevisionScheduleBuckets {
  const {
    chapterProgress,
    logs,
    mistakes,
    doubts,
    todayKey,
    includeArchived = false,
    threshold,
  } = params;

  const chapters = getActiveChapters(includeArchived);

  // Pre-group logs, mistakes, and doubts by chapterId for O(N) performance
  const logsByChapter = new Map<string, LogEntry[]>();
  for (const entry of logs) {
    if (!entry.chapterId || !isLearningCategoryName(entry.category)) continue;
    const list = logsByChapter.get(entry.chapterId);
    if (list) list.push(entry);
    else logsByChapter.set(entry.chapterId, [entry]);
  }

  const mistakesByChapter = new Map<string, MistakeItem[]>();
  for (const m of mistakes) {
    if (!m.chapterId || m.status !== 'active') continue;
    const list = mistakesByChapter.get(m.chapterId);
    if (list) list.push(m);
    else mistakesByChapter.set(m.chapterId, [m]);
  }

  const doubtsByChapter = new Map<string, DoubtItem[]>();
  for (const d of doubts) {
    if (!d.chapterId || d.status !== 'open') continue;
    const list = doubtsByChapter.get(d.chapterId);
    if (list) list.push(d);
    else doubtsByChapter.set(d.chapterId, [d]);
  }

  const eligibleStatuses: ChapterRevisionStatus[] = [];
  const overdue: ChapterRevisionStatus[] = [];
  const dueToday: ChapterRevisionStatus[] = [];
  const next7Days: ChapterRevisionStatus[] = [];
  const later: ChapterRevisionStatus[] = [];
  const unrevisedStudied: ChapterRevisionStatus[] = [];
  const healthCounts = { fresh: 0, dueSoon: 0, overdue: 0 };

  for (const chapter of chapters) {
    const status = evaluateChapterRevisionStatus({
      chapter,
      progress: chapterProgress[chapter.id],
      logs: logsByChapter.get(chapter.id) ?? [],
      mistakes: mistakesByChapter.get(chapter.id) ?? [],
      doubts: doubtsByChapter.get(chapter.id) ?? [],
      todayKey,
      threshold,
    });

    if (!status.eligible) continue;

    eligibleStatuses.push(status);

    if (status.scheduleBucket === 'overdue') overdue.push(status);
    else if (status.scheduleBucket === 'dueToday') dueToday.push(status);
    else if (status.scheduleBucket === 'next7Days') next7Days.push(status);
    else later.push(status);

    if (status.revisionCount === 0) {
      unrevisedStudied.push(status);
    }

    if (status.health === 'overdue') healthCounts.overdue += 1;
    else if (status.health === 'due_soon') healthCounts.dueSoon += 1;
    else healthCounts.fresh += 1;
  }

  eligibleStatuses.sort(compareByUrgencyDesc);
  overdue.sort(compareByUrgencyDesc);
  dueToday.sort(compareByUrgencyDesc);
  next7Days.sort(compareByDueDateAsc);
  later.sort(compareByDueDateAsc);
  unrevisedStudied.sort(compareByUrgencyDesc);

  return {
    eligibleStatuses,
    overdue,
    dueToday,
    next7Days,
    later,
    unrevisedStudied,
    healthCounts,
  };
}

/**
 * Selects up to `maxPerSubject` (default 6) top-priority eligible chapters per PCB subject
 * with compact study, mistake, and doubt context for Gemini checklist generation.
 */
export function selectRevisionCandidatesForPrompt(params: {
  chapterProgress: Record<string, ChapterStudyState>;
  logs: LogEntry[];
  mistakes: MistakeItem[];
  doubts: DoubtItem[];
  todayKey: string;
  includeArchived?: boolean;
  threshold?: number;
  subjectOnly?: StudySubjectId;
  maxPerSubject?: number;
}): RevisionPromptCandidate[] {
  const maxPerSubject = params.maxPerSubject ?? 6;
  const buckets = getRevisionScheduleBuckets({
    chapterProgress: params.chapterProgress,
    logs: params.logs,
    mistakes: params.mistakes,
    doubts: params.doubts,
    todayKey: params.todayKey,
    includeArchived: params.includeArchived,
    threshold: params.threshold,
  });

  const subjectsToInclude: StudySubjectId[] = params.subjectOnly
    ? [params.subjectOnly]
    : STUDY_SUBJECTS.map((s) => s.id);

  const candidates: RevisionPromptCandidate[] = [];

  for (const subjectId of subjectsToInclude) {
    const subjectMeta = getSubjectMeta(subjectId);
    const subjectStatuses = buckets.eligibleStatuses
      .filter((s) => s.chapter.subjectId === subjectId)
      .slice(0, maxPerSubject);

    for (const status of subjectStatuses) {
      const topMistakes = params.mistakes
        .filter((m) => m.chapterId === status.chapter.id && m.status === 'active')
        .sort((a, b) => {
          if (b.repeatCount !== a.repeatCount) return b.repeatCount - a.repeatCount;
          const aHigh = a.mistakeType === 'formula' || a.mistakeType === 'ncert_trap' ? 1 : 0;
          const bHigh = b.mistakeType === 'formula' || b.mistakeType === 'ncert_trap' ? 1 : 0;
          if (bHigh !== aHigh) return bHigh - aHigh;
          return b.updatedAt - a.updatedAt;
        })
        .slice(0, 3)
        .map((m) => ({
          title: m.title,
          mistakeType: m.mistakeType,
          repeatCount: m.repeatCount,
          correctionNote: m.correctionNote,
        }));

      const topDoubts = params.doubts
        .filter((d) => d.chapterId === status.chapter.id && d.status === 'open')
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 2)
        .map((d) => ({
          title: d.title,
          pyqYear: d.pyqYear,
        }));

      candidates.push({
        chapterId: status.chapter.id,
        subjectId: status.chapter.subjectId,
        classLevel: status.chapter.classLevel,
        chapterTitle: status.chapter.title,
        coveragePercent: status.coveragePercent,
        revisionCount: status.revisionCount,
        lastRevisedDateKey: status.lastRevisedDateKey,
        nextDueDateKey: status.nextDueDateKey,
        daysOverdue: status.daysOverdue,
        daysUntilDue: status.daysUntilDue,
        daysSinceLastActivity: status.daysSinceLastActivity,
        urgencyScore: status.urgencyScore,
        volatilityLevel: status.volatility.level,
        volatilityScore: status.volatility.score,
        volatilityReasons: status.volatility.reasons,
        completedPyqCount: status.progress?.completedPyqYears?.length ?? 0,
        hasPyqTracker: subjectMeta.hasPyqTracker,
        activeMistakes: topMistakes,
        openDoubts: topDoubts,
      });
    }
  }

  return candidates;
}

export type ExamCompressionTier = 'normal' | 'sprint' | 'final_month' | 'final_stretch';

export interface ExamCompressionProfile {
  tier: ExamCompressionTier;
  daysUntilExam: number;
  maxIntervalDays: number;
  intervalMultiplier: number;
  examLabel: string;
  label: string;
}

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Computes the exam-countdown compression tier and interval scaling for a target exam date.
 * Returns null if targetExamDateKey is unset, invalid, or today/past (daysUntilExam <= 0).
 */
export function getExamCompressionProfile(
  todayKey: string,
  targetExamDateKey?: string,
  targetExamLabel?: string
): ExamCompressionProfile | null {
  if (!targetExamDateKey || !DATE_KEY_PATTERN.test(targetExamDateKey)) {
    return null;
  }

  const daysUntilExam = diffDaysBetweenDateKeys(todayKey, targetExamDateKey);
  if (daysUntilExam <= 0) {
    return null;
  }

  const examLabel = targetExamLabel?.trim() || 'Exam';

  if (daysUntilExam > 60) {
    return {
      tier: 'normal',
      daysUntilExam,
      maxIntervalDays: 45,
      intervalMultiplier: 1.0,
      examLabel,
      label: `${daysUntilExam}d to ${examLabel}`,
    };
  }
  if (daysUntilExam >= 31) {
    return {
      tier: 'sprint',
      daysUntilExam,
      maxIntervalDays: 14,
      intervalMultiplier: 0.75,
      examLabel,
      label: `${daysUntilExam}d left · Sprint`,
    };
  }
  if (daysUntilExam >= 15) {
    return {
      tier: 'final_month',
      daysUntilExam,
      maxIntervalDays: 7,
      intervalMultiplier: 0.55,
      examLabel,
      label: `${daysUntilExam}d left · Final Lap`,
    };
  }
  return {
    tier: 'final_stretch',
    daysUntilExam,
    maxIntervalDays: 4,
    intervalMultiplier: 0.4,
    examLabel,
    label: `${daysUntilExam}d left · Final Stretch`,
  };
}

/**
 * Computes the next spaced-repetition interval (in days) given prior revision state,
 * chapter volatility level, recall confidence, and optional target exam date compression.
 */
export function computeNextRevisionIntervalDays(params: {
  existing?: ChapterStudyState;
  volatilityLevel: ChapterVolatility;
  confidence: RevisionConfidence;
  todayKey?: string;
  targetExamDateKey?: string;
}): number {
  const { existing, volatilityLevel, confidence } = params;

  let intervalDays: number;
  if (confidence === 'shaky') {
    intervalDays = 2;
  } else {
    const currentCount = existing?.revisionCount ?? 0;
    // R0 uses ladder[0] (1d) as its implied initial post-study window, so completing R1
    // advances to ladder[1] (3d), R2 -> 7d, R3 -> 15d, R4+ -> 30d.
    // If the prior revision was shaky, step gently to ladder[1] (3d) instead of jumping far ahead.
    const ladderIndex =
      existing?.lastConfidence === 'shaky'
        ? 1
        : Math.min(REVISION_INTERVAL_LADDER.length - 1, currentCount + 1);

    const baseDays = REVISION_INTERVAL_LADDER[ladderIndex];
    const multiplier = VOLATILITY_MULTIPLIER[volatilityLevel];

    if (confidence === 'okay') {
      intervalDays = Math.max(1, Math.min(35, Math.round(baseDays * multiplier)));
    } else {
      // 'solid'
      intervalDays = Math.max(2, Math.min(45, Math.round(baseDays * multiplier * 1.4)));
    }
  }

  if (params.targetExamDateKey) {
    const profile = getExamCompressionProfile(
      params.todayKey ?? toDateKey(),
      params.targetExamDateKey
    );
    if (profile && profile.tier !== 'normal') {
      const cap = Math.min(profile.maxIntervalDays, Math.max(1, profile.daysUntilExam - 1));
      return Math.max(1, Math.min(cap, Math.round(intervalDays * profile.intervalMultiplier)));
    }
  }

  return intervalDays;
}

/**
 * Records a completed revision for a chapter and computes its updated spaced-repetition schedule.
 */
export function recordChapterRevisionLogic(params: {
  chapterId: string;
  existing?: ChapterStudyState;
  volatilityLevel?: ChapterVolatility;
  confidence: RevisionConfidence;
  todayKey?: string;
  targetExamDateKey?: string;
  now?: number;
}): ChapterStudyState {
  const now = params.now ?? Date.now();
  const todayKey = params.todayKey ?? toDateKey(new Date(now));
  const chapter = getChapterById(params.chapterId);
  const volatilityLevel = params.volatilityLevel ?? getChapterVolatility(chapter);
  const subjectId = chapter?.subjectId ?? params.existing?.subjectId ?? 'physics';

  const nextIntervalDays = computeNextRevisionIntervalDays({
    existing: params.existing,
    volatilityLevel,
    confidence: params.confidence,
    todayKey,
    targetExamDateKey: params.targetExamDateKey,
  });

  const nextDueDateKey = addDaysToDateKey(todayKey, nextIntervalDays);

  return {
    ...(params.existing ?? {}),
    chapterId: chapter?.id ?? params.chapterId,
    subjectId,
    coveragePercent: params.existing?.coveragePercent ?? 0,
    coverageSource: params.existing?.coverageSource ?? 'ai',
    completedPyqYears: params.existing?.completedPyqYears ?? [],
    revisionCount: (params.existing?.revisionCount ?? 0) + 1,
    lastRevisedDateKey: todayKey,
    nextDueDateKey,
    revisionIntervalDays: nextIntervalDays,
    lastConfidence: params.confidence,
    updatedAt: now,
  };
}

export interface RebalanceOverdueResult {
  nextChapterProgress: Record<string, ChapterStudyState>;
  changedStates: ChapterStudyState[];
  rebalancedCount: number;
  spreadDays: number;
}

/**
 * Redistributes all overdue eligible chapters (both R1+ overdue and overdue R0 unrevised)
 * across upcoming days starting at todayKey, interleaving PCB subjects while placing the
 * most urgent chapters first and respecting an optional target exam date ceiling.
 */
export function rebalanceOverdueChaptersLogic(params: {
  chapterProgress: Record<string, ChapterStudyState>;
  logs: LogEntry[];
  mistakes: MistakeItem[];
  doubts: DoubtItem[];
  todayKey: string;
  includeArchived?: boolean;
  threshold?: number;
  spreadDays?: number;
  targetExamDateKey?: string;
  now?: number;
}): RebalanceOverdueResult {
  const now = params.now ?? Date.now();
  const buckets = getRevisionScheduleBuckets({
    chapterProgress: params.chapterProgress,
    logs: params.logs,
    mistakes: params.mistakes,
    doubts: params.doubts,
    todayKey: params.todayKey,
    includeArchived: params.includeArchived,
    threshold: params.threshold,
  });

  const overdue = buckets.overdue;
  if (overdue.length === 0) {
    return {
      nextChapterProgress: params.chapterProgress,
      changedStates: [],
      rebalancedCount: 0,
      spreadDays: 0,
    };
  }

  let effectiveSpreadDays =
    params.spreadDays !== undefined && Number.isFinite(params.spreadDays)
      ? Math.max(1, Math.min(14, Math.round(params.spreadDays)))
      : Math.min(7, Math.max(3, Math.ceil(overdue.length / 2)));

  if (params.targetExamDateKey && DATE_KEY_PATTERN.test(params.targetExamDateKey)) {
    const daysUntilExam = diffDaysBetweenDateKeys(params.todayKey, params.targetExamDateKey);
    if (daysUntilExam > 1) {
      effectiveSpreadDays = Math.min(effectiveSpreadDays, Math.max(2, daysUntilExam - 1));
    } else if (daysUntilExam === 1) {
      effectiveSpreadDays = 1;
    }
  }

  // Group overdue items by subject (already sorted by urgencyScore desc within each subject)
  const queuesBySubject = new Map<StudySubjectId, ChapterRevisionStatus[]>();
  for (const status of overdue) {
    const subj = status.chapter.subjectId;
    const queue = queuesBySubject.get(subj);
    if (queue) queue.push(status);
    else queuesBySubject.set(subj, [status]);
  }

  // Round-robin interleave subjects, ordering each round by highest-urgency remaining head item
  const interleaved: ChapterRevisionStatus[] = [];
  while (interleaved.length < overdue.length) {
    const activeSubjects = Array.from(queuesBySubject.entries())
      .filter(([, q]) => q.length > 0)
      .sort((a, b) => compareByUrgencyDesc(a[1][0], b[1][0]));

    for (const [, queue] of activeSubjects) {
      const next = queue.shift();
      if (next) interleaved.push(next);
    }
  }

  const nextChapterProgress: Record<string, ChapterStudyState> = { ...params.chapterProgress };
  const changedStates: ChapterStudyState[] = [];

  interleaved.forEach((status, index) => {
    const dayOffset = Math.min(
      effectiveSpreadDays - 1,
      Math.floor((index * effectiveSpreadDays) / interleaved.length)
    );
    const nextDueDateKey = addDaysToDateKey(params.todayKey, dayOffset);
    const existing = params.chapterProgress[status.chapter.id];

    const updatedState: ChapterStudyState = existing
      ? {
          ...existing,
          nextDueDateKey,
          updatedAt: now,
        }
      : {
          chapterId: status.chapter.id,
          subjectId: status.chapter.subjectId,
          coveragePercent: 0,
          coverageSource: 'ai',
          completedPyqYears: [],
          nextDueDateKey,
          updatedAt: now,
        };

    nextChapterProgress[status.chapter.id] = updatedState;
    changedStates.push(updatedState);
  });

  return {
    nextChapterProgress,
    changedStates,
    rebalancedCount: changedStates.length,
    spreadDays: effectiveSpreadDays,
  };
}

/**
 * Generates a concrete, usable DailyRevisionPlan deterministically offline when no Gemini API key
 * is configured.
 */
export function buildDeterministicFallbackPlan(params: {
  dateKey: string;
  budget: RevisionBudgetPreset;
  candidates: RevisionPromptCandidate[];
  subjectOnly?: StudySubjectId;
  now?: number;
}): DailyRevisionPlan {
  const now = params.now ?? Date.now();
  const { dateKey, budget, candidates, subjectOnly } = params;

  const targetMinutes = REVISION_BUDGET_META[budget].targetMinutes;
  const maxPerSubject = subjectOnly
    ? budget === 'deep'
      ? 3
      : 2
    : budget === 'light'
    ? 1
    : budget === 'standard'
    ? 2
    : 3;

  const subjectsToBuild: StudySubjectId[] = subjectOnly
    ? [subjectOnly]
    : STUDY_SUBJECTS.map((s) => s.id);

  const selectedCandidates: RevisionPromptCandidate[] = [];
  for (const subj of subjectsToBuild) {
    const subjCandidates = candidates
      .filter((c) => c.subjectId === subj)
      .sort((a, b) => b.urgencyScore - a.urgencyScore)
      .slice(0, maxPerSubject);
    selectedCandidates.push(...subjCandidates);
  }

  const perItemMinutes =
    selectedCandidates.length > 0
      ? Math.max(
          8,
          Math.min(
            20,
            Math.round(
              (subjectOnly ? Math.min(35, Math.round(targetMinutes * 0.5)) : targetMinutes) /
                selectedCandidates.length
            )
          )
        )
      : 10;

  const items: RevisionChecklistItem[] = selectedCandidates.map((cand) => {
    const topMistake = cand.activeMistakes[0];
    const topDoubt = cand.openDoubts[0];

    let mode: RevisionActionMode = 'active_recall';
    let title = `Active recall sweep — ${cand.chapterTitle}`;
    let directive = `Close your book and write key concepts, NCERT summary points, and 3 high-yield questions from ${cand.chapterTitle}.`;
    let reasonTag =
      cand.daysOverdue > 0
        ? `Overdue ${cand.daysOverdue}d`
        : cand.revisionCount === 0
        ? 'First Revision (R0)'
        : cand.daysUntilDue === 0
        ? 'Due Today'
        : cand.volatilityLevel === 'high'
        ? 'High Volatility'
        : `Cycle R${cand.revisionCount}`;

    if (topMistake) {
      if (topMistake.repeatCount >= 2) {
        mode = 'mistake_patch';
        title = `Patch repeated mistake — ${cand.chapterTitle}`;
        reasonTag = `${topMistake.repeatCount}× Repeated Mistake`;
      } else if (topMistake.mistakeType === 'formula') {
        mode = 'formula_recall';
        title = `Formula drill — ${cand.chapterTitle}`;
        reasonTag = 'Formula Mistake';
      } else if (topMistake.mistakeType === 'ncert_trap') {
        mode = 'ncert_trap';
        title = `NCERT trap check — ${cand.chapterTitle}`;
        reasonTag = 'NCERT Trap';
      } else {
        mode = 'mistake_patch';
        title = `Fix logged mistake — ${cand.chapterTitle}`;
        reasonTag = 'Active Mistake';
      }

      directive = topMistake.correctionNote
        ? `Re-test "${topMistake.title}" and apply the fix from memory: ${topMistake.correctionNote}`
        : `Re-solve "${topMistake.title}" without notes and write a 1-line rule to prevent repeating it.`;
    } else if (topDoubt) {
      mode = 'doubt_clear';
      title = `Clear open doubt — ${cand.chapterTitle}`;
      directive = `Revisit your open doubt "${topDoubt.title}"${
        topDoubt.pyqYear ? ` (PYQ ${topDoubt.pyqYear})` : ''
      }, verify the NCERT concept, and write a 1-line takeaway.`;
      reasonTag = `${cand.openDoubts.length} Open ${cand.openDoubts.length === 1 ? 'Doubt' : 'Doubts'}`;
    } else if (cand.hasPyqTracker && cand.coveragePercent >= 60 && cand.completedPyqCount < 3) {
      mode = 'pyq_sprint';
      title = `Timed PYQ sprint — ${cand.chapterTitle}`;
      directive = `Solve 1–2 recent PYQ years for ${cand.chapterTitle} under exam timing and check off completed years.`;
      reasonTag = 'PYQs Pending';
    } else if (cand.volatilityLevel === 'high') {
      if (cand.subjectId === 'biology') {
        mode = 'ncert_trap';
        title = `NCERT facts & examples — ${cand.chapterTitle}`;
        directive = `Rapid-fire recall of NCERT examples, exceptions, diagrams, and bold terms in ${cand.chapterTitle}.`;
      } else {
        mode = 'formula_recall';
        title = `Closed-book formulas — ${cand.chapterTitle}`;
        directive = `Write all core formulas, sign conventions, and NCERT exceptions for ${cand.chapterTitle} on a blank sheet, then verify.`;
      }
      if (cand.daysOverdue === 0) {
        reasonTag = 'High Volatility';
      }
    }

    const priority: RevisionChecklistItem['priority'] =
      cand.daysOverdue > 0 || cand.urgencyScore >= 65
        ? 'high'
        : cand.daysUntilDue === 0 || cand.urgencyScore >= 40
        ? 'medium'
        : 'low';

    return {
      id: createId('rev'),
      subjectId: cand.subjectId,
      chapterId: cand.chapterId,
      title,
      directive,
      mode,
      estimatedMinutes: perItemMinutes,
      reasonTag,
      priority,
      completed: false,
      completedAt: null,
      snoozedUntilDateKey: null,
      linkedTaskId: null,
    };
  });

  const overdueCount = selectedCandidates.filter((c) => c.daysOverdue > 0).length;
  const activeSubjectsCount = new Set(items.map((i) => i.subjectId)).size;
  const coachNote =
    items.length === 0
      ? 'Study at least one chapter to 35% coverage (or 2+ logs) to unlock your daily revision checklist.'
      : overdueCount > 0
      ? `Offline plan prioritizing ${overdueCount} overdue and high-volatility ${
          overdueCount === 1 ? 'chapter' : 'chapters'
        } across ${activeSubjectsCount} ${activeSubjectsCount === 1 ? 'subject' : 'subjects'}.`
      : `Offline spaced-repetition plan covering ${items.length} priority ${
          items.length === 1 ? 'drill' : 'drills'
        } (~${items.reduce((sum, i) => sum + i.estimatedMinutes, 0)}m total).`;

  return {
    dateKey,
    budget,
    modelUsed: 'offline-deterministic',
    generatedAt: now,
    coachNote,
    items,
    updatedAt: now,
  };
}
