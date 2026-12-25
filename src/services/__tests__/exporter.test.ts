import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES, LogEntry, TaskItem } from '../../types/models';
import { parseImportJson, serializeToJson, serializeToMarkdown } from '../exporter';

describe('exporter service', () => {
  const sampleTasks: TaskItem[] = [
    {
      id: 'task_1',
      title: 'Review pull request',
      bucket: 'today',
      completed: false,
      completedAt: null,
      completedDateKey: null,
      linkedLogEntryId: null,
      category: 'Work',
      order: -1,
      createdAt: 1000,
      updatedAt: 1000,
    },
    {
      id: 'task_2',
      title: 'Prepare biology flashcards',
      bucket: 'tomorrow',
      scheduledForDateKey: '2026-11-24',
      completed: false,
      completedAt: null,
      completedDateKey: null,
      linkedLogEntryId: null,
      category: 'Learning',
      order: 0,
      createdAt: 950,
      updatedAt: 950,
    },
    {
      id: 'task_3',
      title: 'Organize garage',
      bucket: 'later',
      completed: false,
      completedAt: null,
      completedDateKey: null,
      linkedLogEntryId: null,
      order: 1,
      createdAt: 900,
      updatedAt: 900,
    },
  ];

  const sampleLogs: LogEntry[] = [
    {
      id: 'log_1',
      dateKey: '2026-11-23',
      title: 'Ran 5k around the park',
      category: 'Health',
      source: 'brain_dump',
      linkedTaskId: null,
      createdAt: 5000,
      updatedAt: 5000,
    },
  ];

  it('formats a readable Markdown journal with Tasks Ahead and Daily Activity Log', () => {
    const md = serializeToMarkdown(sampleTasks, sampleLogs, new Date(2026, 10, 23, 12, 0, 0));
    expect(md).toContain('# Strike Export — 2026-11-23');
    expect(md).toContain('- [ ] Review pull request `Work`');
    expect(md).toContain('### Tomorrow');
    expect(md).toContain('- [ ] Prepare biology flashcards `Learning`');
    expect(md).toContain('- [ ] Organize garage');
    expect(md).toContain('### 2026-11-23');
    expect(md).toContain('- **[Health]** Ran 5k around the park');
  });

  it('round-trips JSON export and import without data loss', () => {
    const json = serializeToJson(sampleTasks, sampleLogs, DEFAULT_CATEGORIES);
    const restored = parseImportJson(json);

    expect(restored.app).toBe('Strike');
    expect(restored.tasks).toEqual(sampleTasks);
    expect(restored.logs).toEqual(sampleLogs);
    expect(restored.categories).toEqual(DEFAULT_CATEGORIES);
  });

  it('exports and restores v2 NCERT chapterProgress, doubts, and studySettings', () => {
    const extras = {
      chapterProgress: {
        'phy-12-ray-optics': {
          chapterId: 'phy-12-ray-optics',
          subjectId: 'physics' as const,
          coveragePercent: 65,
          coverageSource: 'ai' as const,
          aiSummary: 'Covered reflection & refraction; optical instruments left.',
          completedPyqYears: [2024, 2023],
          updatedAt: 9000,
        },
      },
      doubts: [
        {
          id: 'doubt_1',
          subjectId: 'physics' as const,
          chapterId: 'phy-12-ray-optics',
          title: 'TIR critical angle',
          questionText: 'Find critical angle when μ = √2',
          imageDataUrl: null,
          pyqYear: 2022,
          status: 'open' as const,
          resolutionNote: 'sin C = 1/μ = 1/√2 => 45°',
          source: 'manual' as const,
          createdAt: 8000,
          updatedAt: 8000,
        },
      ],
      studySettings: {
        showArchivedNcert: true,
        pyqYearStart: 2015,
        pyqYearEnd: 2026,
      },
    };

    const json = serializeToJson(
      sampleTasks,
      sampleLogs,
      DEFAULT_CATEGORIES,
      new Date(2026, 10, 23, 12, 0, 0),
      extras
    );
    const restored = parseImportJson(json);

    expect(restored.version).toBe(2);
    expect(restored.chapterProgress?.['phy-12-ray-optics'].coveragePercent).toBe(65);
    expect(restored.chapterProgress?.['phy-12-ray-optics'].completedPyqYears).toEqual([2024, 2023]);
    expect(restored.doubts).toHaveLength(1);
    expect(restored.doubts?.[0].pyqYear).toBe(2022);
    expect(restored.studySettings).toEqual(extras.studySettings);

    const md = serializeToMarkdown(
      sampleTasks,
      sampleLogs,
      new Date(2026, 10, 23, 12, 0, 0),
      extras
    );
    expect(md).toContain('## NCERT Chapter Progress');
    expect(md).toContain('Ray Optics and Optical Instruments**: 65% · PYQs: 2024, 2023');
    expect(md).toContain('## Doubts Archive');
    expect(md).toContain('TIR critical angle');
  });

  it('exports and restores v3 mistakes and cached chapter AI summaries in JSON and Markdown', () => {
    const extras = {
      chapterProgress: {
        'chem-12-solutions': {
          chapterId: 'chem-12-solutions',
          subjectId: 'chemistry' as const,
          coveragePercent: 55,
          coverageSource: 'ai' as const,
          completedPyqYears: [2024],
          mistakesSummaryAi: 'Always multiply colligative formulas by Van’t Hoff factor i.',
          mistakesSummaryUpdatedAt: 9500,
          mistakesSummaryCount: 1,
          doubtsSummaryAi: 'Review Raoult law positive vs negative deviation examples.',
          doubtsSummaryUpdatedAt: 9600,
          doubtsSummaryCount: 1,
          updatedAt: 9600,
        },
      },
      mistakes: [
        {
          id: 'mistake_1',
          subjectId: 'chemistry' as const,
          chapterId: 'chem-12-solutions',
          title: "Forgot Van't Hoff factor for K₂SO₄",
          mistakeText: 'Used i=1 instead of i=3 for dilute K₂SO₄ osmotic pressure',
          correctionNote: 'K₂SO₄ → 2K⁺ + SO₄²⁻ gives i = 3 for complete dissociation',
          mistakeType: 'formula' as const,
          sourceLabel: 'Mock #4',
          status: 'active' as const,
          repeatCount: 2,
          lastRepeatedAt: 9100,
          source: 'brain_dump' as const,
          createdAt: 8500,
          updatedAt: 9100,
        },
      ],
    };

    const json = serializeToJson(
      sampleTasks,
      sampleLogs,
      DEFAULT_CATEGORIES,
      new Date(2026, 10, 23, 12, 0, 0),
      extras
    );
    const restored = parseImportJson(json);

    expect(restored.version).toBe(3);
    expect(restored.mistakes).toHaveLength(1);
    expect(restored.mistakes?.[0].mistakeType).toBe('formula');
    expect(restored.mistakes?.[0].repeatCount).toBe(2);
    expect(restored.mistakes?.[0].sourceLabel).toBe('Mock #4');
    expect(restored.chapterProgress?.['chem-12-solutions'].mistakesSummaryAi).toContain(
      'Van’t Hoff factor'
    );
    expect(restored.chapterProgress?.['chem-12-solutions'].doubtsSummaryAi).toContain(
      'Raoult law'
    );

    const md = serializeToMarkdown(
      sampleTasks,
      sampleLogs,
      new Date(2026, 10, 23, 12, 0, 0),
      extras
    );
    expect(md).toContain('## Mistake Log');
    expect(md).toContain('### Chemistry Cl.12 — Solutions');
    expect(md).toContain("Forgot Van't Hoff factor for K₂SO₄");
    expect(md).toContain('Repeated 2x');
    expect(md).toContain('[Mock #4]');
    expect(md).toContain('Rule / Fix: K₂SO₄ → 2K⁺ + SO₄²⁻');
  });

  it('exports and restores v4 revisionPlans and chapter revision metadata in JSON and Markdown', () => {
    const extras = {
      chapterProgress: {
        'phy-12-ray-optics': {
          chapterId: 'phy-12-ray-optics',
          subjectId: 'physics' as const,
          coveragePercent: 75,
          coverageSource: 'manual' as const,
          completedPyqYears: [2024, 2023],
          revisionEnrolled: true,
          revisionCount: 2,
          lastRevisedDateKey: '2026-11-23',
          nextDueDateKey: '2026-11-28',
          revisionIntervalDays: 5,
          lastConfidence: 'okay' as const,
          updatedAt: 10000,
        },
      },
      studySettings: {
        showArchivedNcert: false,
        pyqYearStart: 2013,
        pyqYearEnd: 2026,
        revisionModel: 'gemini-3.5-flash-lite',
        revisionCoverageThreshold: 35,
      },
      revisionPlans: {
        '2026-11-23': {
          dateKey: '2026-11-23',
          budget: 'standard' as const,
          modelUsed: 'gemini-3.5-flash-lite',
          generatedAt: 9900,
          coachNote: 'Lock down Ray Optics sign rules and prism formulas.',
          items: [
            {
              id: 'rev_1',
              subjectId: 'physics' as const,
              chapterId: 'phy-12-ray-optics',
              title: 'Mirror & Lens Sign Drill',
              directive: 'Write mirror and lens maker equations from memory and test 3 sign cases.',
              mode: 'formula_recall' as const,
              estimatedMinutes: 15,
              reasonTag: 'Overdue 2d',
              priority: 'high' as const,
              completed: true,
              completedAt: 10000,
              confidence: 'okay' as const,
              snoozedUntilDateKey: null,
              linkedTaskId: null,
            },
          ],
          updatedAt: 10000,
        },
      },
    };

    const json = serializeToJson(
      sampleTasks,
      sampleLogs,
      DEFAULT_CATEGORIES,
      new Date(2026, 10, 23, 12, 0, 0),
      extras
    );
    const restored = parseImportJson(json);

    expect(restored.version).toBe(4);
    expect(restored.chapterProgress?.['phy-12-ray-optics']).toMatchObject({
      revisionEnrolled: true,
      revisionCount: 2,
      lastRevisedDateKey: '2026-11-23',
      nextDueDateKey: '2026-11-28',
      revisionIntervalDays: 5,
      lastConfidence: 'okay',
    });
    expect(restored.studySettings?.revisionModel).toBe('gemini-3.5-flash-lite');
    expect(restored.studySettings?.revisionCoverageThreshold).toBe(35);
    expect(restored.revisionPlans?.['2026-11-23'].items).toHaveLength(1);
    expect(restored.revisionPlans?.['2026-11-23'].items[0]).toMatchObject({
      id: 'rev_1',
      mode: 'formula_recall',
      completed: true,
      confidence: 'okay',
    });

    const md = serializeToMarkdown(
      sampleTasks,
      sampleLogs,
      new Date(2026, 10, 23, 12, 0, 0),
      extras
    );
    expect(md).toContain('## Revision Tracker');
    expect(md).toContain(
      'Physics Cl.12 — Ray Optics and Optical Instruments**: R2 · Last revised 2026-11-23 · Next due 2026-11-28 (okay)'
    );
  });

  it('exports and restores v4 vaultResources and LogEntry.isRevision in JSON and ## Chapter Vault Markdown', () => {
    const revisedLogs: LogEntry[] = [
      ...sampleLogs,
      {
        id: 'log_rev_1',
        dateKey: '2026-11-23',
        title: 'Revised Ray Optics sign conventions',
        category: 'Learning',
        subjectId: 'physics',
        chapterId: 'phy-12-ray-optics',
        isRevision: true,
        revisionConfidence: 'shaky',
        source: 'brain_dump',
        linkedTaskId: null,
        createdAt: 6000,
        updatedAt: 6000,
      },
    ];

    const extras = {
      vaultResources: [
        {
          id: 'vault_img_1',
          subjectId: 'chemistry' as const,
          chapterId: 'chem-12-d-f-block',
          title: 'd-Block Oxidation State Trends',
          resourceType: 'image' as const,
          tag: 'trends' as const,
          note: 'Check Mn and Cr anomalies',
          fileName: 'd-block-trends.webp',
          mimeType: 'image/webp',
          sizeBytes: 12000,
          inlineDataUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQ',
          syncState: 'cloud' as const,
          createdAt: 11000,
          updatedAt: 11000,
        },
        {
          id: 'vault_pdf_local',
          subjectId: 'physics' as const,
          chapterId: 'phy-12-ray-optics',
          title: 'NCERT Ray Optics Complete PDF',
          resourceType: 'pdf' as const,
          tag: 'ncert_pdf' as const,
          fileName: 'ray-optics.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 2400000,
          inlineDataUrl: 'data:application/pdf;base64,JVBERi0xLjQ=',
          syncState: 'local_only' as const,
          createdAt: 12000,
          updatedAt: 12000,
        },
        {
          id: 'vault_link_1',
          subjectId: 'biology' as const,
          chapterId: 'bio-11-plant-kingdom',
          title: 'Plant Kingdom Algae Table Drive Link',
          resourceType: 'link' as const,
          tag: 'volatile_facts' as const,
          externalUrl: 'https://drive.google.com/file/d/abc123/view',
          inlineDataUrl: null,
          syncState: 'cloud' as const,
          createdAt: 13000,
          updatedAt: 13000,
        },
      ],
    };

    const json = serializeToJson(
      sampleTasks,
      revisedLogs,
      DEFAULT_CATEGORIES,
      new Date(2026, 10, 23, 12, 0, 0),
      extras
    );
    const restored = parseImportJson(json);

    expect(restored.version).toBe(4);
    const restoredRevLog = restored.logs.find((l) => l.id === 'log_rev_1');
    expect(restoredRevLog).toMatchObject({
      isRevision: true,
      revisionConfidence: 'shaky',
      chapterId: 'phy-12-ray-optics',
    });

    expect(restored.vaultResources).toHaveLength(3);
    expect(restored.vaultResources?.find((v) => v.id === 'vault_img_1')).toMatchObject({
      resourceType: 'image',
      tag: 'trends',
      syncState: 'cloud',
      inlineDataUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQ',
    });
    // local_only PDF exports metadata cleanly without inline base64 bloat
    expect(restored.vaultResources?.find((v) => v.id === 'vault_pdf_local')).toMatchObject({
      resourceType: 'pdf',
      tag: 'ncert_pdf',
      syncState: 'local_only',
      inlineDataUrl: null,
    });
    expect(restored.vaultResources?.find((v) => v.id === 'vault_link_1')).toMatchObject({
      resourceType: 'link',
      externalUrl: 'https://drive.google.com/file/d/abc123/view',
      syncState: 'cloud',
    });

    const md = serializeToMarkdown(
      sampleTasks,
      revisedLogs,
      new Date(2026, 10, 23, 12, 0, 0),
      extras
    );
    expect(md).toContain('Revised Ray Optics sign conventions `[Revised]`');
    expect(md).toContain('## Chapter Vault');
    expect(md).toContain('**[Image]** d-Block Oxidation State Trends `Trends`');
    expect(md).toContain('**[PDF]** NCERT Ray Optics Complete PDF `NCERT PDF`');
    expect(md).toContain('**[Link]** Plant Kingdom Algae Table Drive Link `Volatile Facts`');
  });

  it('round-trips targetExamDateKey and targetExamLabel in Backup v4 JSON and Markdown export', () => {
    const extras = {
      chapterProgress: {
        'phy-12-ray-optics': {
          chapterId: 'phy-12-ray-optics',
          subjectId: 'physics' as const,
          coveragePercent: 80,
          coverageSource: 'manual' as const,
          completedPyqYears: [2024],
          revisionCount: 1,
          lastRevisedDateKey: '2026-11-20',
          nextDueDateKey: '2026-11-25',
          revisionIntervalDays: 5,
          lastConfidence: 'okay' as const,
          updatedAt: 15000,
        },
      },
      studySettings: {
        showArchivedNcert: false,
        pyqYearStart: 2013,
        pyqYearEnd: 2026,
        targetExamDateKey: '2027-05-02',
        targetExamLabel: 'NEET 2027',
      },
    };

    const json = serializeToJson(
      sampleTasks,
      sampleLogs,
      DEFAULT_CATEGORIES,
      new Date(2026, 10, 23, 12, 0, 0),
      extras
    );
    const restored = parseImportJson(json);

    expect(restored.version).toBe(4);
    expect(restored.studySettings?.targetExamDateKey).toBe('2027-05-02');
    expect(restored.studySettings?.targetExamLabel).toBe('NEET 2027');

    const md = serializeToMarkdown(
      sampleTasks,
      sampleLogs,
      new Date(2026, 10, 23, 12, 0, 0),
      extras
    );
    expect(md).toContain('## Revision Tracker');
    expect(md).toContain('Target Exam: NEET 2027 (2027-05-02)');
  });

  it('exports and restores v5 habits in JSON and ## Habits Markdown without changing v1-v4 when empty', () => {
    // Empty habits should NOT bump version to 5
    const emptyHabitsJson = serializeToJson(
      sampleTasks,
      sampleLogs,
      DEFAULT_CATEGORIES,
      new Date(2026, 11, 9, 12, 0, 0),
      { habits: [] }
    );
    const restoredEmpty = parseImportJson(emptyHabitsJson);
    expect(restoredEmpty.version).toBe(1);
    expect(restoredEmpty.habits).toBeUndefined();

    const extras = {
      habits: [
        {
          id: 'habit_1',
          title: 'Solve 30 Physics MCQs',
          colorToken: 'green' as const,
          scheduleType: 'daily' as const,
          weekdays: [1, 2, 3, 4, 5, 6, 0] as Array<0 | 1 | 2 | 3 | 4 | 5 | 6>,
          completedDateKeys: ['2026-12-09', '2026-12-08', '2026-12-07'],
          order: 0,
          createdAt: 10000,
          updatedAt: 12000,
        },
        {
          id: 'habit_2',
          title: 'NCERT Biology Revision',
          colorToken: 'blue' as const,
          scheduleType: 'weekdays' as const,
          weekdays: [1, 3, 5] as Array<0 | 1 | 2 | 3 | 4 | 5 | 6>,
          completedDateKeys: ['2026-12-09', '2026-12-07'],
          order: 1,
          createdAt: 10500,
          updatedAt: 12500,
        },
      ],
    };

    const json = serializeToJson(
      sampleTasks,
      sampleLogs,
      DEFAULT_CATEGORIES,
      new Date(2026, 11, 9, 12, 0, 0),
      extras
    );
    const restored = parseImportJson(json);

    expect(restored.version).toBe(5);
    expect(restored.habits).toHaveLength(2);
    expect(restored.habits?.[0]).toMatchObject({
      id: 'habit_1',
      title: 'Solve 30 Physics MCQs',
      colorToken: 'green',
      scheduleType: 'daily',
      completedDateKeys: ['2026-12-09', '2026-12-08', '2026-12-07'],
    });
    expect(restored.habits?.[1]).toMatchObject({
      id: 'habit_2',
      title: 'NCERT Biology Revision',
      scheduleType: 'weekdays',
      weekdays: [1, 3, 5],
      completedDateKeys: ['2026-12-09', '2026-12-07'],
    });

    const md = serializeToMarkdown(
      sampleTasks,
      sampleLogs,
      new Date(2026, 11, 9, 12, 0, 0),
      extras
    );
    expect(md).toContain('## Habits');
    expect(md).toContain('**Solve 30 Physics MCQs** (Every day) · Streak: 3d');
    expect(md).toContain('3 check-ins');
    expect(md).toContain('**NCERT Biology Revision** (Mon · Wed · Fri) · Streak: 2d');
  });

  it('round-trips markdown VaultResource with LaTeX in JSON and exports **[Note]** body under ## Chapter Vault', () => {
    const noteBody = [
      '## Electrochemistry Formula Sheet',
      '- Nernst equation: $E = E^\\circ - \\frac{0.059}{n}\\log Q$',
      '',
      '$$\\Delta G^\\circ = -nFE^\\circ$$',
      '',
      '| Cell | Sign of $\\Delta G$ |',
      '| --- | --- |',
      '| Galvanic | Negative |',
    ].join('\n');

    const extras = {
      vaultResources: [
        {
          id: 'vault_md_1',
          subjectId: 'chemistry' as const,
          chapterId: 'chem-12-electrochemistry',
          title: 'Electrochemistry Nernst Shortnotes',
          resourceType: 'markdown' as const,
          tag: 'short_notes' as const,
          note: 'Revise before physical chem mock',
          mimeType: 'text/markdown',
          sizeBytes: new TextEncoder().encode(noteBody).byteLength,
          markdownContent: noteBody,
          inlineDataUrl: null,
          syncState: 'cloud' as const,
          createdAt: 14000,
          updatedAt: 14500,
        },
      ],
    };

    const json = serializeToJson(
      sampleTasks,
      sampleLogs,
      DEFAULT_CATEGORIES,
      new Date(2026, 11, 9, 12, 0, 0),
      extras
    );
    const restored = parseImportJson(json);

    expect(restored.version).toBe(4);
    expect(restored.vaultResources).toHaveLength(1);
    expect(restored.vaultResources?.[0]).toMatchObject({
      id: 'vault_md_1',
      resourceType: 'markdown',
      tag: 'short_notes',
      mimeType: 'text/markdown',
      markdownContent: noteBody,
      inlineDataUrl: null,
      syncState: 'cloud',
    });
    expect(restored.vaultResources?.[0].sizeBytes).toBe(new TextEncoder().encode(noteBody).byteLength);

    // Invalid empty markdown entries should be skipped safely on import
    const parsedPayload = JSON.parse(json) as { vaultResources: Array<Record<string, unknown>> };
    parsedPayload.vaultResources.push({
      id: 'vault_md_empty',
      subjectId: 'chemistry',
      chapterId: 'chem-12-electrochemistry',
      title: 'Empty Note',
      resourceType: 'markdown',
      tag: 'short_notes',
      markdownContent: '   ',
      syncState: 'cloud',
    });
    const restoredWithInvalid = parseImportJson(JSON.stringify(parsedPayload));
    expect(restoredWithInvalid.vaultResources).toHaveLength(1);

    const md = serializeToMarkdown(
      sampleTasks,
      sampleLogs,
      new Date(2026, 11, 9, 12, 0, 0),
      extras
    );
    expect(md).toContain('## Chapter Vault');
    expect(md).toContain('**[Note]** Electrochemistry Nernst Shortnotes `Short Notes`');
    expect(md).toContain('  > ## Electrochemistry Formula Sheet');
    expect(md).toContain('  > $$\\Delta G^\\circ = -nFE^\\circ$$');
  });
});
