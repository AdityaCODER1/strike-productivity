import { getChapterById, getSubjectMeta, isValidSubjectId } from '../data/ncertCatalog';
import {
  CategoryConfig,
  ChapterStudyState,
  DEFAULT_CATEGORIES,
  DEFAULT_REVISION_GEMINI_MODEL,
  DEFAULT_STUDY_SETTINGS,
  DailyRevisionPlan,
  DoubtItem,
  HabitItem,
  LogEntry,
  MISTAKE_TYPE_META,
  MistakeItem,
  RevisionChecklistItem,
  StrikeExportPayload,
  StudySettings,
  TaskItem,
  VAULT_RESOURCE_TAG_META,
  VaultResource,
  WeekdayIndex,
  isValidHabitColorToken,
  isValidMistakeType,
  isValidRevisionActionMode,
  isValidRevisionBudgetPreset,
  isValidRevisionConfidence,
  isValidVaultResourceTag,
  isValidVaultResourceType,
} from '../types/models';
import {
  computeHabitStreak,
  formatHabitScheduleLabel,
  normalizeHabitWeekdays,
  sortHabitsForDisplay,
} from '../state/habitLogic';
import { sortLogsForDisplay, sortTasksForDisplay } from '../state/taskLogLogic';
import { toDateKey } from '../utils/date';
import {
  MAX_CLOUD_INLINE_BYTES,
  MAX_VAULT_MARKDOWN_BYTES,
  estimateDataUrlBytes,
  formatVaultFileSize,
  getUtf8ByteLength,
} from '../utils/imageCompression';

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const HTTP_URL_RE = /^https?:\/\/.+/i;

function hasChapterRevisionMetadata(state?: ChapterStudyState | null): boolean {
  if (!state) return false;
  return (
    state.revisionEnrolled !== undefined ||
    (state.revisionCount ?? 0) > 0 ||
    Boolean(state.lastRevisedDateKey) ||
    Boolean(state.nextDueDateKey) ||
    state.revisionIntervalDays !== undefined ||
    Boolean(state.lastConfidence)
  );
}

function sanitizeVaultResourceForExport(resource: VaultResource): VaultResource {
  const keepInline =
    resource.syncState === 'cloud' &&
    typeof resource.inlineDataUrl === 'string' &&
    estimateDataUrlBytes(resource.inlineDataUrl) <= MAX_CLOUD_INLINE_BYTES;
  return {
    ...resource,
    inlineDataUrl:
      resource.resourceType === 'link' || resource.resourceType === 'markdown'
        ? null
        : keepInline
        ? resource.inlineDataUrl
        : null,
  };
}

export interface StudyExportExtras {
  chapterProgress?: Record<string, ChapterStudyState>;
  doubts?: DoubtItem[];
  mistakes?: MistakeItem[];
  studySettings?: StudySettings;
  revisionPlans?: Record<string, DailyRevisionPlan>;
  vaultResources?: VaultResource[];
  habits?: HabitItem[];
}

export function buildExportPayload(
  tasks: TaskItem[],
  logs: LogEntry[],
  categories: CategoryConfig[],
  now: Date = new Date(),
  extras?: StudyExportExtras
): StrikeExportPayload {
  const hasHabits = Boolean(extras?.habits && extras.habits.length > 0);
  const hasVault = Boolean(extras?.vaultResources && extras.vaultResources.length > 0);
  const hasV4Revision = Boolean(
    hasVault ||
      (extras &&
        ((extras.revisionPlans && Object.keys(extras.revisionPlans).length > 0) ||
          Object.values(extras.chapterProgress ?? {}).some(hasChapterRevisionMetadata) ||
          Boolean(extras.studySettings?.targetExamDateKey) ||
          Boolean(extras.studySettings?.targetExamLabel)))
  );
  const hasMistakes = Boolean(extras?.mistakes && extras.mistakes.length > 0);
  const hasV2Extras = Boolean(
    extras &&
      ((extras.chapterProgress && Object.keys(extras.chapterProgress).length > 0) ||
        (extras.doubts && extras.doubts.length > 0) ||
        extras.studySettings)
  );

  return {
    version: hasHabits ? 5 : hasV4Revision ? 4 : hasMistakes ? 3 : hasV2Extras ? 2 : 1,
    exportedAt: now.toISOString(),
    app: 'Strike',
    tasks: sortTasksForDisplay(tasks),
    logs: sortLogsForDisplay(logs),
    categories,
    ...(extras?.chapterProgress ? { chapterProgress: extras.chapterProgress } : {}),
    ...(extras?.doubts ? { doubts: extras.doubts } : {}),
    ...(extras?.mistakes ? { mistakes: extras.mistakes } : {}),
    ...(extras?.studySettings ? { studySettings: extras.studySettings } : {}),
    ...(extras?.revisionPlans && Object.keys(extras.revisionPlans).length > 0
      ? { revisionPlans: extras.revisionPlans }
      : {}),
    ...(hasVault
      ? { vaultResources: extras!.vaultResources!.map(sanitizeVaultResourceForExport) }
      : {}),
    ...(hasHabits ? { habits: sortHabitsForDisplay(extras!.habits!) } : {}),
  };
}

export function serializeToJson(
  tasks: TaskItem[],
  logs: LogEntry[],
  categories: CategoryConfig[],
  now: Date = new Date(),
  extras?: StudyExportExtras
): string {
  return JSON.stringify(buildExportPayload(tasks, logs, categories, now, extras), null, 2);
}

export function serializeToMarkdown(
  tasks: TaskItem[],
  logs: LogEntry[],
  now: Date = new Date(),
  extras?: StudyExportExtras
): string {
  const dateLabel = toDateKey(now);
  const sortedTasks = sortTasksForDisplay(tasks);
  const openToday = sortedTasks.filter((t) => !t.completed && t.bucket === 'today');
  const openTomorrow = sortedTasks.filter((t) => !t.completed && t.bucket === 'tomorrow');
  const openLater = sortedTasks.filter((t) => !t.completed && t.bucket === 'later');
  const sortedLogs = sortLogsForDisplay(logs);

  const formatChapterTag = (chapterId?: string) => {
    const ch = getChapterById(chapterId);
    if (!ch) return '';
    return ` _(${getSubjectMeta(ch.subjectId).shortName} Cl.${ch.classLevel}: ${ch.title})_`;
  };

  const lines: string[] = [
    `# Strike Export — ${dateLabel}`,
    '',
    '## Tasks Ahead',
    '',
    '### Today',
    ...(openToday.length > 0
      ? openToday.map(
          (t) => `- [ ] ${t.title}${t.category ? ` \`${t.category}\`` : ''}${formatChapterTag(t.chapterId)}`
        )
      : ['_No open tasks for today._']),
    '',
    '### Tomorrow',
    ...(openTomorrow.length > 0
      ? openTomorrow.map(
          (t) => `- [ ] ${t.title}${t.category ? ` \`${t.category}\`` : ''}${formatChapterTag(t.chapterId)}`
        )
      : ['_No tasks prepared for tomorrow._']),
    '',
    '### Later',
    ...(openLater.length > 0
      ? openLater.map(
          (t) => `- [ ] ${t.title}${t.category ? ` \`${t.category}\`` : ''}${formatChapterTag(t.chapterId)}`
        )
      : ['_No backlog tasks._']),
    '',
    '## Daily Activity Log',
    '',
  ];

  if (sortedLogs.length === 0) {
    lines.push('_No logged activities yet._');
  } else {
    const grouped = new Map<string, LogEntry[]>();
    for (const entry of sortedLogs) {
      const bucket = grouped.get(entry.dateKey) ?? [];
      bucket.push(entry);
      grouped.set(entry.dateKey, bucket);
    }

    for (const [day, entries] of grouped.entries()) {
      lines.push(`### ${day}`);
      for (const entry of entries) {
        const revTag = entry.isRevision ? ' `[Revised]`' : '';
        lines.push(`- **[${entry.category}]** ${entry.title}${revTag}${formatChapterTag(entry.chapterId)}`);
      }
      lines.push('');
    }
  }

  const progressItems = Object.values(extras?.chapterProgress ?? {}).filter(
    (p) => p.coveragePercent > 0 || p.completedPyqYears.length > 0
  );
  if (progressItems.length > 0) {
    lines.push('## NCERT Chapter Progress', '');
    for (const p of progressItems) {
      const ch = getChapterById(p.chapterId);
      if (!ch) continue;
      const pyqStr =
        p.completedPyqYears.length > 0
          ? ` · PYQs: ${[...p.completedPyqYears].sort((a, b) => b - a).join(', ')}`
          : '';
      lines.push(
        `- **${getSubjectMeta(ch.subjectId).name} Cl.${ch.classLevel} — ${ch.title}**: ${p.coveragePercent}%${pyqStr}`
      );
      if (p.aiSummary) {
        lines.push(`  - ${p.aiSummary}`);
      }
    }
    lines.push('');
  }

  const doubts = extras?.doubts ?? [];
  if (doubts.length > 0) {
    lines.push('## Doubts Archive', '');
    for (const d of doubts) {
      const ch = getChapterById(d.chapterId);
      const chapLabel = ch
        ? `${getSubjectMeta(ch.subjectId).shortName} Cl.${ch.classLevel} · ${ch.title}`
        : d.subjectId;
      const statusBox = d.status === 'resolved' ? '[x]' : '[ ]';
      const pyqNote = d.pyqYear ? ` [PYQ ${d.pyqYear}]` : '';
      lines.push(`- ${statusBox} **${d.title}**${pyqNote} _(${chapLabel})_`);
      if (d.questionText && d.questionText !== d.title) {
        lines.push(`  - Question: ${d.questionText}`);
      }
      if (d.resolutionNote) {
        lines.push(`  - Takeaway: ${d.resolutionNote}`);
      }
    }
    lines.push('');
  }

  const mistakes = extras?.mistakes ?? [];
  if (mistakes.length > 0) {
    lines.push('## Mistake Log', '');
    const groupedByChapter = new Map<string, MistakeItem[]>();
    for (const m of mistakes) {
      const bucket = groupedByChapter.get(m.chapterId) ?? [];
      bucket.push(m);
      groupedByChapter.set(m.chapterId, bucket);
    }
    for (const [chapterId, items] of groupedByChapter.entries()) {
      const ch = getChapterById(chapterId);
      const heading = ch
        ? `${getSubjectMeta(ch.subjectId).name} Cl.${ch.classLevel} — ${ch.title}`
        : items[0].subjectId;
      lines.push(`### ${heading}`);
      for (const m of items) {
        const statusBox = m.status === 'fixed' ? '[x]' : '[ ]';
        const typeLabel = MISTAKE_TYPE_META[m.mistakeType]?.shortLabel ?? m.mistakeType;
        const repeatBadge = m.repeatCount > 1 ? ` · Repeated ${m.repeatCount}x` : '';
        const sourceBadge = m.sourceLabel ? ` [${m.sourceLabel}]` : '';
        lines.push(`- ${statusBox} **${m.title}** \`${typeLabel}\`${repeatBadge}${sourceBadge}`);
        if (m.mistakeText && m.mistakeText !== m.title) {
          lines.push(`  - Mistake: ${m.mistakeText}`);
        }
        if (m.correctionNote) {
          lines.push(`  - Rule / Fix: ${m.correctionNote}`);
        }
      }
      const cachedSummary = extras?.chapterProgress?.[chapterId]?.mistakesSummaryAi;
      if (cachedSummary) {
        lines.push(`- _Chapter Summary_: ${cachedSummary.replace(/\n+/g, ' ')}`);
      }
      lines.push('');
    }
  }

  const revisedChapters = Object.values(extras?.chapterProgress ?? {})
    .filter((p) => (p.revisionCount ?? 0) > 0 || Boolean(p.lastRevisedDateKey) || Boolean(p.nextDueDateKey))
    .sort((a, b) => (a.nextDueDateKey ?? '9999-99-99').localeCompare(b.nextDueDateKey ?? '9999-99-99'));
  const targetExamDateKey = extras?.studySettings?.targetExamDateKey;
  if (revisedChapters.length > 0 || targetExamDateKey) {
    lines.push('## Revision Tracker', '');
    if (targetExamDateKey) {
      const targetExamLabel = extras?.studySettings?.targetExamLabel?.trim() || 'Exam';
      lines.push(`Target Exam: ${targetExamLabel} (${targetExamDateKey})`);
      if (revisedChapters.length > 0) {
        lines.push('');
      }
    }
    for (const p of revisedChapters) {
      const ch = getChapterById(p.chapterId);
      if (!ch) continue;
      const cycle = `R${p.revisionCount ?? 0}`;
      const lastStr = p.lastRevisedDateKey ? ` · Last revised ${p.lastRevisedDateKey}` : '';
      const dueStr = p.nextDueDateKey ? ` · Next due ${p.nextDueDateKey}` : '';
      const confStr = p.lastConfidence ? ` (${p.lastConfidence})` : '';
      lines.push(
        `- **${getSubjectMeta(ch.subjectId).name} Cl.${ch.classLevel} — ${ch.title}**: ${cycle}${lastStr}${dueStr}${confStr}`
      );
    }
    lines.push('');
  }

  const vaultResources = extras?.vaultResources ?? [];
  if (vaultResources.length > 0) {
    lines.push('## Chapter Vault', '');
    const groupedVault = new Map<string, VaultResource[]>();
    for (const item of vaultResources) {
      const bucket = groupedVault.get(item.chapterId) ?? [];
      bucket.push(item);
      groupedVault.set(item.chapterId, bucket);
    }
    for (const [chapterId, items] of groupedVault.entries()) {
      const ch = getChapterById(chapterId);
      const heading = ch
        ? `${getSubjectMeta(ch.subjectId).name} Cl.${ch.classLevel} — ${ch.title}`
        : items[0].subjectId;
      lines.push(`### ${heading}`);
      for (const item of items) {
        const typeLabel =
          item.resourceType === 'pdf'
            ? 'PDF'
            : item.resourceType === 'image'
            ? 'Image'
            : item.resourceType === 'markdown'
            ? 'Note'
            : 'Link';
        const tagLabel = VAULT_RESOURCE_TAG_META[item.tag]?.shortLabel ?? item.tag;
        const sizeStr = item.sizeBytes ? ` · ${formatVaultFileSize(item.sizeBytes)}` : '';
        const syncStr = item.syncState === 'local_only' ? ' · On Device' : ' · Synced';
        const linkPart =
          item.resourceType === 'link' && item.externalUrl
            ? ` — [${item.externalUrl}](${item.externalUrl})`
            : '';
        lines.push(`- **[${typeLabel}]** ${item.title} \`${tagLabel}\`${sizeStr}${syncStr}${linkPart}`);
        if (item.note) {
          lines.push(`  - Note: ${item.note}`);
        }
        if (item.resourceType === 'markdown' && item.markdownContent?.trim()) {
          lines.push('');
          for (const bodyLine of item.markdownContent.trim().split(/\r?\n/)) {
            lines.push(bodyLine.length > 0 ? `  > ${bodyLine}` : '  >');
          }
          lines.push('');
        }
      }
      lines.push('');
    }
  }

  const habits = sortHabitsForDisplay(extras?.habits ?? []);
  if (habits.length > 0) {
    lines.push('## Habits', '');
    for (const habit of habits) {
      const scheduleLabel = formatHabitScheduleLabel(habit);
      const { currentStreak, bestStreak, last30Rate } = computeHabitStreak(habit, dateLabel);
      const totalCheckIns = habit.completedDateKeys.length;
      const archivedTag = habit.archived ? ' `[Archived]`' : '';
      lines.push(
        `- **${habit.title}**${archivedTag} (${scheduleLabel}) · Streak: ${currentStreak}d (Best ${bestStreak}d) · 30d: ${last30Rate}% · ${totalCheckIns} ${
          totalCheckIns === 1 ? 'check-in' : 'check-ins'
        }`
      );
    }
    lines.push('');
  }

  return `${lines.join('\n').trim()}\n`;
}

export function parseImportJson(rawJson: string): StrikeExportPayload {
  const parsed = JSON.parse(rawJson) as Partial<StrikeExportPayload>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid JSON backup file.');
  }

  if (!Array.isArray(parsed.tasks) || !Array.isArray(parsed.logs)) {
    throw new Error('Backup JSON must include "tasks" and "logs" arrays.');
  }

  const tasks: TaskItem[] = parsed.tasks
    .filter((t): t is TaskItem => Boolean(t && typeof t.id === 'string' && typeof t.title === 'string'))
    .map((t) => {
      const chap = getChapterById(typeof t.chapterId === 'string' ? t.chapterId : undefined);
      const bucket =
        t.bucket === 'tomorrow' ? 'tomorrow' : t.bucket === 'later' ? 'later' : 'today';
      const scheduledForDateKey =
        bucket === 'tomorrow' &&
        typeof t.scheduledForDateKey === 'string' &&
        DATE_KEY_RE.test(t.scheduledForDateKey)
          ? t.scheduledForDateKey
          : undefined;
      return {
        id: t.id,
        title: t.title,
        bucket,
        ...(scheduledForDateKey ? { scheduledForDateKey } : {}),
        completed: Boolean(t.completed),
        completedAt: typeof t.completedAt === 'number' ? t.completedAt : null,
        completedDateKey: typeof t.completedDateKey === 'string' ? t.completedDateKey : null,
        linkedLogEntryId: typeof t.linkedLogEntryId === 'string' ? t.linkedLogEntryId : null,
        category: typeof t.category === 'string' ? t.category : undefined,
        ...(chap
          ? { subjectId: chap.subjectId, chapterId: chap.id }
          : isValidSubjectId(t.subjectId)
          ? { subjectId: t.subjectId }
          : {}),
        order: typeof t.order === 'number' ? t.order : 0,
        createdAt: typeof t.createdAt === 'number' ? t.createdAt : Date.now(),
        updatedAt: typeof t.updatedAt === 'number' ? t.updatedAt : Date.now(),
      };
    });

  const logs: LogEntry[] = parsed.logs
    .filter(
      (l): l is LogEntry =>
        Boolean(l && typeof l.id === 'string' && typeof l.title === 'string' && typeof l.dateKey === 'string')
    )
    .map((l) => {
      const chap = getChapterById(typeof l.chapterId === 'string' ? l.chapterId : undefined);
      const isRevision = l.isRevision === true ? true : undefined;
      const revisionConfidence =
        isRevision && isValidRevisionConfidence(l.revisionConfidence)
          ? l.revisionConfidence
          : undefined;
      return {
        id: l.id,
        dateKey: l.dateKey,
        title: l.title,
        category: typeof l.category === 'string' && l.category.trim() ? l.category : 'Personal',
        ...(chap
          ? { subjectId: chap.subjectId, chapterId: chap.id }
          : isValidSubjectId(l.subjectId)
          ? { subjectId: l.subjectId }
          : {}),
        ...(isRevision ? { isRevision: true } : {}),
        ...(revisionConfidence ? { revisionConfidence } : {}),
        source: l.source === 'task_checkoff' || l.source === 'manual' ? l.source : 'brain_dump',
        linkedTaskId: typeof l.linkedTaskId === 'string' ? l.linkedTaskId : null,
        rawDumpId: typeof l.rawDumpId === 'string' ? l.rawDumpId : undefined,
        createdAt: typeof l.createdAt === 'number' ? l.createdAt : Date.now(),
        updatedAt: typeof l.updatedAt === 'number' ? l.updatedAt : Date.now(),
      };
    });

  const categories: CategoryConfig[] =
    Array.isArray(parsed.categories) && parsed.categories.length > 0
      ? parsed.categories.filter(
          (c): c is CategoryConfig => Boolean(c && typeof c.id === 'string' && typeof c.name === 'string')
        )
      : DEFAULT_CATEGORIES;

  let chapterProgress: Record<string, ChapterStudyState> | undefined;
  if (parsed.chapterProgress && typeof parsed.chapterProgress === 'object') {
    chapterProgress = {};
    for (const [key, val] of Object.entries(parsed.chapterProgress)) {
      const chap = getChapterById(val?.chapterId || key);
      if (!chap || !val) continue;
      const revisionCount =
        typeof val.revisionCount === 'number' && Number.isFinite(val.revisionCount) && val.revisionCount >= 0
          ? Math.floor(val.revisionCount)
          : undefined;
      const revisionIntervalDays =
        typeof val.revisionIntervalDays === 'number' &&
        Number.isFinite(val.revisionIntervalDays) &&
        val.revisionIntervalDays >= 1
          ? Math.floor(val.revisionIntervalDays)
          : undefined;
      const lastRevisedDateKey =
        typeof val.lastRevisedDateKey === 'string' && DATE_KEY_RE.test(val.lastRevisedDateKey)
          ? val.lastRevisedDateKey
          : undefined;
      const nextDueDateKey =
        typeof val.nextDueDateKey === 'string' && DATE_KEY_RE.test(val.nextDueDateKey)
          ? val.nextDueDateKey
          : undefined;
      const lastConfidence = isValidRevisionConfidence(val.lastConfidence)
        ? val.lastConfidence
        : undefined;

      chapterProgress[chap.id] = {
        chapterId: chap.id,
        subjectId: chap.subjectId,
        coveragePercent: Math.max(0, Math.min(100, Math.round(Number(val.coveragePercent) || 0))),
        coverageSource: val.coverageSource === 'manual' ? 'manual' : 'ai',
        aiSummary: typeof val.aiSummary === 'string' ? val.aiSummary : undefined,
        lastEvaluatedAt: typeof val.lastEvaluatedAt === 'number' ? val.lastEvaluatedAt : undefined,
        completedPyqYears: Array.isArray(val.completedPyqYears)
          ? Array.from(
              new Set(
                val.completedPyqYears
                  .map((y) => Math.floor(Number(y)))
                  .filter((y) => Number.isFinite(y) && y >= 1988 && y <= 2035)
              )
            ).sort((a, b) => b - a)
          : [],
        mistakesSummaryAi:
          typeof val.mistakesSummaryAi === 'string' ? val.mistakesSummaryAi : undefined,
        mistakesSummaryUpdatedAt:
          typeof val.mistakesSummaryUpdatedAt === 'number'
            ? val.mistakesSummaryUpdatedAt
            : undefined,
        mistakesSummaryCount:
          typeof val.mistakesSummaryCount === 'number' ? val.mistakesSummaryCount : undefined,
        doubtsSummaryAi:
          typeof val.doubtsSummaryAi === 'string' ? val.doubtsSummaryAi : undefined,
        doubtsSummaryUpdatedAt:
          typeof val.doubtsSummaryUpdatedAt === 'number' ? val.doubtsSummaryUpdatedAt : undefined,
        doubtsSummaryCount:
          typeof val.doubtsSummaryCount === 'number' ? val.doubtsSummaryCount : undefined,
        ...(typeof val.revisionEnrolled === 'boolean'
          ? { revisionEnrolled: val.revisionEnrolled }
          : {}),
        ...(revisionCount !== undefined ? { revisionCount } : {}),
        ...(lastRevisedDateKey ? { lastRevisedDateKey } : {}),
        ...(nextDueDateKey ? { nextDueDateKey } : {}),
        ...(revisionIntervalDays !== undefined ? { revisionIntervalDays } : {}),
        ...(lastConfidence ? { lastConfidence } : {}),
        updatedAt: typeof val.updatedAt === 'number' ? val.updatedAt : Date.now(),
      };
    }
  }

  let doubts: DoubtItem[] | undefined;
  if (Array.isArray(parsed.doubts)) {
    doubts = parsed.doubts
      .filter((d): d is DoubtItem => Boolean(d && typeof d.id === 'string' && typeof d.title === 'string'))
      .map((d) => {
        const chap = getChapterById(d.chapterId);
        const subjectId = chap?.subjectId ?? (isValidSubjectId(d.subjectId) ? d.subjectId : 'physics');
        const chapterId = chap?.id ?? (typeof d.chapterId === 'string' ? d.chapterId : '');
        return {
          id: d.id,
          subjectId,
          chapterId,
          title: d.title.trim(),
          questionText: typeof d.questionText === 'string' ? d.questionText : d.title.trim(),
          imageDataUrl: typeof d.imageDataUrl === 'string' ? d.imageDataUrl : null,
          pyqYear: typeof d.pyqYear === 'number' && Number.isFinite(d.pyqYear) ? Math.floor(d.pyqYear) : null,
          status: d.status === 'resolved' ? 'resolved' : 'open',
          resolutionNote: typeof d.resolutionNote === 'string' ? d.resolutionNote : '',
          aiExplanation: typeof d.aiExplanation === 'string' ? d.aiExplanation : undefined,
          source:
            d.source === 'photo_ocr' || d.source === 'brain_dump' ? d.source : 'manual',
          createdAt: typeof d.createdAt === 'number' ? d.createdAt : Date.now(),
          updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : Date.now(),
        };
      });
  }

  let mistakes: MistakeItem[] | undefined;
  if (Array.isArray(parsed.mistakes)) {
    mistakes = parsed.mistakes
      .filter((m): m is MistakeItem =>
        Boolean(m && typeof m.id === 'string' && typeof m.title === 'string')
      )
      .map((m) => {
        const chap = getChapterById(m.chapterId);
        const subjectId =
          chap?.subjectId ?? (isValidSubjectId(m.subjectId) ? m.subjectId : 'physics');
        const chapterId = chap?.id ?? (typeof m.chapterId === 'string' ? m.chapterId : '');
        const repeatCount =
          typeof m.repeatCount === 'number' && Number.isFinite(m.repeatCount) && m.repeatCount >= 1
            ? Math.floor(m.repeatCount)
            : 1;
        return {
          id: m.id,
          subjectId,
          chapterId,
          title: m.title.trim(),
          mistakeText:
            typeof m.mistakeText === 'string' && m.mistakeText.trim()
              ? m.mistakeText.trim()
              : m.title.trim(),
          correctionNote: typeof m.correctionNote === 'string' ? m.correctionNote : '',
          mistakeType: isValidMistakeType(m.mistakeType) ? m.mistakeType : 'conceptual',
          sourceLabel:
            typeof m.sourceLabel === 'string' && m.sourceLabel.trim()
              ? m.sourceLabel.trim()
              : undefined,
          status: m.status === 'fixed' ? 'fixed' : 'active',
          repeatCount,
          lastRepeatedAt: typeof m.lastRepeatedAt === 'number' ? m.lastRepeatedAt : undefined,
          linkedDoubtId: typeof m.linkedDoubtId === 'string' ? m.linkedDoubtId : undefined,
          source:
            m.source === 'brain_dump' ||
            m.source === 'from_doubt' ||
            m.source === 'gemini_quick'
              ? m.source
              : 'manual',
          createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
          updatedAt: typeof m.updatedAt === 'number' ? m.updatedAt : Date.now(),
        };
      });
  }

  let studySettings: StudySettings | undefined;
  if (parsed.studySettings && typeof parsed.studySettings === 'object') {
    const start = Math.floor(Number(parsed.studySettings.pyqYearStart) || DEFAULT_STUDY_SETTINGS.pyqYearStart);
    const end = Math.floor(Number(parsed.studySettings.pyqYearEnd) || DEFAULT_STUDY_SETTINGS.pyqYearEnd);
    const revisionModel =
      typeof parsed.studySettings.revisionModel === 'string' &&
      parsed.studySettings.revisionModel.trim()
        ? parsed.studySettings.revisionModel.trim()
        : undefined;
    const rawThresh = Number(parsed.studySettings.revisionCoverageThreshold);
    const revisionCoverageThreshold =
      parsed.studySettings.revisionCoverageThreshold !== undefined && Number.isFinite(rawThresh)
        ? Math.max(5, Math.min(100, Math.round(rawThresh)))
        : undefined;
    const targetExamDateKey =
      typeof parsed.studySettings.targetExamDateKey === 'string' &&
      DATE_KEY_RE.test(parsed.studySettings.targetExamDateKey.trim())
        ? parsed.studySettings.targetExamDateKey.trim()
        : undefined;
    const targetExamLabel =
      typeof parsed.studySettings.targetExamLabel === 'string' &&
      parsed.studySettings.targetExamLabel.trim()
        ? parsed.studySettings.targetExamLabel.trim().slice(0, 32)
        : undefined;

    studySettings = {
      showArchivedNcert: Boolean(parsed.studySettings.showArchivedNcert),
      pyqYearStart: Math.max(1988, Math.min(2035, Math.min(start, end))),
      pyqYearEnd: Math.max(1988, Math.min(2035, Math.max(start, end))),
      ...(revisionModel ? { revisionModel } : {}),
      ...(revisionCoverageThreshold !== undefined ? { revisionCoverageThreshold } : {}),
      ...(targetExamDateKey ? { targetExamDateKey } : {}),
      ...(targetExamLabel ? { targetExamLabel } : {}),
    };
  }

  let revisionPlans: Record<string, DailyRevisionPlan> | undefined;
  if (parsed.revisionPlans && typeof parsed.revisionPlans === 'object') {
    const sanitizedPlans: Record<string, DailyRevisionPlan> = {};
    for (const [key, rawPlan] of Object.entries(parsed.revisionPlans)) {
      if (!rawPlan || typeof rawPlan !== 'object') continue;
      const dateKey =
        typeof rawPlan.dateKey === 'string' && DATE_KEY_RE.test(rawPlan.dateKey)
          ? rawPlan.dateKey
          : DATE_KEY_RE.test(key)
          ? key
          : null;
      if (!dateKey) continue;

      const rawItems = Array.isArray(rawPlan.items) ? rawPlan.items : [];
      const items: RevisionChecklistItem[] = [];
      for (const rawItem of rawItems) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        if (typeof rawItem.id !== 'string' || typeof rawItem.title !== 'string') continue;
        const chap = getChapterById(rawItem.chapterId);
        const subjectId =
          chap?.subjectId ?? (isValidSubjectId(rawItem.subjectId) ? rawItem.subjectId : 'physics');
        const chapterId = chap?.id ?? (typeof rawItem.chapterId === 'string' ? rawItem.chapterId : '');
        if (!chapterId) continue;

        const minsRaw = Number(rawItem.estimatedMinutes);
        const estimatedMinutes = Number.isFinite(minsRaw)
          ? Math.max(5, Math.min(60, Math.round(minsRaw)))
          : 15;
        const priority: RevisionChecklistItem['priority'] =
          rawItem.priority === 'high' || rawItem.priority === 'low' ? rawItem.priority : 'medium';
        const snoozedUntilDateKey =
          typeof rawItem.snoozedUntilDateKey === 'string' && DATE_KEY_RE.test(rawItem.snoozedUntilDateKey)
            ? rawItem.snoozedUntilDateKey
            : null;

        items.push({
          id: rawItem.id,
          subjectId,
          chapterId,
          title: rawItem.title.trim(),
          directive: typeof rawItem.directive === 'string' ? rawItem.directive.trim() : '',
          mode: isValidRevisionActionMode(rawItem.mode) ? rawItem.mode : 'active_recall',
          estimatedMinutes,
          reasonTag: typeof rawItem.reasonTag === 'string' ? rawItem.reasonTag.trim() : '',
          priority,
          completed: Boolean(rawItem.completed),
          completedAt: typeof rawItem.completedAt === 'number' ? rawItem.completedAt : null,
          ...(isValidRevisionConfidence(rawItem.confidence) ? { confidence: rawItem.confidence } : {}),
          snoozedUntilDateKey,
          linkedTaskId: typeof rawItem.linkedTaskId === 'string' ? rawItem.linkedTaskId : null,
        });
      }

      sanitizedPlans[dateKey] = {
        dateKey,
        budget: isValidRevisionBudgetPreset(rawPlan.budget) ? rawPlan.budget : 'standard',
        modelUsed:
          typeof rawPlan.modelUsed === 'string' && rawPlan.modelUsed.trim()
            ? rawPlan.modelUsed.trim()
            : DEFAULT_REVISION_GEMINI_MODEL,
        generatedAt: typeof rawPlan.generatedAt === 'number' ? rawPlan.generatedAt : Date.now(),
        ...(typeof rawPlan.coachNote === 'string' && rawPlan.coachNote.trim()
          ? { coachNote: rawPlan.coachNote.trim() }
          : {}),
        items,
        updatedAt: typeof rawPlan.updatedAt === 'number' ? rawPlan.updatedAt : Date.now(),
      };
    }
    if (Object.keys(sanitizedPlans).length > 0) {
      revisionPlans = sanitizedPlans;
    }
  }

  let vaultResources: VaultResource[] | undefined;
  if (Array.isArray(parsed.vaultResources)) {
    const sanitizedVault: VaultResource[] = [];
    for (const raw of parsed.vaultResources) {
      if (!raw || typeof raw !== 'object') continue;
      if (typeof raw.id !== 'string' || typeof raw.title !== 'string' || !raw.title.trim()) continue;
      if (!isValidVaultResourceType(raw.resourceType)) continue;
      const chap = getChapterById(typeof raw.chapterId === 'string' ? raw.chapterId : undefined);
      const subjectId =
        chap?.subjectId ?? (isValidSubjectId(raw.subjectId) ? raw.subjectId : 'physics');
      const chapterId = chap?.id ?? (typeof raw.chapterId === 'string' ? raw.chapterId : '');
      if (!chapterId) continue;

      const externalUrl =
        raw.resourceType === 'link' &&
        typeof raw.externalUrl === 'string' &&
        HTTP_URL_RE.test(raw.externalUrl.trim())
          ? raw.externalUrl.trim()
          : undefined;
      if (raw.resourceType === 'link' && !externalUrl) continue;

      let markdownContent: string | undefined;
      let markdownSizeBytes: number | undefined;
      if (raw.resourceType === 'markdown') {
        if (typeof raw.markdownContent !== 'string' || !raw.markdownContent.trim()) continue;
        const trimmedMd = raw.markdownContent.trim();
        const mdBytes = getUtf8ByteLength(trimmedMd);
        if (mdBytes > MAX_VAULT_MARKDOWN_BYTES) continue;
        markdownContent = trimmedMd;
        markdownSizeBytes = mdBytes;
      }

      const rawInline =
        raw.resourceType !== 'link' &&
        raw.resourceType !== 'markdown' &&
        typeof raw.inlineDataUrl === 'string' &&
        raw.inlineDataUrl.startsWith('data:') &&
        estimateDataUrlBytes(raw.inlineDataUrl) <= MAX_CLOUD_INLINE_BYTES
          ? raw.inlineDataUrl
          : null;

      const syncState: VaultResource['syncState'] =
        raw.resourceType === 'link' || raw.resourceType === 'markdown'
          ? 'cloud'
          : raw.syncState === 'local_only' || !rawInline
          ? 'local_only'
          : 'cloud';

      const mimeType =
        typeof raw.mimeType === 'string' && raw.mimeType.trim()
          ? raw.mimeType.trim()
          : raw.resourceType === 'markdown'
          ? 'text/markdown'
          : undefined;

      const sizeBytes =
        raw.resourceType === 'markdown'
          ? markdownSizeBytes
          : typeof raw.sizeBytes === 'number' && Number.isFinite(raw.sizeBytes) && raw.sizeBytes >= 0
          ? Math.floor(raw.sizeBytes)
          : undefined;

      sanitizedVault.push({
        id: raw.id,
        subjectId,
        chapterId,
        title: raw.title.trim(),
        resourceType: raw.resourceType,
        tag: isValidVaultResourceTag(raw.tag) ? raw.tag : 'short_notes',
        ...(typeof raw.note === 'string' && raw.note.trim() ? { note: raw.note.trim() } : {}),
        ...(typeof raw.fileName === 'string' && raw.fileName.trim()
          ? { fileName: raw.fileName.trim() }
          : {}),
        ...(mimeType ? { mimeType } : {}),
        ...(sizeBytes !== undefined ? { sizeBytes } : {}),
        ...(externalUrl ? { externalUrl } : {}),
        ...(markdownContent ? { markdownContent } : {}),
        inlineDataUrl:
          syncState === 'cloud' && raw.resourceType !== 'link' && raw.resourceType !== 'markdown'
            ? rawInline
            : null,
        syncState,
        createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
        updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
      });
    }
    if (sanitizedVault.length > 0) {
      vaultResources = sanitizedVault;
    }
  }

  let habits: HabitItem[] | undefined;
  if (Array.isArray(parsed.habits)) {
    const sanitizedHabits: HabitItem[] = [];
    for (const raw of parsed.habits) {
      if (!raw || typeof raw !== 'object') continue;
      if (typeof raw.id !== 'string' || typeof raw.title !== 'string' || !raw.title.trim()) continue;
      const scheduleType = raw.scheduleType === 'weekdays' ? 'weekdays' : 'daily';
      const rawWeekdays = Array.isArray(raw.weekdays) ? (raw.weekdays as WeekdayIndex[]) : [];
      const completedDateKeys = Array.isArray(raw.completedDateKeys)
        ? Array.from(
            new Set(
              raw.completedDateKeys.filter(
                (k): k is string => typeof k === 'string' && DATE_KEY_RE.test(k)
              )
            )
          ).sort((a, b) => b.localeCompare(a))
        : [];
      sanitizedHabits.push({
        id: raw.id,
        title: raw.title.trim(),
        colorToken: isValidHabitColorToken(raw.colorToken) ? raw.colorToken : 'green',
        scheduleType,
        weekdays: normalizeHabitWeekdays(scheduleType, rawWeekdays),
        completedDateKeys,
        ...(raw.archived === true ? { archived: true } : {}),
        order: typeof raw.order === 'number' && Number.isFinite(raw.order) ? raw.order : 0,
        createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
        updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
      });
    }
    if (sanitizedHabits.length > 0) {
      habits = sortHabitsForDisplay(sanitizedHabits);
    }
  }

  const hasV4Revision = Boolean(
    (vaultResources && vaultResources.length > 0) ||
      (revisionPlans && Object.keys(revisionPlans).length > 0) ||
      Object.values(chapterProgress ?? {}).some(hasChapterRevisionMetadata) ||
      Boolean(studySettings?.targetExamDateKey) ||
      Boolean(studySettings?.targetExamLabel)
  );

  const version: 1 | 2 | 3 | 4 | 5 =
    (habits && habits.length > 0) || parsed.version === 5
      ? 5
      : parsed.version === 4 || hasV4Revision
      ? 4
      : parsed.version === 3 || (mistakes && mistakes.length > 0)
      ? 3
      : parsed.version === 2 || chapterProgress || doubts
      ? 2
      : 1;

  return {
    version,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    app: 'Strike',
    tasks,
    logs,
    categories,
    ...(chapterProgress ? { chapterProgress } : {}),
    ...(doubts ? { doubts } : {}),
    ...(mistakes ? { mistakes } : {}),
    ...(studySettings ? { studySettings } : {}),
    ...(revisionPlans ? { revisionPlans } : {}),
    ...(vaultResources ? { vaultResources } : {}),
    ...(habits ? { habits } : {}),
  };
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
