import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Plus,
  Sun,
  Sunrise,
  Tag,
  Trash2,
} from 'lucide-react';
import { StudySubjectId, isStudyTaggedCategory } from '../data/ncertCatalog';
import { useStrike } from '../state/StrikeContext';
import { TaskBucket, TaskItem, formatTaskBucketLabel } from '../types/models';
import { formatShortWeekdayDate } from '../utils/date';
import { CategoryBadge } from '../components/CategoryBadge';
import { ChapterPickerControl, ChapterTagChip } from '../components/ChapterPickerControl';

const ROW_MOVE_TARGETS: Record<
  TaskBucket,
  Array<{ target: TaskBucket; shortLabel: string; direction: 'up' | 'down' }>
> = {
  today: [
    { target: 'tomorrow', shortLabel: 'Tmrw', direction: 'down' },
    { target: 'later', shortLabel: 'Later', direction: 'down' },
  ],
  tomorrow: [
    { target: 'today', shortLabel: 'Today', direction: 'up' },
    { target: 'later', shortLabel: 'Later', direction: 'down' },
  ],
  later: [
    { target: 'today', shortLabel: 'Today', direction: 'up' },
    { target: 'tomorrow', shortLabel: 'Tmrw', direction: 'up' },
  ],
};

export const PlanView: React.FC = () => {
  const {
    todayKey,
    tomorrowKey,
    tasks,
    preferences,
    studySettings,
    syncStatus,
    addTask,
    updateTask,
    toggleTaskCompletion,
    moveTaskBucket,
    promoteAllTomorrowToToday,
    deferAllTodayToTomorrow,
    deleteTask,
  } = useStrike();

  const [draftTitle, setDraftTitle] = useState('');
  const [draftBucket, setDraftBucket] = useState<TaskBucket>('today');
  const [selectedCategory, setSelectedCategory] = useState<string | undefined>(undefined);
  const [draftSubjectId, setDraftSubjectId] = useState<StudySubjectId | undefined>(undefined);
  const [draftChapterId, setDraftChapterId] = useState<string | undefined>(undefined);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [editingCategoryTaskId, setEditingCategoryTaskId] = useState<string | null>(null);
  const [showCompletedToday, setShowCompletedToday] = useState(true);

  const tomorrowDateLabel = useMemo(() => formatShortWeekdayDate(tomorrowKey), [tomorrowKey]);
  const isComposerStudyCategory = isStudyTaggedCategory(selectedCategory);

  const { todayOpen, tomorrowOpen, laterOpen, completedToday } = useMemo(() => {
    const tOpen: TaskItem[] = [];
    const tmrwOpen: TaskItem[] = [];
    const lOpen: TaskItem[] = [];
    const doneToday: TaskItem[] = [];

    for (const task of tasks) {
      if (task.completed) {
        if (task.completedDateKey === todayKey) {
          doneToday.push(task);
        }
      } else if (task.bucket === 'today') {
        tOpen.push(task);
      } else if (task.bucket === 'tomorrow') {
        tmrwOpen.push(task);
      } else {
        lOpen.push(task);
      }
    }

    doneToday.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    return {
      todayOpen: tOpen,
      tomorrowOpen: tmrwOpen,
      laterOpen: lOpen,
      completedToday: doneToday,
    };
  }, [tasks, todayKey]);

  const handleSelectComposerCategory = (nextCategory: string | undefined) => {
    const resolved = selectedCategory === nextCategory ? undefined : nextCategory;
    setSelectedCategory(resolved);
    if (!isStudyTaggedCategory(resolved)) {
      setDraftSubjectId(undefined);
      setDraftChapterId(undefined);
    }
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim()) return;
    const isStudy = isStudyTaggedCategory(selectedCategory);
    addTask(
      draftTitle,
      draftBucket,
      selectedCategory,
      isStudy ? { subjectId: draftSubjectId, chapterId: draftChapterId } : undefined
    );
    setDraftTitle('');
    setSelectedCategory(undefined);
    setDraftSubjectId(undefined);
    setDraftChapterId(undefined);
  };

  const beginEdit = (task: TaskItem) => {
    setEditingTaskId(task.id);
    setEditingTitle(task.title);
  };

  const commitEdit = (taskId: string) => {
    if (editingTitle.trim()) {
      updateTask(taskId, { title: editingTitle.trim() });
    }
    setEditingTaskId(null);
    setEditingTitle('');
  };

  const handleUpdateTaskCategory = (task: TaskItem, nextCategory: string | undefined) => {
    const keepStudy = isStudyTaggedCategory(nextCategory);
    updateTask(task.id, {
      category: nextCategory,
      subjectId: keepStudy ? task.subjectId : undefined,
      chapterId: keepStudy ? task.chapterId : undefined,
    });
    if (!keepStudy) {
      setEditingCategoryTaskId(null);
    }
  };

  const composerPlaceholder = selectedCategory
    ? draftBucket === 'tomorrow'
      ? `Capture a ${selectedCategory} task for tomorrow…`
      : draftBucket === 'later'
      ? `Capture a ${selectedCategory} task for later…`
      : `Capture a ${selectedCategory} task for today…`
    : draftBucket === 'today'
    ? 'Capture a task for today…'
    : draftBucket === 'tomorrow'
    ? 'Capture a task for tomorrow…'
    : 'Capture something for later…';

  const renderTaskRow = (task: TaskItem) => {
    const isEditing = editingTaskId === task.id;
    const isEditingCategory = !task.completed && editingCategoryTaskId === task.id;
    const moveTargets = ROW_MOVE_TARGETS[task.bucket];
    const isTaskStudyCat = isStudyTaggedCategory(task.category);

    return (
      <div key={task.id} className="ios-row plan-task-row">
        <div className="plan-task-row-main">
          <button
            type="button"
            className={`ios-checkbox ${task.completed ? 'ios-checkbox--checked' : ''}`}
            aria-label={task.completed ? `Mark "${task.title}" incomplete` : `Complete "${task.title}"`}
            aria-pressed={task.completed}
            onClick={() => toggleTaskCompletion(task.id)}
          >
            {task.completed && <Check size={14} strokeWidth={3} />}
          </button>

          <div className="task-body">
            {isEditing ? (
              <input
                type="text"
                className="ios-input"
                style={{ padding: '7px 10px', fontSize: 15 }}
                value={editingTitle}
                autoFocus
                onChange={(e) => setEditingTitle(e.target.value)}
                onBlur={() => commitEdit(task.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitEdit(task.id);
                  if (e.key === 'Escape') setEditingTaskId(null);
                }}
              />
            ) : (
              <button
                type="button"
                className={`task-title ${task.completed ? 'task-title--done' : ''}`}
                onClick={() => !task.completed && beginEdit(task)}
              >
                {task.title}
              </button>
            )}

            {(!task.completed || task.category || task.chapterId || task.subjectId) && (
              <div className="task-meta" style={{ flexWrap: 'wrap', gap: 6 }}>
                {!task.completed ? (
                  <button
                    type="button"
                    className={`task-category-trigger ${
                      task.category ? 'task-category-trigger--assigned' : ''
                    } ${isEditingCategory ? 'task-category-trigger--open' : ''}`}
                    aria-label={
                      task.category
                        ? `Change category for "${task.title}"`
                        : `Set category for "${task.title}"`
                    }
                    aria-expanded={isEditingCategory}
                    onClick={() =>
                      setEditingCategoryTaskId((curr) => (curr === task.id ? null : task.id))
                    }
                  >
                    {task.category ? (
                      <CategoryBadge name={task.category} categories={preferences.categories} />
                    ) : (
                      <span className="task-tag-placeholder">
                        <Tag size={10} />
                        Tag
                      </span>
                    )}
                  </button>
                ) : (
                  task.category && (
                    <CategoryBadge name={task.category} categories={preferences.categories} />
                  )
                )}
                {(task.chapterId || task.subjectId) && (
                  <ChapterTagChip chapterId={task.chapterId} subjectId={task.subjectId} />
                )}
              </div>
            )}
          </div>

          <div className="task-actions">
            {!task.completed &&
              moveTargets.map(({ target, shortLabel, direction }) => {
                const targetLabel = formatTaskBucketLabel(target);
                return (
                  <button
                    key={target}
                    type="button"
                    className="bucket-chip bucket-chip--compact"
                    title={`Move to ${targetLabel}`}
                    aria-label={`Move "${task.title}" to ${targetLabel}`}
                    onClick={() => moveTaskBucket(task.id, target)}
                  >
                    {direction === 'up' ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
                    {shortLabel}
                  </button>
                );
              })}

            <button
              type="button"
              className="icon-btn icon-btn--danger"
              aria-label={`Delete "${task.title}"`}
              onClick={() => deleteTask(task.id)}
            >
              <Trash2 size={15} />
            </button>
          </div>
        </div>

        {isEditingCategory && (
          <div
            className="task-category-editor"
            role="region"
            aria-label={`Edit category for "${task.title}"`}
          >
            <div className="row-between" style={{ gap: 8 }}>
              <span className="log-meta-note">Category</span>
              <button
                type="button"
                className="log-meta-note"
                style={{ color: 'var(--accent-blue)', fontWeight: 600 }}
                onClick={() => setEditingCategoryTaskId(null)}
              >
                Done
              </button>
            </div>
            <div className="filter-strip task-category-strip" role="radiogroup" aria-label={`Category options for "${task.title}"`}>
              <button
                type="button"
                role="radio"
                aria-checked={!task.category}
                className={`filter-pill filter-pill--compact ${
                  !task.category ? 'filter-pill--active' : ''
                }`}
                onClick={() => handleUpdateTaskCategory(task, undefined)}
              >
                None
              </button>
              {preferences.categories.map((cat) => {
                const active = task.category === cat.name;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`filter-pill filter-pill--compact ${
                      active ? 'filter-pill--active' : ''
                    }`}
                    onClick={() => handleUpdateTaskCategory(task, cat.name)}
                  >
                    <span
                      className={`cat-dot cat-swatch--${cat.colorToken}`}
                      style={active ? { background: '#ffffff' } : undefined}
                    />
                    {cat.name}
                  </button>
                );
              })}
            </div>
            {isTaskStudyCat && (
              <ChapterPickerControl
                subjectId={task.subjectId}
                chapterId={task.chapterId}
                includeArchived={studySettings.showArchivedNcert}
                compact
                onChange={({ subjectId: nextSub, chapterId: nextChap }) => {
                  updateTask(task.id, { subjectId: nextSub, chapterId: nextChap });
                }}
              />
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <header className="page-header">
        <div className="page-header-left">
          <span className="page-kicker">Strike · Tasks Ahead</span>
          <h1 className="page-title">Plan</h1>
        </div>
        <div className="header-pill" aria-label={`Sync status: ${syncStatus}`}>
          <span
            className={`status-dot ${
              syncStatus === 'synced'
                ? 'status-dot--synced'
                : syncStatus === 'syncing'
                ? 'status-dot--syncing'
                : syncStatus === 'offline'
                ? 'status-dot--offline'
                : syncStatus === 'error'
                ? 'status-dot--error'
                : ''
            }`}
          />
          <span>
            {todayOpen.length} Today
            {tomorrowOpen.length > 0 ? ` · ${tomorrowOpen.length} Tmrw` : ''}
          </span>
        </div>
      </header>

      {/* Frictionless Quick Capture */}
      <form className="ios-card task-composer" onSubmit={handleAdd}>
        <div className="task-composer-bar">
          <input
            id="plan-task-input"
            type="text"
            className="ios-input"
            placeholder={composerPlaceholder}
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            autoComplete="off"
          />
          <button
            id="plan-task-add-btn"
            type="submit"
            className="task-add-btn"
            aria-label="Add task"
            disabled={!draftTitle.trim()}
          >
            <Plus size={22} strokeWidth={2.4} />
          </button>
        </div>

        <div className="task-composer-footer">
          <div className="ios-segmented ios-segmented--compact" role="tablist" aria-label="Target bucket">
            <button
              type="button"
              role="tab"
              aria-selected={draftBucket === 'today'}
              className={`ios-segmented-btn ${
                draftBucket === 'today' ? 'ios-segmented-btn--active' : ''
              }`}
              onClick={() => setDraftBucket('today')}
            >
              Today
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={draftBucket === 'tomorrow'}
              className={`ios-segmented-btn ${
                draftBucket === 'tomorrow' ? 'ios-segmented-btn--active' : ''
              }`}
              onClick={() => setDraftBucket('tomorrow')}
            >
              Tomorrow
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={draftBucket === 'later'}
              className={`ios-segmented-btn ${
                draftBucket === 'later' ? 'ios-segmented-btn--active' : ''
              }`}
              onClick={() => setDraftBucket('later')}
            >
              Later
            </button>
          </div>
        </div>

        {/* Zero-friction Horizontal Category Pill Strip */}
        <div
          className="filter-strip task-category-strip"
          role="radiogroup"
          aria-label="Task category"
        >
          <button
            type="button"
            role="radio"
            aria-checked={!selectedCategory}
            className={`filter-pill filter-pill--compact ${
              !selectedCategory ? 'filter-pill--active' : ''
            }`}
            onClick={() => handleSelectComposerCategory(undefined)}
          >
            None
          </button>
          {preferences.categories.map((cat) => {
            const active = selectedCategory === cat.name;
            return (
              <button
                key={cat.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`filter-pill filter-pill--compact ${
                  active ? 'filter-pill--active' : ''
                }`}
                onClick={() => handleSelectComposerCategory(cat.name)}
              >
                <span
                  className={`cat-dot cat-swatch--${cat.colorToken}`}
                  style={active ? { background: '#ffffff' } : undefined}
                />
                {cat.name}
              </button>
            );
          })}
        </div>

        {isComposerStudyCategory && (
          <ChapterPickerControl
            subjectId={draftSubjectId}
            chapterId={draftChapterId}
            includeArchived={studySettings.showArchivedNcert}
            compact
            onChange={({ subjectId: nextSub, chapterId: nextChap }) => {
              setDraftSubjectId(nextSub);
              setDraftChapterId(nextChap);
            }}
          />
        )}
      </form>

      {/* Today Bucket */}
      <section className="ios-group" aria-labelledby="today-bucket-heading">
        <div className="ios-group-header">
          <h2 id="today-bucket-heading" className="ios-group-title row-gap">
            <Sun size={13} />
            Today
          </h2>
          <div className="group-header-actions">
            {todayOpen.length > 0 && (
              <button
                type="button"
                className="group-action-chip"
                onClick={deferAllTodayToTomorrow}
              >
                <ArrowDownRight size={12} />
                Defer all to Tomorrow
              </button>
            )}
            <span className="ios-group-count">{todayOpen.length}</span>
          </div>
        </div>

        <div className="ios-list">
          {todayOpen.length > 0 ? (
            todayOpen.map(renderTaskRow)
          ) : (
            <div className="empty-state">
              <div className="empty-state-icon">
                <Sun size={20} />
              </div>
              <p className="empty-state-title">Clear runway for today</p>
              <p className="empty-state-subtitle">
                Add a focus item above or promote something from Tomorrow or Later.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Tomorrow Bucket */}
      <section className="ios-group" aria-labelledby="tomorrow-bucket-heading">
        <div className="ios-group-header">
          <h2 id="tomorrow-bucket-heading" className="ios-group-title row-gap">
            <Sunrise size={13} />
            <span>Tomorrow</span>
            <span className="ios-group-date">· {tomorrowDateLabel}</span>
          </h2>
          <div className="group-header-actions">
            {tomorrowOpen.length > 0 && (
              <button
                type="button"
                className="group-action-chip group-action-chip--primary"
                onClick={promoteAllTomorrowToToday}
              >
                <ArrowUpRight size={12} />
                Move all to Today
              </button>
            )}
            <span className="ios-group-count">{tomorrowOpen.length}</span>
          </div>
        </div>

        <div className="ios-list">
          {tomorrowOpen.length > 0 ? (
            tomorrowOpen.map(renderTaskRow)
          ) : (
            <div className="empty-state" style={{ padding: '20px 16px' }}>
              <p className="empty-state-subtitle">
                Prepare tomorrow’s to-do list tonight — items auto-move into Today at midnight.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Later Bucket */}
      <section className="ios-group" aria-labelledby="later-bucket-heading">
        <div className="ios-group-header">
          <h2 id="later-bucket-heading" className="ios-group-title row-gap">
            <Clock size={13} />
            Later
          </h2>
          <span className="ios-group-count">{laterOpen.length}</span>
        </div>

        <div className="ios-list">
          {laterOpen.length > 0 ? (
            laterOpen.map(renderTaskRow)
          ) : (
            <div className="empty-state" style={{ padding: '20px 16px' }}>
              <p className="empty-state-subtitle">
                Backlog is empty. Unfinished brain-dump items can land here in 1 tap.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Collapsible Completed Today */}
      {completedToday.length > 0 && (
        <section className="ios-group" aria-label="Completed today">
          <button
            type="button"
            className="disclosure-trigger"
            aria-expanded={showCompletedToday}
            onClick={() => setShowCompletedToday((prev) => !prev)}
          >
            <span className="disclosure-left">
              {showCompletedToday ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              Completed Today
            </span>
            <span className="ios-group-count">{completedToday.length}</span>
          </button>

          {showCompletedToday && (
            <div className="ios-list">{completedToday.map(renderTaskRow)}</div>
          )}
        </section>
      )}
    </>
  );
};
