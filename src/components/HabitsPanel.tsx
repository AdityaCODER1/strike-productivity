import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Flame,
  PenLine,
  Plus,
  Sparkles,
} from 'lucide-react';
import { useStrike } from '../state/StrikeContext';
import {
  buildCalendarWeekHeatMap,
  computeHabitStreak,
  formatHabitScheduleLabel,
  getCalendarWeekDateKeys,
  isHabitScheduledOnDate,
} from '../state/habitLogic';
import { CALENDAR_WEEK_DAYS, HabitItem } from '../types/models';
import { addDaysToDateKey, formatDateHeading } from '../utils/date';
import { HabitComposerSheet } from './HabitComposerSheet';

export const HabitsPanel: React.FC = () => {
  const { todayKey, habits, toggleHabitCompletion } = useStrike();

  const [anchorDateKey, setAnchorDateKey] = useState<string>(todayKey);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);
  const [filterHabitId, setFilterHabitId] = useState<string>('');
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingHabit, setEditingHabit] = useState<HabitItem | null>(null);

  const activeHabits = useMemo(() => habits.filter((h) => !h.archived), [habits]);

  // Keep filter valid if a habit was deleted
  const effectiveFilterId = useMemo(
    () => (filterHabitId && activeHabits.some((h) => h.id === filterHabitId) ? filterHabitId : ''),
    [activeHabits, filterHabitId]
  );

  const todayWeekMonday = useMemo(() => getCalendarWeekDateKeys(todayKey)[0], [todayKey]);
  const anchorWeekKeys = useMemo(() => getCalendarWeekDateKeys(anchorDateKey), [anchorDateKey]);
  const isCurrentWeek = anchorWeekKeys[0] >= todayWeekMonday;

  const heatMap = useMemo(
    () =>
      buildCalendarWeekHeatMap({
        habits,
        anchorDateKey,
        todayKey,
        weeksCount: 10,
        habitId: effectiveFilterId || undefined,
      }),
    [habits, anchorDateKey, todayKey, effectiveFilterId]
  );

  const handlePrevWeek = () => {
    const prevAnchor = addDaysToDateKey(anchorWeekKeys[0], -7);
    const prevWeekKeys = getCalendarWeekDateKeys(prevAnchor);
    setAnchorDateKey(prevAnchor);
    const preferred = prevWeekKeys[6] <= todayKey ? prevWeekKeys[6] : todayKey;
    setSelectedDateKey(preferred);
  };

  const handleThisWeek = () => {
    setAnchorDateKey(todayKey);
    setSelectedDateKey(todayKey);
  };

  const handleNextWeek = () => {
    if (isCurrentWeek) return;
    const nextMonday = addDaysToDateKey(anchorWeekKeys[0], 7);
    if (nextMonday >= todayWeekMonday) {
      setAnchorDateKey(todayKey);
      setSelectedDateKey(todayKey);
      return;
    }
    const nextWeekKeys = getCalendarWeekDateKeys(nextMonday);
    setAnchorDateKey(nextMonday);
    setSelectedDateKey(nextWeekKeys[6] <= todayKey ? nextWeekKeys[6] : todayKey);
  };

  const handleSelectDay = (dateKey: string) => {
    if (dateKey > todayKey) return;
    setSelectedDateKey(dateKey);
    setAnchorDateKey(dateKey);
  };

  const openCreateSheet = () => {
    setEditingHabit(null);
    setComposerOpen(true);
  };

  const openEditSheet = (habit: HabitItem) => {
    setEditingHabit(habit);
    setComposerOpen(true);
  };

  const selectedDayHeading =
    selectedDateKey === todayKey ? 'Today' : formatDateHeading(selectedDateKey);

  return (
    <div className="stack-md">
      {/* Calendar-Week Heat Map Card */}
      <section className="ios-card" aria-label="Calendar-Week Heat Map">
        <div className="habit-card-header">
          <div className="stack-sm" style={{ gap: 2 }}>
            <span className="ios-group-title">Calendar-Week Heat Map</span>
            <span className="habit-week-range" data-testid="habit-week-range">
              {heatMap.weekRangeLabel}
            </span>
          </div>

          <div className="habit-week-nav">
            <button
              type="button"
              className="group-action-chip"
              aria-label="Previous week"
              onClick={handlePrevWeek}
            >
              <ChevronLeft size={13} />
              Prev
            </button>
            {!isCurrentWeek && (
              <button
                type="button"
                className="group-action-chip group-action-chip--primary"
                onClick={handleThisWeek}
              >
                This Week
              </button>
            )}
            <button
              type="button"
              className="group-action-chip"
              aria-label="Next week"
              disabled={isCurrentWeek}
              onClick={handleNextWeek}
            >
              Next
              <ChevronRight size={13} />
            </button>
          </div>
        </div>

        {activeHabits.length > 0 && (
          <div className="row-between">
            <label htmlFor="habit-heatmap-filter" className="log-meta-note">
              Filter heat map
            </label>
            <select
              id="habit-heatmap-filter"
              aria-label="Filter heat map by habit"
              className="ios-select habit-filter-select"
              value={effectiveFilterId}
              onChange={(e) => setFilterHabitId(e.target.value)}
            >
              <option value="">All Habits</option>
              {activeHabits.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* 7-Day Calendar Week Heat Strip (Mon–Sun) */}
        <div className="habit-week-grid" role="group" aria-label="Selected calendar week">
          {heatMap.selectedWeek.map((cell) => {
            const isSelected = cell.dateKey === selectedDateKey;
            const levelClass =
              cell.level === 'future'
                ? 'habit-week-cell--future'
                : cell.level === 'rest'
                ? 'habit-week-cell--rest'
                : `habit-week-cell--lvl-${cell.level}`;

            const statusText = cell.isFuture
              ? '—'
              : cell.scheduledCount === 0 && cell.completedCount > 0
              ? `${cell.completedCount} done`
              : cell.scheduledCount === 0
              ? 'Rest'
              : `${cell.completedCount}/${cell.scheduledCount}`;

            return (
              <button
                key={cell.dateKey}
                type="button"
                data-date-key={cell.dateKey}
                data-level={cell.level}
                aria-pressed={isSelected}
                aria-label={`${cell.shortDay} ${cell.dayNumber}, ${statusText}`}
                disabled={cell.isFuture}
                className={`habit-week-cell ${levelClass} ${
                  isSelected ? 'habit-week-cell--selected' : ''
                } ${cell.isToday ? 'habit-week-cell--today' : ''}`}
                onClick={() => handleSelectDay(cell.dateKey)}
              >
                <span className="habit-week-cell-day">{cell.shortDay}</span>
                <span className="habit-week-cell-num">{cell.dayNumber}</span>
                <span className="habit-week-cell-ratio">{statusText}</span>
              </button>
            );
          })}
        </div>

        {/* 10-Week Calendar Heat-Map Trend Grid */}
        <div className="habit-trend-section">
          <div className="row-between">
            <span className="log-meta-note">10-Week Trend</span>
            <div className="habit-legend" aria-hidden="true">
              <span>Less</span>
              <span className="habit-legend-dot habit-week-cell--lvl-0" />
              <span className="habit-legend-dot habit-week-cell--lvl-1" />
              <span className="habit-legend-dot habit-week-cell--lvl-2" />
              <span className="habit-legend-dot habit-week-cell--lvl-3" />
              <span className="habit-legend-dot habit-week-cell--lvl-4" />
              <span>More</span>
            </div>
          </div>

          <div className="habit-multiweek-wrap">
            <div className="habit-multiweek-labels" aria-hidden="true">
              {CALENDAR_WEEK_DAYS.map((d) => (
                <span key={d.day} className="habit-multiweek-day-label">
                  {d.letter}
                </span>
              ))}
            </div>
            <div className="habit-multiweek-grid" role="group" aria-label="10-week habit heat map">
              {heatMap.weeks.map((week, wIdx) => (
                <div key={week[0]?.dateKey ?? wIdx} className="habit-multiweek-col">
                  {week.map((cell) => {
                    const isSelected = cell.dateKey === selectedDateKey;
                    const levelClass =
                      cell.level === 'future'
                        ? 'habit-week-cell--future'
                        : cell.level === 'rest'
                        ? 'habit-week-cell--rest'
                        : `habit-week-cell--lvl-${cell.level}`;

                    return (
                      <button
                        key={cell.dateKey}
                        type="button"
                        disabled={cell.isFuture}
                        data-trend-date={cell.dateKey}
                        data-level={cell.level}
                        title={`${cell.dateKey}: ${
                          cell.isFuture
                            ? 'Upcoming'
                            : cell.scheduledCount === 0 && cell.completedCount > 0
                            ? `${cell.completedCount} done`
                            : cell.scheduledCount === 0
                            ? 'Rest day'
                            : `${cell.completedCount}/${cell.scheduledCount} done`
                        }`}
                        aria-label={`Jump to ${cell.dateKey}`}
                        className={`habit-trend-cell ${levelClass} ${
                          isSelected ? 'habit-trend-cell--selected' : ''
                        }`}
                        onClick={() => handleSelectDay(cell.dateKey)}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Custom Habits List for Selected Date */}
      <section className="ios-group" aria-labelledby="habits-list-heading">
        <div className="ios-group-header">
          <h2 id="habits-list-heading" className="ios-group-title">
            Habits · {selectedDayHeading}
          </h2>
          <button
            id="new-habit-btn"
            type="button"
            className="group-action-chip group-action-chip--primary"
            onClick={openCreateSheet}
          >
            <Plus size={13} />
            New Habit
          </button>
        </div>

        <div className="ios-list">
          {activeHabits.length > 0 ? (
            activeHabits.map((habit) => {
              const completedSet = new Set(habit.completedDateKeys);
              const isDoneOnSelected = completedSet.has(selectedDateKey);
              const isScheduledOnSelected = isHabitScheduledOnDate(habit, selectedDateKey);
              const streak = computeHabitStreak(habit, todayKey);
              const scheduleLabel = formatHabitScheduleLabel(habit);

              return (
                <div key={habit.id} className="ios-row habit-row">
                  <div className="habit-row-top">
                    <button
                      type="button"
                      className={`ios-checkbox habit-checkbox ${
                        isDoneOnSelected
                          ? `ios-checkbox--checked habit-checkbox--${habit.colorToken}`
                          : !isScheduledOnSelected
                          ? 'habit-checkbox--rest'
                          : ''
                      }`}
                      aria-label={`Toggle ${habit.title} for ${selectedDateKey}`}
                      aria-pressed={isDoneOnSelected}
                      onClick={() => toggleHabitCompletion(habit.id, selectedDateKey)}
                    >
                      {isDoneOnSelected && <Check size={14} strokeWidth={3} />}
                    </button>

                    <div className="habit-row-body">
                      <div className="habit-row-title-line">
                        <span
                          className={`habit-row-title ${
                            isDoneOnSelected ? 'habit-row-title--done' : ''
                          }`}
                        >
                          {habit.title}
                        </span>
                        {!isScheduledOnSelected && (
                          <span className="habit-rest-pill">
                            {isDoneOnSelected ? 'Bonus' : 'Rest'}
                          </span>
                        )}
                      </div>

                      <div className="habit-row-meta">
                        <span className={`cat-pill cat-token--${habit.colorToken}`}>
                          <span className="cat-dot" />
                          {scheduleLabel}
                        </span>
                        <span className="habit-streak-badge" title={`Best streak: ${streak.bestStreak}d`}>
                          <Flame size={12} />
                          {streak.currentStreak}d
                        </span>
                        <span className="log-meta-note">{streak.last30Rate}%</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Edit ${habit.title}`}
                      onClick={() => openEditSheet(habit)}
                    >
                      <PenLine size={15} />
                    </button>
                  </div>

                  {/* Inline 7-Day Calendar Week Mini Heat Strip */}
                  <div className="habit-mini-week" aria-label={`${habit.title} week progress`}>
                    {anchorWeekKeys.map((dayKey, idx) => {
                      const dayMeta = CALENDAR_WEEK_DAYS[idx];
                      const isFuture = dayKey > todayKey;
                      const done = !isFuture && completedSet.has(dayKey);
                      const scheduled = isHabitScheduledOnDate(habit, dayKey);
                      const isSelectedDay = dayKey === selectedDateKey;

                      return (
                        <button
                          key={dayKey}
                          type="button"
                          disabled={isFuture}
                          aria-label={`${habit.title} ${dayMeta.short} ${dayKey}`}
                          aria-pressed={done}
                          className={`habit-mini-cell ${
                            done
                              ? `habit-mini-cell--done habit-accent--${habit.colorToken}`
                              : isFuture
                              ? 'habit-mini-cell--future'
                              : scheduled
                              ? 'habit-mini-cell--pending'
                              : 'habit-mini-cell--rest'
                          } ${isSelectedDay ? 'habit-mini-cell--selected' : ''}`}
                          onClick={() => toggleHabitCompletion(habit.id, dayKey)}
                        >
                          {dayMeta.letter}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="empty-state">
              <div className="empty-state-icon">
                <Sparkles size={20} />
              </div>
              <p className="empty-state-title">Build daily &amp; weekly momentum</p>
              <p className="empty-state-subtitle">
                Create custom habits for every day or specific weekdays and track your consistency
                on the calendar-week heat map.
              </p>
              <button
                type="button"
                className="btn btn--primary btn--sm"
                style={{ marginTop: 8 }}
                onClick={openCreateSheet}
              >
                <Plus size={15} />
                Create First Habit
              </button>
            </div>
          )}
        </div>
      </section>

      <HabitComposerSheet
        open={composerOpen}
        editingHabit={editingHabit}
        onClose={() => {
          setComposerOpen(false);
          setEditingHabit(null);
        }}
      />
    </div>
  );
};
