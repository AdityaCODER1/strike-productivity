import React, { useEffect, useState } from 'react';
import { Check, Trash2, X } from 'lucide-react';
import { useStrike } from '../state/StrikeContext';
import {
  CALENDAR_WEEK_DAYS,
  CategoryColorToken,
  HABIT_COLOR_TOKENS,
  HabitItem,
  HabitScheduleType,
  WeekdayIndex,
} from '../types/models';

interface HabitComposerSheetProps {
  open: boolean;
  editingHabit?: HabitItem | null;
  onClose: () => void;
}

const PRESET_WEEKDAYS: WeekdayIndex[] = [1, 2, 3, 4, 5];
const PRESET_WEEKENDS: WeekdayIndex[] = [6, 0];
const PRESET_ALT_DAYS: WeekdayIndex[] = [1, 3, 5];

export const HabitComposerSheet: React.FC<HabitComposerSheetProps> = ({
  open,
  editingHabit,
  onClose,
}) => {
  const { addHabit, updateHabit, deleteHabit } = useStrike();

  const [title, setTitle] = useState('');
  const [colorToken, setColorToken] = useState<CategoryColorToken>('green');
  const [scheduleType, setScheduleType] = useState<HabitScheduleType>('daily');
  const [weekdays, setWeekdays] = useState<WeekdayIndex[]>([]);

  useEffect(() => {
    if (!open) return;
    if (editingHabit) {
      setTitle(editingHabit.title);
      setColorToken(editingHabit.colorToken);
      setScheduleType(editingHabit.scheduleType);
      setWeekdays(editingHabit.scheduleType === 'weekdays' ? [...editingHabit.weekdays] : []);
    } else {
      setTitle('');
      setColorToken('green');
      setScheduleType('daily');
      setWeekdays([]);
    }
  }, [open, editingHabit]);

  if (!open) return null;

  const isInvalidWeekdays = scheduleType === 'weekdays' && weekdays.length === 0;
  const canSave = Boolean(title.trim()) && !isInvalidWeekdays;

  const toggleWeekday = (day: WeekdayIndex) => {
    setWeekdays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const applyPreset = (preset: WeekdayIndex[]) => {
    setScheduleType('weekdays');
    setWeekdays([...preset]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;

    const resolvedWeekdays: WeekdayIndex[] =
      scheduleType === 'daily' ? [1, 2, 3, 4, 5, 6, 0] : weekdays;

    if (editingHabit) {
      updateHabit(editingHabit.id, {
        title: title.trim(),
        colorToken,
        scheduleType,
        weekdays: resolvedWeekdays,
      });
    } else {
      addHabit({
        title: title.trim(),
        colorToken,
        scheduleType,
        weekdays: resolvedWeekdays,
      });
    }
    onClose();
  };

  const handleDelete = () => {
    if (!editingHabit) return;
    deleteHabit(editingHabit.id);
    onClose();
  };

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="habit-composer-title"
      onClick={onClose}
    >
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-header">
          <h2 id="habit-composer-title" className="sheet-title">
            {editingHabit ? 'Edit Habit' : 'New Habit'}
          </h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form className="stack-md" onSubmit={handleSubmit}>
          <label className="field-label">
            Habit Name
            <input
              id="habit-name-input"
              type="text"
              className="ios-input"
              aria-label="Habit Name"
              placeholder="Solve 30 Physics MCQs"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
              autoComplete="off"
            />
          </label>

          <div className="field-label">
            <span>Accent Color</span>
            <div className="swatch-row" role="radiogroup" aria-label="Habit accent color">
              {HABIT_COLOR_TOKENS.map((token) => (
                <button
                  key={token}
                  type="button"
                  role="radio"
                  aria-label={`Color ${token}`}
                  aria-checked={colorToken === token}
                  className={`swatch-btn cat-swatch--${token} ${
                    colorToken === token ? 'swatch-btn--active' : ''
                  }`}
                  onClick={() => setColorToken(token)}
                />
              ))}
            </div>
          </div>

          <div className="field-label">
            <span>Schedule</span>
            <div className="ios-segmented" role="tablist" aria-label="Habit schedule">
              <button
                type="button"
                role="tab"
                aria-selected={scheduleType === 'daily'}
                className={`ios-segmented-btn ${
                  scheduleType === 'daily' ? 'ios-segmented-btn--active' : ''
                }`}
                onClick={() => setScheduleType('daily')}
              >
                Every day
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={scheduleType === 'weekdays'}
                className={`ios-segmented-btn ${
                  scheduleType === 'weekdays' ? 'ios-segmented-btn--active' : ''
                }`}
                onClick={() => setScheduleType('weekdays')}
              >
                Specific days
              </button>
            </div>
          </div>

          {scheduleType === 'weekdays' && (
            <div className="stack-sm">
              <div className="habit-day-pills-row" role="group" aria-label="Select weekdays">
                {CALENDAR_WEEK_DAYS.map(({ day, short }) => {
                  const selected = weekdays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={selected}
                      className={`habit-day-pill ${
                        selected ? `habit-day-pill--active habit-accent--${colorToken}` : ''
                      }`}
                      onClick={() => toggleWeekday(day)}
                    >
                      {short}
                    </button>
                  );
                })}
              </div>

              <div className="habit-preset-row">
                <button
                  type="button"
                  className="group-action-chip"
                  onClick={() => applyPreset(PRESET_WEEKDAYS)}
                >
                  Weekdays
                </button>
                <button
                  type="button"
                  className="group-action-chip"
                  onClick={() => applyPreset(PRESET_WEEKENDS)}
                >
                  Weekends
                </button>
                <button
                  type="button"
                  className="group-action-chip"
                  onClick={() => applyPreset(PRESET_ALT_DAYS)}
                >
                  Alt Days
                </button>
              </div>
            </div>
          )}

          <div className="row-gap">
            {editingHabit && (
              <button
                type="button"
                className="btn btn--danger-soft"
                onClick={handleDelete}
              >
                <Trash2 size={16} />
                Delete
              </button>
            )}
            <button
              id="habit-save-btn"
              type="submit"
              className="btn btn--primary btn--full"
              disabled={!canSave}
            >
              <Check size={17} />
              {editingHabit ? 'Save Changes' : 'Save Habit'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
