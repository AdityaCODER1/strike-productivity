import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  Check,
  Clock,
  Cloud,
  FileText,
  Flame,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Link2,
  Loader2,
  NotebookText,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Timer,
  Undo2,
} from 'lucide-react';
import {
  NcertChapter,
  STUDY_SUBJECTS,
  StudySubjectId,
  getChapterById,
  getSubjectMeta,
} from '../data/ncertCatalog';
import {
  DEFAULT_REVISION_COVERAGE_THRESHOLD,
  DEFAULT_REVISION_GEMINI_MODEL,
  REVISION_ACTION_MODE_META,
  REVISION_BUDGET_META,
  RevisionBudgetPreset,
  RevisionChecklistItem,
  RevisionConfidence,
  VAULT_RESOURCE_TAGS,
  VAULT_RESOURCE_TAG_META,
  VaultResource,
  VaultResourceTag,
} from '../types/models';
import { ChapterSummaryScope } from '../services/gemini';
import { useStrike } from '../state/StrikeContext';
import {
  ChapterRevisionStatus,
  computeNextRevisionIntervalDays,
  getExamCompressionProfile,
  getRevisionScheduleBuckets,
} from '../state/revisionLogic';
import { formatVaultFileSize } from '../utils/imageCompression';

type RevisionSubView = 'today' | 'vault' | 'schedule' | 'retention';

interface RevisionPanelProps {
  onOpenChapterDetail: (chapterId: string) => void;
  onOpenChapterSummary: (chapter: NcertChapter, scope: ChapterSummaryScope) => void;
  onOpenVaultViewer: (resource: VaultResource) => void;
  onOpenVaultUpload: (defaults?: { subjectId?: StudySubjectId; chapterId?: string }) => void;
  onGoToChapters: () => void;
}

const BUDGET_OPTIONS: RevisionBudgetPreset[] = ['light', 'standard', 'deep'];
const REBALANCE_SPREAD_OPTIONS = [3, 5, 7] as const;

function getMarkdownPreviewSnippet(markdown?: string): string {
  if (!markdown) return '';
  const compact = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return compact.length > 110 ? `${compact.slice(0, 109).trimEnd()}…` : compact;
}

function isItemSnoozed(item: RevisionChecklistItem, todayKey: string): boolean {
  return Boolean(item.snoozedUntilDateKey && item.snoozedUntilDateKey > todayKey);
}

function formatDueText(status: ChapterRevisionStatus): string {
  if (status.daysOverdue > 0) {
    return `Overdue ${status.daysOverdue}d`;
  }
  if (status.daysUntilDue === 0) {
    return 'Due today';
  }
  if (status.daysUntilDue === 1) {
    return 'Tomorrow';
  }
  if (status.daysUntilDue !== null && status.daysUntilDue > 1) {
    return `In ${status.daysUntilDue}d`;
  }
  return 'Unscheduled';
}

function formatLastRevisedText(status: ChapterRevisionStatus): string {
  if (status.daysSinceLastRevision === null) {
    return 'Not revised yet';
  }
  if (status.daysSinceLastRevision === 0) {
    return 'Revised today';
  }
  if (status.daysSinceLastRevision === 1) {
    return 'Revised 1d ago';
  }
  return `Revised ${status.daysSinceLastRevision}d ago`;
}

export const RevisionPanel: React.FC<RevisionPanelProps> = ({
  onOpenChapterDetail,
  onOpenChapterSummary,
  onOpenVaultViewer,
  onOpenVaultUpload,
  onGoToChapters,
}) => {
  const {
    todayKey,
    tasks,
    logs,
    chapterProgress,
    mistakes,
    doubts,
    vaultResources,
    localVaultBlobIds,
    studySettings,
    preferences,
    revisionPlans,
    isGeneratingRevisionPlan,
    generateTodayRevisionPlan,
    completeRevisionItem,
    uncheckRevisionItem,
    snoozeRevisionItemToTomorrow,
    unsnoozeRevisionItem,
    sendRevisionItemToPlan,
    logManualChapterRevision,
    rebalanceOverdueChapters,
  } = useStrike();

  const [subView, setSubView] = useState<RevisionSubView>('today');
  const todayPlan = revisionPlans[todayKey] ?? null;
  const [selectedBudget, setSelectedBudget] = useState<RevisionBudgetPreset>(
    () => todayPlan?.budget ?? 'standard'
  );
  const [refreshingSubjectId, setRefreshingSubjectId] = useState<StudySubjectId | null>(null);
  const [activeConfidenceItemId, setActiveConfidenceItemId] = useState<string | null>(null);
  const [alsoLogToday, setAlsoLogToday] = useState(true);
  const [activeScheduleChapterId, setActiveScheduleChapterId] = useState<string | null>(null);
  const [retentionSubjectFilter, setRetentionSubjectFilter] = useState<'all' | StudySubjectId>('all');
  const [vaultSearch, setVaultSearch] = useState('');
  const [vaultSubjectFilter, setVaultSubjectFilter] = useState<'all' | StudySubjectId>('all');
  const [vaultTagFilter, setVaultTagFilter] = useState<'all' | VaultResourceTag>('all');
  const [showRebalanceConfirm, setShowRebalanceConfirm] = useState(false);
  const [rebalanceSpreadDays, setRebalanceSpreadDays] = useState<number>(5);

  const hasGeminiKey = Boolean(preferences.geminiApiKey.trim());
  const activeRevisionModel = studySettings.revisionModel || DEFAULT_REVISION_GEMINI_MODEL;
  const coverageThreshold =
    studySettings.revisionCoverageThreshold ?? DEFAULT_REVISION_COVERAGE_THRESHOLD;

  const examProfile = useMemo(
    () =>
      getExamCompressionProfile(
        todayKey,
        studySettings.targetExamDateKey,
        studySettings.targetExamLabel
      ),
    [todayKey, studySettings.targetExamDateKey, studySettings.targetExamLabel]
  );

  const scheduleBuckets = useMemo(
    () =>
      getRevisionScheduleBuckets({
        chapterProgress,
        logs,
        mistakes,
        doubts,
        todayKey,
        includeArchived: studySettings.showArchivedNcert,
        threshold: coverageThreshold,
      }),
    [
      chapterProgress,
      logs,
      mistakes,
      doubts,
      todayKey,
      studySettings.showArchivedNcert,
      coverageThreshold,
    ]
  );

  const statusByChapterId = useMemo(() => {
    const map = new Map<string, ChapterRevisionStatus>();
    for (const st of scheduleBuckets.eligibleStatuses) {
      map.set(st.chapter.id, st);
    }
    return map;
  }, [scheduleBuckets.eligibleStatuses]);

  const existingTaskIdSet = useMemo(() => new Set(tasks.map((t) => t.id)), [tasks]);

  // Exclude snoozed items from the X/Y done counter and remaining minutes
  const todayStats = useMemo(() => {
    if (!todayPlan) {
      return { done: 0, total: 0, snoozed: 0, remainingMinutes: 0, percent: 0 };
    }
    let done = 0;
    let total = 0;
    let snoozed = 0;
    let remainingMinutes = 0;
    for (const item of todayPlan.items) {
      if (isItemSnoozed(item, todayKey)) {
        snoozed += 1;
        continue;
      }
      total += 1;
      if (item.completed) {
        done += 1;
      } else {
        remainingMinutes += item.estimatedMinutes;
      }
    }
    const percent = total > 0 ? Math.round((done / total) * 100) : 0;
    return { done, total, snoozed, remainingMinutes, percent };
  }, [todayPlan, todayKey]);

  const subjectChecklistGroups = useMemo(() => {
    return STUDY_SUBJECTS.map((subj) => {
      const items = (todayPlan?.items ?? []).filter((item) => item.subjectId === subj.id);
      const sortedItems = [...items].sort((a, b) => {
        const aSnoozed = isItemSnoozed(a, todayKey) ? 1 : 0;
        const bSnoozed = isItemSnoozed(b, todayKey) ? 1 : 0;
        if (aSnoozed !== bSnoozed) return aSnoozed - bSnoozed;
        const aDone = a.completed ? 1 : 0;
        const bDone = b.completed ? 1 : 0;
        return aDone - bDone;
      });
      const eligibleCount = scheduleBuckets.eligibleStatuses.filter(
        (s) => s.chapter.subjectId === subj.id
      ).length;
      return { subj, items: sortedItems, eligibleCount };
    }).filter((group) => group.items.length > 0 || group.eligibleCount > 0);
  }, [todayPlan, todayKey, scheduleBuckets.eligibleStatuses]);

  // Deduplicated Schedule sections: un-snoozed R0 chapters live in "Studied · Not Yet Revised (R0)",
  // while R1+ (and explicitly snoozed) chapters live in date buckets.
  const deduplicatedSchedule = useMemo(() => {
    const isUnrevisedR0 = (st: ChapterRevisionStatus) =>
      st.revisionCount === 0 && !st.progress?.nextDueDateKey;

    return {
      overdue: scheduleBuckets.overdue.filter((st) => !isUnrevisedR0(st)),
      dueToday: scheduleBuckets.dueToday.filter((st) => !isUnrevisedR0(st)),
      next7Days: scheduleBuckets.next7Days.filter((st) => !isUnrevisedR0(st)),
      later: scheduleBuckets.later.filter((st) => !isUnrevisedR0(st)),
      unrevisedR0: scheduleBuckets.unrevisedStudied.filter((st) => isUnrevisedR0(st)),
    };
  }, [scheduleBuckets]);

  const retentionData = useMemo(() => {
    const list =
      retentionSubjectFilter === 'all'
        ? scheduleBuckets.eligibleStatuses
        : scheduleBuckets.eligibleStatuses.filter(
            (st) => st.chapter.subjectId === retentionSubjectFilter
          );
    let fresh = 0;
    let dueSoon = 0;
    let overdue = 0;
    for (const st of list) {
      if (st.health === 'overdue') overdue += 1;
      else if (st.health === 'due_soon') dueSoon += 1;
      else fresh += 1;
    }
    return { list, fresh, dueSoon, overdue };
  }, [scheduleBuckets.eligibleStatuses, retentionSubjectFilter]);

  const localVaultBlobIdSet = useMemo(() => new Set(localVaultBlobIds), [localVaultBlobIds]);

  const { vaultByChapter, vaultChapterCount, filteredVaultGroups } = useMemo(() => {
    const byChapter = new Map<string, VaultResource[]>();
    for (const item of vaultResources) {
      const list = byChapter.get(item.chapterId);
      if (list) list.push(item);
      else byChapter.set(item.chapterId, [item]);
    }

    const q = vaultSearch.trim().toLowerCase();
    const filtered = vaultResources.filter((item) => {
      if (vaultSubjectFilter !== 'all' && item.subjectId !== vaultSubjectFilter) return false;
      if (vaultTagFilter !== 'all' && item.tag !== vaultTagFilter) return false;
      if (q) {
        const chap = getChapterById(item.chapterId);
        const tagLabel = VAULT_RESOURCE_TAG_META[item.tag]?.label ?? '';
        const hay = `${item.title} ${item.note ?? ''} ${item.markdownContent ?? ''} ${
          item.fileName ?? ''
        } ${tagLabel} ${chap?.title ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const groupsMap = new Map<
      string,
      {
        chapterId: string;
        subjectId: StudySubjectId;
        chapter?: NcertChapter;
        items: VaultResource[];
      }
    >();
    for (const item of filtered) {
      const chap = getChapterById(item.chapterId);
      const existing = groupsMap.get(item.chapterId);
      if (existing) {
        existing.items.push(item);
      } else {
        groupsMap.set(item.chapterId, {
          chapterId: item.chapterId,
          subjectId: chap?.subjectId ?? item.subjectId,
          chapter: chap,
          items: [item],
        });
      }
    }

    return {
      vaultByChapter: byChapter,
      vaultChapterCount: byChapter.size,
      filteredVaultGroups: Array.from(groupsMap.values()),
    };
  }, [vaultResources, vaultSearch, vaultSubjectFilter, vaultTagFilter]);

  const handleGenerateAll = async () => {
    setRefreshingSubjectId(null);
    setActiveConfidenceItemId(null);
    await generateTodayRevisionPlan(selectedBudget);
  };

  const handleRefreshSubject = async (subjectId: StudySubjectId) => {
    setRefreshingSubjectId(subjectId);
    setActiveConfidenceItemId(null);
    try {
      await generateTodayRevisionPlan(selectedBudget, { subjectOnly: subjectId });
    } finally {
      setRefreshingSubjectId(null);
    }
  };

  const overdueCount = scheduleBuckets.overdue.length;

  const openRebalanceConfirm = () => {
    const smartDefault = overdueCount <= 4 ? 3 : overdueCount <= 9 ? 5 : 7;
    setRebalanceSpreadDays(smartDefault);
    setShowRebalanceConfirm(true);
  };

  const renderRebalanceConfirmBar = () => (
    <div className="rebalance-confirm-bar" role="group" aria-label="Rebalance overdue spread options">
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span className="log-meta-note" style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
          Spread across:
        </span>
        <div className="rebalance-spread-pills" role="radiogroup" aria-label="Spread days">
          {REBALANCE_SPREAD_OPTIONS.map((days) => {
            const active = rebalanceSpreadDays === days;
            return (
              <button
                key={days}
                type="button"
                role="radio"
                aria-checked={active}
                className={`filter-pill filter-pill--compact ${
                  active ? 'filter-pill--active' : ''
                }`}
                onClick={() => setRebalanceSpreadDays(days)}
              >
                {days}d
              </button>
            );
          })}
        </div>
      </div>
      <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
        <button
          type="button"
          className="btn btn--secondary btn--sm btn--pill"
          onClick={() => setShowRebalanceConfirm(false)}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn btn--primary btn--sm btn--pill"
          onClick={() => {
            rebalanceOverdueChapters(rebalanceSpreadDays);
            setShowRebalanceConfirm(false);
          }}
        >
          Apply
        </button>
      </div>
    </div>
  );

  const renderConfidencePicker = (
    chapterId: string,
    onPick: (confidence: RevisionConfidence) => void,
    options?: { showLogToggle?: boolean; onCancel?: () => void }
  ) => {
    const status = statusByChapterId.get(chapterId);
    const existing = chapterProgress[chapterId];
    const volatilityLevel = status?.volatility.level ?? 'medium';

    const shakyDays = computeNextRevisionIntervalDays({
      existing,
      volatilityLevel,
      confidence: 'shaky',
      todayKey,
      targetExamDateKey: studySettings.targetExamDateKey,
    });
    const okayDays = computeNextRevisionIntervalDays({
      existing,
      volatilityLevel,
      confidence: 'okay',
      todayKey,
      targetExamDateKey: studySettings.targetExamDateKey,
    });
    const solidDays = computeNextRevisionIntervalDays({
      existing,
      volatilityLevel,
      confidence: 'solid',
      todayKey,
      targetExamDateKey: studySettings.targetExamDateKey,
    });

    return (
      <div className="revision-confidence-bar" role="group" aria-label="Rate recall confidence">
        <div className="revision-confidence-pills">
          <button
            type="button"
            className="revision-confidence-pill revision-confidence-pill--shaky"
            onClick={() => onPick('shaky')}
          >
            Shaky · {shakyDays}d
          </button>
          <button
            type="button"
            className="revision-confidence-pill revision-confidence-pill--okay"
            onClick={() => onPick('okay')}
          >
            Okay · {okayDays}d
          </button>
          <button
            type="button"
            className="revision-confidence-pill revision-confidence-pill--solid"
            onClick={() => onPick('solid')}
          >
            Solid · {solidDays}d
          </button>
        </div>
        {(options?.showLogToggle || options?.onCancel) && (
          <div className="row-between" style={{ gap: 8 }}>
            {options?.showLogToggle ? (
              <label className="revision-log-toggle">
                <input
                  type="checkbox"
                  checked={alsoLogToday}
                  onChange={(e) => setAlsoLogToday(e.target.checked)}
                />
                <span>Also log to Today</span>
              </label>
            ) : (
              <span />
            )}
            {options?.onCancel && (
              <button
                type="button"
                className="log-meta-note"
                style={{ color: 'var(--text-secondary)' }}
                onClick={options.onCancel}
              >
                Cancel
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderScheduleSection = (
    title: string,
    items: ChapterRevisionStatus[],
    tone?: 'overdue' | 'due' | 'r0' | 'default'
  ) => {
    if (items.length === 0) return null;
    return (
      <section className="ios-group" aria-label={title}>
        <div className="ios-group-header">
          <h3
            className="ios-group-title"
            style={
              tone === 'overdue'
                ? { color: 'var(--accent-coral)' }
                : tone === 'due'
                ? { color: 'var(--accent-amber)' }
                : undefined
            }
          >
            {title}
          </h3>
          <span className="ios-group-count">{items.length}</span>
        </div>
        <div className="ios-list">
          {items.map((status) => {
            const subj = getSubjectMeta(status.chapter.subjectId);
            const isPicking = activeScheduleChapterId === status.chapter.id;
            return (
              <div
                key={status.chapter.id}
                className="ios-row ios-row--flush revision-schedule-row"
              >
                <div className="row-between" style={{ width: '100%', alignItems: 'flex-start' }}>
                  <button
                    type="button"
                    className="revision-schedule-main"
                    onClick={() => onOpenChapterDetail(status.chapter.id)}
                  >
                    <div className="row-gap" style={{ gap: 7, flexWrap: 'wrap' }}>
                      <span className={`cat-dot cat-swatch--${subj.colorToken}`} />
                      <span className="revision-item-title">{status.chapter.title}</span>
                    </div>
                    <div className="revision-meta-row">
                      <span className="revision-cycle-badge">R{status.revisionCount}</span>
                      <span
                        className={`revision-due-label ${
                          status.daysOverdue > 0
                            ? 'revision-due-label--overdue'
                            : status.daysUntilDue === 0
                            ? 'revision-due-label--today'
                            : ''
                        }`}
                      >
                        {formatDueText(status)}
                      </span>
                      {status.volatility.level === 'high' && (
                        <span className="revision-volatility-pill">
                          <Flame size={10} />
                          Volatile
                        </span>
                      )}
                      {status.activeMistakeCount > 0 && (
                        <span className="log-meta-note">
                          {status.activeMistakeCount}{' '}
                          {status.activeMistakeCount === 1 ? 'mistake' : 'mistakes'}
                        </span>
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    className={`btn btn--sm btn--pill ${
                      isPicking ? 'btn--primary' : 'btn--tinted'
                    }`}
                    aria-expanded={isPicking}
                    onClick={() =>
                      setActiveScheduleChapterId((curr) =>
                        curr === status.chapter.id ? null : status.chapter.id
                      )
                    }
                  >
                    Revised
                  </button>
                </div>

                {isPicking &&
                  renderConfidencePicker(
                    status.chapter.id,
                    (confidence) => {
                      logManualChapterRevision(status.chapter.id, confidence, {
                        alsoLogToday: true,
                      });
                      setActiveScheduleChapterId(null);
                    },
                    {
                      onCancel: () => setActiveScheduleChapterId(null),
                    }
                  )}
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  const examCountdownTone =
    examProfile?.tier === 'final_stretch'
      ? 'coral'
      : examProfile?.tier === 'sprint' || examProfile?.tier === 'final_month'
      ? 'amber'
      : 'blue';

  return (
    <div className="stack-md">
      {/* Compact Target Exam Countdown Pill */}
      {examProfile && (
        <div
          className={`exam-countdown-pill exam-countdown-pill--${examCountdownTone}`}
          role="status"
          aria-label={`Target exam countdown: ${examProfile.label}`}
        >
          <span className="row-gap" style={{ gap: 6, minWidth: 0 }}>
            <Timer size={13} style={{ flexShrink: 0 }} />
            <span className="exam-countdown-label">{examProfile.label}</span>
          </span>
          <span className="exam-countdown-meta">
            {examProfile.tier === 'normal'
              ? studySettings.targetExamDateKey
              : `${examProfile.examLabel} · max ${examProfile.maxIntervalDays}d`}
          </span>
        </div>
      )}

      {/* Inner Segmented Control: Today | Vault | Schedule | Retention */}
      <div className="ios-segmented ios-segmented--compact" role="tablist" aria-label="Revision views">
        <button
          id="revise-subview-today"
          type="button"
          role="tab"
          aria-selected={subView === 'today'}
          className={`ios-segmented-btn ${subView === 'today' ? 'ios-segmented-btn--active' : ''}`}
          onClick={() => setSubView('today')}
        >
          Today
        </button>
        <button
          id="revise-subview-vault"
          type="button"
          role="tab"
          aria-selected={subView === 'vault'}
          className={`ios-segmented-btn ${subView === 'vault' ? 'ios-segmented-btn--active' : ''}`}
          onClick={() => setSubView('vault')}
        >
          Vault{vaultResources.length > 0 ? ` (${vaultResources.length})` : ''}
        </button>
        <button
          id="revise-subview-schedule"
          type="button"
          role="tab"
          aria-selected={subView === 'schedule'}
          className={`ios-segmented-btn ${
            subView === 'schedule' ? 'ios-segmented-btn--active' : ''
          }`}
          onClick={() => setSubView('schedule')}
        >
          Schedule
          {scheduleBuckets.overdue.length + scheduleBuckets.dueToday.length > 0
            ? ` (${scheduleBuckets.overdue.length + scheduleBuckets.dueToday.length})`
            : ''}
        </button>
        <button
          id="revise-subview-retention"
          type="button"
          role="tab"
          aria-selected={subView === 'retention'}
          className={`ios-segmented-btn ${
            subView === 'retention' ? 'ios-segmented-btn--active' : ''
          }`}
          onClick={() => setSubView('retention')}
        >
          Retention
        </button>
      </div>

      {/* ========================== TODAY SUB-VIEW ========================== */}
      {subView === 'today' && (
        <>
          {/* Compact Control Card */}
          <section className="ios-card revision-control-card" aria-label="Daily revision controls">
            <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div className="ios-segmented" role="radiogroup" aria-label="Revision time budget">
                {BUDGET_OPTIONS.map((preset) => {
                  const meta = REVISION_BUDGET_META[preset];
                  const active = selectedBudget === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`ios-segmented-btn ${active ? 'ios-segmented-btn--active' : ''}`}
                      style={{ padding: '5px 11px', fontSize: 12.5 }}
                      onClick={() => setSelectedBudget(preset)}
                    >
                      {meta.shortLabel}
                    </button>
                  );
                })}
              </div>

              <span className="revision-model-chip" title="Revision Planner model">
                <Sparkles size={11} />
                <span>{hasGeminiKey ? activeRevisionModel : 'Offline'}</span>
              </span>
            </div>

            <button
              id="generate-revision-plan-btn"
              type="button"
              className="btn btn--primary btn--full"
              disabled={isGeneratingRevisionPlan || scheduleBuckets.eligibleStatuses.length === 0}
              onClick={() => void handleGenerateAll()}
            >
              {isGeneratingRevisionPlan && !refreshingSubjectId ? (
                <>
                  <Loader2 size={16} className="spin" />
                  Building Checklist…
                </>
              ) : (
                <>
                  {todayPlan ? <RefreshCw size={15} /> : <Sparkles size={15} />}
                  {todayPlan ? 'Regenerate Checklist' : 'Generate Checklist'}
                </>
              )}
            </button>

            {overdueCount >= 3 && (
              <div className="stack-sm" style={{ gap: 8 }}>
                <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <span className="log-meta-note" style={{ color: 'var(--accent-coral)' }}>
                    {overdueCount} overdue chapters in backlog
                  </span>
                  {!showRebalanceConfirm && (
                    <button
                      type="button"
                      className="group-action-chip group-action-chip--primary"
                      onClick={openRebalanceConfirm}
                    >
                      <CalendarClock size={11} />
                      Rebalance Backlog
                    </button>
                  )}
                </div>
                {showRebalanceConfirm && renderRebalanceConfirmBar()}
              </div>
            )}

            {todayPlan && (
              <div className="stack-sm" style={{ gap: 6 }}>
                <div className="row-between">
                  <span className="revision-progress-text">
                    {todayStats.done}/{todayStats.total} done · ~{todayStats.remainingMinutes}m left
                    {todayStats.snoozed > 0 ? ` · ${todayStats.snoozed} snoozed` : ''}
                  </span>
                  <span className="log-meta-note">{todayStats.percent}%</span>
                </div>
                <div className="study-progress-track" style={{ height: 6 }}>
                  <div
                    className={`study-progress-fill ${
                      todayStats.percent === 100
                        ? 'study-progress-fill--green'
                        : 'study-progress-fill--blue'
                    }`}
                    style={{ width: `${todayStats.percent}%` }}
                  />
                </div>
              </div>
            )}
          </section>

          {/* Empty State: No Eligible Studied Chapters Yet */}
          {scheduleBuckets.eligibleStatuses.length === 0 ? (
            <div className="ios-card">
              <div className="empty-state">
                <div className="empty-state-icon">
                  <BookOpen size={20} />
                </div>
                <p className="empty-state-title">No chapters ready to revise yet</p>
                <p className="empty-state-subtitle">
                  Chapters auto-appear once coverage reaches {coverageThreshold}% (or after 2+
                  study logs / 2+ PYQ years). You can also enroll any chapter manually.
                </p>
                <button
                  type="button"
                  className="btn btn--tinted btn--sm btn--pill"
                  style={{ marginTop: 8 }}
                  onClick={onGoToChapters}
                >
                  Browse Chapters
                </button>
              </div>
            </div>
          ) : !todayPlan ? (
            <div className="ios-card">
              <div className="empty-state" style={{ padding: '22px 14px' }}>
                <div className="empty-state-icon">
                  <CalendarClock size={20} />
                </div>
                <p className="empty-state-title">
                  {scheduleBuckets.eligibleStatuses.length}{' '}
                  {scheduleBuckets.eligibleStatuses.length === 1 ? 'chapter' : 'chapters'} tracked
                  for revision
                </p>
                <p className="empty-state-subtitle">
                  {scheduleBuckets.overdue.length > 0
                    ? `${scheduleBuckets.overdue.length} overdue and ${scheduleBuckets.dueToday.length} due today. Tap Generate Checklist above for your PCB drills.`
                    : `Pick a time budget above and tap Generate Checklist for concrete subject-wise drills.`}
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Coach Note Banner */}
              {todayPlan.coachNote && (
                <div className="revision-coach-banner" role="note">
                  <Sparkles size={14} style={{ color: 'var(--accent-blue)', flexShrink: 0, marginTop: 2 }} />
                  <span>{todayPlan.coachNote}</span>
                </div>
              )}

              {/* Subject-wise Checklist Groups (Physics, Chemistry, Biology) */}
              {subjectChecklistGroups.map(({ subj, items, eligibleCount }) => {
                const isRefreshingThis =
                  isGeneratingRevisionPlan && refreshingSubjectId === subj.id;
                const activeSubjectCount = items.filter((i) => !isItemSnoozed(i, todayKey)).length;

                return (
                  <section key={subj.id} className="ios-group" aria-label={`${subj.name} revision`}>
                    <div className="ios-group-header">
                      <h3 className="ios-group-title row-gap" style={{ gap: 7 }}>
                        <span className={`cat-dot cat-swatch--${subj.colorToken}`} />
                        <span>{subj.name}</span>
                        {activeSubjectCount > 0 && (
                          <span className="ios-group-count">({activeSubjectCount})</span>
                        )}
                      </h3>
                      <button
                        type="button"
                        className="group-action-chip"
                        aria-label={`Refresh ${subj.name}`}
                        disabled={isGeneratingRevisionPlan || eligibleCount === 0}
                        onClick={() => void handleRefreshSubject(subj.id)}
                      >
                        {isRefreshingThis ? (
                          <Loader2 size={11} className="spin" />
                        ) : (
                          <RefreshCw size={11} />
                        )}
                        <span>Refresh</span>
                      </button>
                    </div>

                    {items.length > 0 ? (
                      <div className="ios-list">
                        {items.map((item) => {
                          const snoozed = isItemSnoozed(item, todayKey);
                          const modeMeta = REVISION_ACTION_MODE_META[item.mode];
                          const chapter = getChapterById(item.chapterId);
                          const isPickingConfidence =
                            !snoozed && !item.completed && activeConfidenceItemId === item.id;
                          const linkedToPlan = Boolean(
                            item.linkedTaskId && existingTaskIdSet.has(item.linkedTaskId)
                          );
                          const status = statusByChapterId.get(item.chapterId);
                          const summaryScope: ChapterSummaryScope =
                            item.mode === 'doubt_clear' && (status?.openDoubtCount ?? 0) > 0
                              ? 'doubts'
                              : (status?.activeMistakeCount ?? 0) > 0
                              ? 'mistakes'
                              : (status?.openDoubtCount ?? 0) > 0
                              ? 'doubts'
                              : 'mistakes';

                          return (
                            <div
                              key={item.id}
                              className={`ios-row ios-row--flush revision-item-row ${
                                snoozed ? 'revision-item-row--snoozed' : ''
                              }`}
                            >
                              <div className="revision-item-top">
                                <button
                                  type="button"
                                  className={`ios-checkbox ${
                                    item.completed ? 'ios-checkbox--checked' : ''
                                  }`}
                                  style={{ marginTop: 2 }}
                                  disabled={snoozed}
                                  aria-label={
                                    snoozed
                                      ? `"${item.title}" is snoozed to tomorrow`
                                      : item.completed
                                      ? `Mark "${item.title}" incomplete`
                                      : `Complete revision "${item.title}"`
                                  }
                                  aria-pressed={item.completed}
                                  onClick={() => {
                                    if (item.completed) {
                                      uncheckRevisionItem(todayPlan.dateKey, item.id);
                                      setActiveConfidenceItemId(null);
                                    } else {
                                      setActiveConfidenceItemId((curr) =>
                                        curr === item.id ? null : item.id
                                      );
                                    }
                                  }}
                                >
                                  {item.completed && <Check size={14} strokeWidth={3} />}
                                </button>

                                <div className="revision-item-body">
                                  <div className="row-between" style={{ alignItems: 'flex-start' }}>
                                    <span
                                      className={`revision-item-title ${
                                        item.completed ? 'task-title--done' : ''
                                      }`}
                                    >
                                      {item.title}
                                    </span>
                                    <span className="revision-time-chip">
                                      <Clock size={10} />
                                      {item.estimatedMinutes}m
                                    </span>
                                  </div>

                                  {item.directive && (
                                    <p className="revision-directive">{item.directive}</p>
                                  )}

                                  <div className="revision-meta-row">
                                    <span className={`cat-pill cat-token--${modeMeta.colorToken}`}>
                                      {modeMeta.label}
                                    </span>
                                    {item.reasonTag && (
                                      <span className="revision-reason-pill">{item.reasonTag}</span>
                                    )}
                                    {item.completed && item.confidence && (
                                      <span
                                        className={`revision-done-conf revision-done-conf--${item.confidence}`}
                                      >
                                        {item.confidence === 'shaky'
                                          ? 'Shaky'
                                          : item.confidence === 'solid'
                                          ? 'Solid'
                                          : 'Okay'}
                                      </span>
                                    )}
                                    {snoozed && (
                                      <span className="revision-snoozed-pill">
                                        Snoozed to tomorrow
                                      </span>
                                    )}
                                  </div>

                                  <div className="revision-actions-row">
                                    {chapter && (
                                      <button
                                        type="button"
                                        className="study-chapter-chip"
                                        onClick={() => onOpenChapterDetail(chapter.id)}
                                      >
                                        <span className={`cat-dot cat-swatch--${subj.colorToken}`} />
                                        <span>{chapter.title}</span>
                                      </button>
                                    )}

                                    {chapter &&
                                      ((status?.activeMistakeCount ?? 0) > 0 ||
                                        (status?.openDoubtCount ?? 0) > 0) && (
                                        <button
                                          type="button"
                                          className="bucket-chip bucket-chip--compact"
                                          onClick={() => onOpenChapterSummary(chapter, summaryScope)}
                                        >
                                          <FileText size={11} />
                                          Summary
                                        </button>
                                      )}

                                    {(() => {
                                      const chapVaultItems = vaultByChapter.get(item.chapterId) ?? [];
                                      if (chapVaultItems.length === 0) return null;
                                      return (
                                        <button
                                          type="button"
                                          className="bucket-chip bucket-chip--compact"
                                          aria-label={`Open Vault for ${chapter?.title ?? item.chapterId} (${chapVaultItems.length})`}
                                          onClick={() => onOpenVaultViewer(chapVaultItems[0])}
                                        >
                                          <FolderOpen size={11} />
                                          Vault ({chapVaultItems.length})
                                        </button>
                                      );
                                    })()}

                                    {snoozed ? (
                                      <button
                                        type="button"
                                        className="group-action-chip group-action-chip--primary"
                                        aria-label={`Undo snooze for "${item.title}"`}
                                        onClick={() =>
                                          unsnoozeRevisionItem(todayPlan.dateKey, item.id)
                                        }
                                      >
                                        <Undo2 size={11} />
                                        Undo
                                      </button>
                                    ) : (
                                      !item.completed && (
                                        <>
                                          <button
                                            type="button"
                                            className="bucket-chip bucket-chip--compact"
                                            disabled={linkedToPlan}
                                            aria-label={`Send "${item.title}" to Plan`}
                                            onClick={() =>
                                              sendRevisionItemToPlan(todayPlan.dateKey, item.id)
                                            }
                                          >
                                            <Send size={10} />
                                            {linkedToPlan ? 'In Plan' : 'Plan'}
                                          </button>
                                          <button
                                            type="button"
                                            className="bucket-chip bucket-chip--compact"
                                            aria-label={`Snooze "${item.title}" to tomorrow`}
                                            onClick={() => {
                                              setActiveConfidenceItemId((curr) =>
                                                curr === item.id ? null : curr
                                              );
                                              snoozeRevisionItemToTomorrow(
                                                todayPlan.dateKey,
                                                item.id
                                              );
                                            }}
                                          >
                                            Snooze
                                          </button>
                                        </>
                                      )
                                    )}
                                  </div>
                                </div>
                              </div>

                              {isPickingConfidence &&
                                renderConfidencePicker(
                                  item.chapterId,
                                  (confidence) => {
                                    completeRevisionItem(todayPlan.dateKey, item.id, confidence, {
                                      alsoLogToday,
                                    });
                                    setActiveConfidenceItemId(null);
                                  },
                                  {
                                    showLogToggle: true,
                                    onCancel: () => setActiveConfidenceItemId(null),
                                  }
                                )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="ios-card" style={{ padding: '12px 14px' }}>
                        <span className="field-hint">
                          No {subj.name} drills in today’s list yet — tap Refresh to add{' '}
                          {subj.name} items.
                        </span>
                      </div>
                    )}
                  </section>
                );
              })}
            </>
          )}
        </>
      )}

      {/* ========================== VAULT SUB-VIEW ========================== */}
      {subView === 'vault' && (
        <>
          <section className="ios-card revision-control-card" aria-label="Chapter Study Vault">
            <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div className="stack-sm" style={{ gap: 2 }}>
                <span className="ios-group-title">Chapter Study Vault</span>
                <span className="field-hint">
                  {vaultResources.length}{' '}
                  {vaultResources.length === 1 ? 'file' : 'files'} across {vaultChapterCount}{' '}
                  {vaultChapterCount === 1 ? 'chapter' : 'chapters'}
                </span>
              </div>
              <button
                id="vault-add-btn"
                type="button"
                className="btn btn--primary btn--sm btn--pill"
                onClick={() =>
                  onOpenVaultUpload(
                    vaultSubjectFilter !== 'all' ? { subjectId: vaultSubjectFilter } : undefined
                  )
                }
              >
                <Plus size={14} />
                Add File / Link
              </button>
            </div>
          </section>

          {/* Search + Subject Filter + Tag Filter */}
          <div className="stack-sm">
            <div style={{ position: 'relative' }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-tertiary)',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="search"
                className="ios-input"
                style={{ paddingLeft: 36, fontSize: 14.5 }}
                placeholder="Search notes, formulas, trends, PDFs, or chapters…"
                value={vaultSearch}
                onChange={(e) => setVaultSearch(e.target.value)}
              />
            </div>

            <div className="filter-strip" role="tablist" aria-label="Filter vault by subject">
              <button
                type="button"
                role="tab"
                aria-selected={vaultSubjectFilter === 'all'}
                className={`filter-pill ${vaultSubjectFilter === 'all' ? 'filter-pill--active' : ''}`}
                onClick={() => setVaultSubjectFilter('all')}
              >
                All
              </button>
              {STUDY_SUBJECTS.map((subj) => (
                <button
                  key={subj.id}
                  type="button"
                  role="tab"
                  aria-selected={vaultSubjectFilter === subj.id}
                  className={`filter-pill ${
                    vaultSubjectFilter === subj.id ? 'filter-pill--active' : ''
                  }`}
                  onClick={() => setVaultSubjectFilter(subj.id)}
                >
                  <span
                    className={`cat-dot cat-swatch--${subj.colorToken}`}
                    style={vaultSubjectFilter === subj.id ? { background: '#ffffff' } : undefined}
                  />
                  {subj.name}
                </button>
              ))}
            </div>

            <div className="filter-strip" role="tablist" aria-label="Filter vault by tag">
              <button
                type="button"
                role="tab"
                aria-selected={vaultTagFilter === 'all'}
                className={`filter-pill ${vaultTagFilter === 'all' ? 'filter-pill--active' : ''}`}
                onClick={() => setVaultTagFilter('all')}
              >
                All Tags
              </button>
              {VAULT_RESOURCE_TAGS.map((tagKey) => {
                const meta = VAULT_RESOURCE_TAG_META[tagKey];
                const active = vaultTagFilter === tagKey;
                return (
                  <button
                    key={tagKey}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`filter-pill ${active ? 'filter-pill--active' : ''}`}
                    onClick={() => setVaultTagFilter(tagKey)}
                  >
                    <span
                      className={`cat-dot cat-swatch--${meta.colorToken}`}
                      style={active ? { background: '#ffffff' } : undefined}
                    />
                    {meta.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredVaultGroups.length > 0 ? (
            filteredVaultGroups.map((group) => {
              const subj = getSubjectMeta(group.subjectId);
              return (
                <section
                  key={group.chapterId}
                  className="ios-group"
                  aria-label={`Vault for ${group.chapter?.title ?? group.chapterId}`}
                >
                  <div className="ios-group-header">
                    <button
                      type="button"
                      className="ios-group-title row-gap"
                      style={{ gap: 7, textAlign: 'left', minWidth: 0 }}
                      onClick={() => group.chapter && onOpenChapterDetail(group.chapter.id)}
                    >
                      <span className={`cat-dot cat-swatch--${subj.colorToken}`} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {group.chapter
                          ? `Cl.${group.chapter.classLevel} · ${group.chapter.title}`
                          : group.chapterId}
                      </span>
                      <span className="ios-group-count">({group.items.length})</span>
                    </button>
                    <button
                      type="button"
                      className="group-action-chip"
                      aria-label={`Add Vault item to ${group.chapter?.title ?? group.chapterId}`}
                      onClick={() =>
                        onOpenVaultUpload({
                          subjectId: group.subjectId,
                          chapterId: group.chapterId,
                        })
                      }
                    >
                      <Plus size={11} />
                      Add
                    </button>
                  </div>

                  <div className="ios-list">
                    {group.items.map((item) => {
                      const tagMeta = VAULT_RESOURCE_TAG_META[item.tag];
                      const hasLocalCopy =
                        item.resourceType === 'link' ||
                        item.resourceType === 'markdown' ||
                        Boolean(item.inlineDataUrl) ||
                        localVaultBlobIdSet.has(item.id);
                      const subtitleText =
                        item.note ||
                        (item.resourceType === 'markdown'
                          ? getMarkdownPreviewSnippet(item.markdownContent)
                          : '');

                      return (
                        <button
                          key={item.id}
                          type="button"
                          className="ios-row ios-row--flush ios-row-interactive vault-item-row"
                          onClick={() => onOpenVaultViewer(item)}
                        >
                          {item.resourceType === 'image' && item.inlineDataUrl ? (
                            <img
                              src={item.inlineDataUrl}
                              alt=""
                              className="vault-thumb"
                            />
                          ) : (
                            <span
                              className={`vault-type-badge vault-type-badge--${item.resourceType}`}
                              aria-hidden="true"
                            >
                              {item.resourceType === 'pdf' ? (
                                <FileText size={16} />
                              ) : item.resourceType === 'image' ? (
                                <ImageIcon size={16} />
                              ) : item.resourceType === 'markdown' ? (
                                <NotebookText size={16} />
                              ) : (
                                <Link2 size={16} />
                              )}
                            </span>
                          )}

                          <div className="revision-schedule-main" style={{ flex: 1 }}>
                            <span className="revision-item-title">{item.title}</span>
                            {subtitleText && (
                              <span className="field-hint vault-md-snippet">
                                {subtitleText}
                              </span>
                            )}
                            <div className="revision-meta-row">
                              <span className={`cat-pill cat-token--${tagMeta.colorToken}`}>
                                {tagMeta.shortLabel}
                              </span>
                              {item.sizeBytes ? (
                                <span className="log-meta-note">
                                  {formatVaultFileSize(item.sizeBytes)}
                                </span>
                              ) : null}
                              <span
                                className={`vault-sync-pill ${
                                  item.syncState === 'cloud'
                                    ? 'vault-sync-pill--cloud'
                                    : 'vault-sync-pill--local'
                                }`}
                              >
                                {item.syncState === 'cloud' ? (
                                  <>
                                    <Cloud size={10} />
                                    Synced
                                  </>
                                ) : (
                                  <>
                                    <HardDrive size={10} />
                                    {hasLocalCopy ? 'Device' : 'Other Device'}
                                  </>
                                )}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })
          ) : (
            <div className="ios-card">
              <div className="empty-state">
                <div className="empty-state-icon">
                  <FolderOpen size={20} />
                </div>
                <p className="empty-state-title">
                  {vaultResources.length === 0
                    ? 'Your Chapter Vault is empty'
                    : 'No matching Vault items'}
                </p>
                <p className="empty-state-subtitle">
                  {vaultResources.length === 0
                    ? 'Store Markdown + LaTeX shortnotes, crisp photos of NCERT trends & volatile facts, formula PDFs, or Google Drive links per chapter for instant revision on the go.'
                    : 'Try clearing your search or switching subject/tag filters.'}
                </p>
                {vaultResources.length === 0 && (
                  <button
                    type="button"
                    className="btn btn--tinted btn--sm btn--pill"
                    style={{ marginTop: 8 }}
                    onClick={() => onOpenVaultUpload()}
                  >
                    <Plus size={13} />
                    Add First File or Link
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* ========================== SCHEDULE SUB-VIEW ========================== */}
      {subView === 'schedule' && (
        <>
          {scheduleBuckets.eligibleStatuses.length === 0 ? (
            <div className="ios-card">
              <div className="empty-state">
                <div className="empty-state-icon">
                  <CalendarClock size={20} />
                </div>
                <p className="empty-state-title">Your revision schedule is empty</p>
                <p className="empty-state-subtitle">
                  Studied chapters (≥{coverageThreshold}% coverage or 2+ study logs) automatically
                  appear here with spaced-repetition due dates.
                </p>
                <button
                  type="button"
                  className="btn btn--tinted btn--sm btn--pill"
                  style={{ marginTop: 8 }}
                  onClick={onGoToChapters}
                >
                  Browse Chapters
                </button>
              </div>
            </div>
          ) : (
            <>
              {overdueCount >= 2 && (
                <section className="rebalance-banner" aria-label="Overdue backlog rebalance">
                  <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                    <div className="stack-sm" style={{ gap: 2 }}>
                      <span className="rebalance-banner-title">
                        {overdueCount} overdue chapters queued
                      </span>
                      <span className="field-hint">
                        Spread your backlog across upcoming days while keeping the most urgent PCB
                        chapters first.
                      </span>
                    </div>
                    {!showRebalanceConfirm && (
                      <button
                        type="button"
                        className="btn btn--tinted btn--sm btn--pill"
                        onClick={openRebalanceConfirm}
                      >
                        <CalendarClock size={13} />
                        Rebalance Backlog
                      </button>
                    )}
                  </div>
                  {showRebalanceConfirm && renderRebalanceConfirmBar()}
                </section>
              )}

              {renderScheduleSection('Overdue', deduplicatedSchedule.overdue, 'overdue')}
              {renderScheduleSection('Due Today', deduplicatedSchedule.dueToday, 'due')}
              {renderScheduleSection(
                'Studied · Not Yet Revised (R0)',
                deduplicatedSchedule.unrevisedR0,
                'r0'
              )}
              {renderScheduleSection('Next 7 Days', deduplicatedSchedule.next7Days, 'default')}
              {renderScheduleSection('Later', deduplicatedSchedule.later, 'default')}
            </>
          )}
        </>
      )}

      {/* ========================== RETENTION SUB-VIEW ========================== */}
      {subView === 'retention' && (
        <>
          <div className="filter-strip" role="tablist" aria-label="Filter retention by subject">
            <button
              type="button"
              role="tab"
              aria-selected={retentionSubjectFilter === 'all'}
              className={`filter-pill ${
                retentionSubjectFilter === 'all' ? 'filter-pill--active' : ''
              }`}
              onClick={() => setRetentionSubjectFilter('all')}
            >
              All
            </button>
            {STUDY_SUBJECTS.map((subj) => (
              <button
                key={subj.id}
                type="button"
                role="tab"
                aria-selected={retentionSubjectFilter === subj.id}
                className={`filter-pill ${
                  retentionSubjectFilter === subj.id ? 'filter-pill--active' : ''
                }`}
                onClick={() => setRetentionSubjectFilter(subj.id)}
              >
                <span className={`cat-dot cat-swatch--${subj.colorToken}`} />
                {subj.name}
              </button>
            ))}
          </div>

          <div className="summary-stat-card" aria-label="Retention summary">
            <div className="summary-stat-grid">
              <div className="summary-stat-cell">
                <span className="summary-stat-val" style={{ color: 'var(--accent-green)' }}>
                  {retentionData.fresh}
                </span>
                <span className="summary-stat-lbl">Fresh</span>
              </div>
              <div className="summary-stat-cell">
                <span className="summary-stat-val" style={{ color: 'var(--accent-amber)' }}>
                  {retentionData.dueSoon}
                </span>
                <span className="summary-stat-lbl">Due</span>
              </div>
              <div className="summary-stat-cell">
                <span className="summary-stat-val" style={{ color: 'var(--accent-coral)' }}>
                  {retentionData.overdue}
                </span>
                <span className="summary-stat-lbl">Overdue</span>
              </div>
            </div>
          </div>

          {retentionData.list.length > 0 ? (
            <div className="ios-list">
              {retentionData.list.map((status) => {
                const subj = getSubjectMeta(status.chapter.subjectId);
                return (
                  <button
                    key={status.chapter.id}
                    type="button"
                    className="ios-row ios-row--flush ios-row-interactive retention-row"
                    onClick={() => onOpenChapterDetail(status.chapter.id)}
                  >
                    <span
                      className={`retention-health-dot retention-health-dot--${status.health}`}
                      aria-label={`Health: ${status.health.replace('_', ' ')}`}
                    />
                    <div className="revision-schedule-main" style={{ flex: 1 }}>
                      <div className="row-between" style={{ width: '100%' }}>
                        <span className="revision-item-title">{status.chapter.title}</span>
                        <span className="revision-cycle-badge">R{status.revisionCount}</span>
                      </div>
                      <div className="revision-meta-row">
                        <span className="log-meta-note">
                          {subj.shortName} Cl.{status.chapter.classLevel}
                        </span>
                        <span className="log-meta-note">· {formatLastRevisedText(status)}</span>
                        <span
                          className={`revision-due-label ${
                            status.daysOverdue > 0
                              ? 'revision-due-label--overdue'
                              : status.daysUntilDue === 0
                              ? 'revision-due-label--today'
                              : ''
                          }`}
                        >
                          · {formatDueText(status)}
                        </span>
                        {status.volatility.level === 'high' && (
                          <span className="revision-volatility-pill">
                            <Flame size={10} />
                            High Volatility
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="ios-card">
              <div className="empty-state">
                <div className="empty-state-icon">
                  <BookOpen size={20} />
                </div>
                <p className="empty-state-title">No studied chapters here yet</p>
                <p className="empty-state-subtitle">
                  Track chapter progress or log study sessions to monitor memory retention across
                  Physics, Chemistry, and Biology.
                </p>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
