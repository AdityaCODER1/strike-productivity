import {
  CALENDAR_WEEK_DAYS,
  CategoryColorToken,
  HabitItem,
  HabitScheduleType,
  WeekdayIndex,
  isValidHabitColorToken,
} from '../types/models';
import { addDaysToDateKey, createId, parseDateKey } from '../utils/date';

export type HeatMapLevel = 'future' | 'rest' | 0 | 1 | 2 | 3 | 4;

export interface HeatMapDayCell {
  dateKey: string;
  weekday: WeekdayIndex;
  dayNumber: number;
  shortDay: string;
  isToday: boolean;
  isFuture: boolean;
  scheduledCount: number;
  completedCount: number;
  ratio: number;
  level: HeatMapLevel;
}

export interface CalendarWeekHeatMap {
  selectedWeek: HeatMapDayCell[];
  weekRangeLabel: string;
  weeks: HeatMapDayCell[][];
}

export interface NewHabitInput {
  title: string;
  colorToken: CategoryColorToken;
  scheduleType: HabitScheduleType;
  weekdays: WeekdayIndex[];
}

const ALL_WEEKDAYS_ORDER: WeekdayIndex[] = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAY_ORDER_RANK: Record<WeekdayIndex, number> = {
  1: 0,
  2: 1,
  3: 2,
  4: 3,
  5: 4,
  6: 5,
  0: 6,
};

const SHORT_DAY_BY_INDEX: Record<WeekdayIndex, string> = {
  0: 'Sun',
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
};

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function isValidWeekdayIndex(value: unknown): value is WeekdayIndex {
  return (
    value === 0 ||
    value === 1 ||
    value === 2 ||
    value === 3 ||
    value === 4 ||
    value === 5 ||
    value === 6
  );
}

export function normalizeHabitWeekdays(
  scheduleType: HabitScheduleType,
  weekdays: WeekdayIndex[]
): WeekdayIndex[] {
  if (scheduleType === 'daily') {
    return [...ALL_WEEKDAYS_ORDER];
  }
  const unique = Array.from(new Set(weekdays.filter(isValidWeekdayIndex)));
  unique.sort((a, b) => WEEKDAY_ORDER_RANK[a] - WEEKDAY_ORDER_RANK[b]);
  return unique.length > 0 ? unique : [...ALL_WEEKDAYS_ORDER];
}

export function sortHabitsForDisplay(habits: HabitItem[]): HabitItem[] {
  return [...habits].sort((a, b) => {
    const aArchived = Boolean(a.archived);
    const bArchived = Boolean(b.archived);
    if (aArchived !== bArchived) return aArchived ? 1 : -1;
    if (a.order !== b.order) return a.order - b.order;
    return a.createdAt - b.createdAt;
  });
}

export function createHabitRecord(
  input: NewHabitInput,
  existingHabits: HabitItem[],
  options?: { now?: number }
): HabitItem {
  const now = options?.now ?? Date.now();
  const minOrder = existingHabits.reduce((min, h) => Math.min(min, h.order), 0);
  const scheduleType: HabitScheduleType =
    input.scheduleType === 'weekdays' ? 'weekdays' : 'daily';
  const colorToken: CategoryColorToken = isValidHabitColorToken(input.colorToken)
    ? input.colorToken
    : 'green';

  return {
    id: createId('habit'),
    title: input.title.trim(),
    colorToken,
    scheduleType,
    weekdays: normalizeHabitWeekdays(scheduleType, input.weekdays),
    completedDateKeys: [],
    order: existingHabits.length === 0 ? 0 : minOrder - 1,
    createdAt: now,
    updatedAt: now,
  };
}

export function isHabitScheduledOnDate(
  habit: Pick<HabitItem, 'scheduleType' | 'weekdays' | 'archived'>,
  dateKey: string
): boolean {
  if (habit.archived) return false;
  if (habit.scheduleType === 'daily') return true;
  const weekday = parseDateKey(dateKey).getDay() as WeekdayIndex;
  return habit.weekdays.includes(weekday);
}

export function formatHabitScheduleLabel(
  habit: Pick<HabitItem, 'scheduleType' | 'weekdays'>
): string {
  if (habit.scheduleType === 'daily') return 'Every day';

  const normalized = normalizeHabitWeekdays('weekdays', habit.weekdays);
  if (normalized.length === 7) return 'Every day';

  const key = normalized.join(',');
  if (key === '1,2,3,4,5') return 'Weekdays';
  if (key === '6,0') return 'Weekends';

  return normalized.map((d) => SHORT_DAY_BY_INDEX[d]).join(' · ');
}

export function toggleHabitCompletionLogic(
  habit: HabitItem,
  dateKey: string,
  now: number = Date.now()
): HabitItem {
  const existingSet = new Set(habit.completedDateKeys);
  if (existingSet.has(dateKey)) {
    existingSet.delete(dateKey);
  } else {
    existingSet.add(dateKey);
  }

  const completedDateKeys = Array.from(existingSet).sort((a, b) => b.localeCompare(a));
  return {
    ...habit,
    completedDateKeys,
    updatedAt: now,
  };
}

/**
 * Returns the 7 YYYY-MM-DD date keys for the Monday–Sunday calendar week containing anchorDateKey.
 */
export function getCalendarWeekDateKeys(anchorDateKey: string): string[] {
  const anchorDate = parseDateKey(anchorDateKey);
  const day = anchorDate.getDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const offsetFromMonday = day === 0 ? -6 : 1 - day;
  const mondayKey = addDaysToDateKey(anchorDateKey, offsetFromMonday);
  return Array.from({ length: 7 }, (_, idx) => addDaysToDateKey(mondayKey, idx));
}

function formatWeekRangeLabel(mondayKey: string, sundayKey: string): string {
  const start = parseDateKey(mondayKey);
  const end = parseDateKey(sundayKey);
  const startLabel = `${SHORT_MONTH_NAMES[start.getMonth()]} ${start.getDate()}`;
  const endLabel = `${SHORT_MONTH_NAMES[end.getMonth()]} ${end.getDate()}`;
  if (start.getFullYear() !== end.getFullYear()) {
    return `${startLabel}, ${start.getFullYear()} – ${endLabel}, ${end.getFullYear()}`;
  }
  return `${startLabel} – ${endLabel}`;
}

function computeHeatMapLevel(
  isFuture: boolean,
  scheduledCount: number,
  completedCount: number,
  ratio: number
): HeatMapLevel {
  if (isFuture) return 'future';
  if (scheduledCount === 0 && completedCount === 0) return 'rest';
  if (completedCount === 0) return 0;
  if (scheduledCount === 0 && completedCount > 0) return 4;
  if (ratio >= 1) return 4;
  if (ratio <= 0.34) return 1;
  if (ratio <= 0.66) return 2;
  return 3;
}

export function buildCalendarWeekHeatMap(params: {
  habits: HabitItem[];
  anchorDateKey: string;
  todayKey: string;
  weeksCount?: number;
  habitId?: string;
}): CalendarWeekHeatMap {
  const weeksCount = Math.max(1, Math.floor(params.weeksCount ?? 10));
  const targetHabits = params.habitId
    ? params.habits.filter((h) => h.id === params.habitId)
    : params.habits.filter((h) => !h.archived);

  const completionSets = targetHabits.map((h) => ({
    habit: h,
    completed: new Set(h.completedDateKeys),
  }));

  const selectedWeekKeys = getCalendarWeekDateKeys(params.anchorDateKey);
  const anchorMondayKey = selectedWeekKeys[0];

  const buildDayCell = (dateKey: string): HeatMapDayCell => {
    const date = parseDateKey(dateKey);
    const weekday = date.getDay() as WeekdayIndex;
    const isToday = dateKey === params.todayKey;
    const isFuture = dateKey > params.todayKey;

    let scheduledCount = 0;
    let completedCount = 0;

    for (const entry of completionSets) {
      if (isHabitScheduledOnDate(entry.habit, dateKey)) {
        scheduledCount += 1;
      }
      if (!isFuture && entry.completed.has(dateKey)) {
        completedCount += 1;
      }
    }

    const ratio = isFuture
      ? 0
      : scheduledCount === 0
      ? completedCount > 0
        ? 1
        : 0
      : Math.min(1, completedCount / scheduledCount);

    const level = computeHeatMapLevel(isFuture, scheduledCount, completedCount, ratio);

    return {
      dateKey,
      weekday,
      dayNumber: date.getDate(),
      shortDay: CALENDAR_WEEK_DAYS.find((d) => d.day === weekday)?.short ?? SHORT_DAY_BY_INDEX[weekday],
      isToday,
      isFuture,
      scheduledCount,
      completedCount,
      ratio,
      level,
    };
  };

  const weeks: HeatMapDayCell[][] = [];
  for (let offset = -(weeksCount - 1); offset <= 0; offset += 1) {
    const weekMondayKey = addDaysToDateKey(anchorMondayKey, offset * 7);
    const weekKeys = Array.from({ length: 7 }, (_, i) => addDaysToDateKey(weekMondayKey, i));
    weeks.push(weekKeys.map(buildDayCell));
  }

  const selectedWeek = weeks[weeks.length - 1];
  const weekRangeLabel = formatWeekRangeLabel(selectedWeekKeys[0], selectedWeekKeys[6]);

  return {
    selectedWeek,
    weekRangeLabel,
    weeks,
  };
}

export function computeHabitStreak(
  habit: HabitItem,
  todayKey: string
): { currentStreak: number; bestStreak: number; last30Rate: number } {
  const completedSet = new Set(habit.completedDateKeys.filter((k) => k <= todayKey));

  // Last 30 days completion rate (scheduled days completed / scheduled days in window)
  let scheduledLast30 = 0;
  let completedScheduledLast30 = 0;
  for (let i = 0; i < 30; i += 1) {
    const key = addDaysToDateKey(todayKey, -i);
    if (isHabitScheduledOnDate(habit, key)) {
      scheduledLast30 += 1;
      if (completedSet.has(key)) {
        completedScheduledLast30 += 1;
      }
    }
  }
  const last30Rate =
    scheduledLast30 === 0 ? 0 : Math.round((completedScheduledLast30 / scheduledLast30) * 100);

  if (habit.archived || completedSet.size === 0) {
    return { currentStreak: 0, bestStreak: 0, last30Rate };
  }

  // Earliest date to scan from for bestStreak (earliest completion, bounded cleanly)
  const sortedAsc = Array.from(completedSet).sort((a, b) => a.localeCompare(b));
  const earliestKey = sortedAsc[0];

  // Current streak: walk backward from todayKey across scheduled days.
  // If todayKey is scheduled and not yet completed, do not break the streak; start counting from the previous scheduled day.
  let currentStreak = 0;
  let cursor = todayKey;
  let safetySteps = 0;
  const maxCurrentScanDays = 3650;

  while (cursor >= earliestKey && safetySteps < maxCurrentScanDays) {
    safetySteps += 1;
    const scheduled = isHabitScheduledOnDate(habit, cursor);
    if (scheduled) {
      if (completedSet.has(cursor)) {
        currentStreak += 1;
      } else if (cursor === todayKey) {
        // Pending today does not break streak yet
      } else {
        break;
      }
    }
    cursor = addDaysToDateKey(cursor, -1);
  }

  // Best streak: scan forward from earliestKey to todayKey across scheduled days
  let bestStreak = currentStreak;
  let running = 0;
  let forwardCursor = earliestKey;
  let forwardSteps = 0;
  const maxForwardDays = 3650;

  while (forwardCursor <= todayKey && forwardSteps < maxForwardDays) {
    forwardSteps += 1;
    if (isHabitScheduledOnDate(habit, forwardCursor)) {
      if (completedSet.has(forwardCursor)) {
        running += 1;
        if (running > bestStreak) bestStreak = running;
      } else if (forwardCursor !== todayKey) {
        running = 0;
      }
    }
    forwardCursor = addDaysToDateKey(forwardCursor, 1);
  }

  return {
    currentStreak,
    bestStreak,
    last30Rate,
  };
}
