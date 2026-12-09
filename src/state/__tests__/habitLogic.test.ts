import { describe, expect, it } from 'vitest';
import { HabitItem } from '../../types/models';
import {
  buildCalendarWeekHeatMap,
  computeHabitStreak,
  createHabitRecord,
  formatHabitScheduleLabel,
  getCalendarWeekDateKeys,
  isHabitScheduledOnDate,
  toggleHabitCompletionLogic,
} from '../habitLogic';

describe('habitLogic', () => {
  const makeHabit = (overrides: Partial<HabitItem> = {}): HabitItem => ({
    id: 'habit_1',
    title: 'Solve 30 Physics MCQs',
    colorToken: 'green',
    scheduleType: 'daily',
    weekdays: [1, 2, 3, 4, 5, 6, 0],
    completedDateKeys: [],
    order: 0,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  });

  it('handles daily vs specific-weekday scheduling and archived habits', () => {
    const daily = makeHabit({ scheduleType: 'daily' });
    const mwf = makeHabit({ scheduleType: 'weekdays', weekdays: [1, 3, 5] });
    const archived = makeHabit({ scheduleType: 'daily', archived: true });

    // 2026-12-07 is Mon, 2026-12-08 is Tue, 2026-12-09 is Wed, 2026-12-13 is Sun
    expect(isHabitScheduledOnDate(daily, '2026-12-08')).toBe(true);
    expect(isHabitScheduledOnDate(mwf, '2026-12-07')).toBe(true);
    expect(isHabitScheduledOnDate(mwf, '2026-12-08')).toBe(false);
    expect(isHabitScheduledOnDate(mwf, '2026-12-09')).toBe(true);
    expect(isHabitScheduledOnDate(mwf, '2026-12-13')).toBe(false);
    expect(isHabitScheduledOnDate(archived, '2026-12-07')).toBe(false);
  });

  it('formats compact schedule labels cleanly', () => {
    expect(formatHabitScheduleLabel({ scheduleType: 'daily', weekdays: [1, 2, 3, 4, 5, 6, 0] })).toBe(
      'Every day'
    );
    expect(formatHabitScheduleLabel({ scheduleType: 'weekdays', weekdays: [1, 2, 3, 4, 5] })).toBe(
      'Weekdays'
    );
    expect(formatHabitScheduleLabel({ scheduleType: 'weekdays', weekdays: [0, 6] })).toBe(
      'Weekends'
    );
    expect(formatHabitScheduleLabel({ scheduleType: 'weekdays', weekdays: [5, 1, 3] })).toBe(
      'Mon · Wed · Fri'
    );
  });

  it('creates habits and toggles completions descending without duplicates', () => {
    const h = createHabitRecord(
      {
        title: '  Read NCERT Bio  ',
        colorToken: 'blue',
        scheduleType: 'weekdays',
        weekdays: [5, 1, 3, 1],
      },
      [],
      { now: 5000 }
    );

    expect(h.title).toBe('Read NCERT Bio');
    expect(h.weekdays).toEqual([1, 3, 5]);
    expect(h.completedDateKeys).toEqual([]);

    const step1 = toggleHabitCompletionLogic(h, '2026-12-07', 6000);
    const step2 = toggleHabitCompletionLogic(step1, '2026-12-09', 7000);
    expect(step2.completedDateKeys).toEqual(['2026-12-09', '2026-12-07']);
    expect(step2.updatedAt).toBe(7000);

    const step3 = toggleHabitCompletionLogic(step2, '2026-12-09', 8000);
    expect(step3.completedDateKeys).toEqual(['2026-12-07']);
  });

  it('returns Monday–Sunday calendar week date keys including Sunday anchors', () => {
    // Wednesday Dec 9, 2026
    expect(getCalendarWeekDateKeys('2026-12-09')).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
    ]);
    // Sunday Dec 13, 2026 should map to the same Mon–Sun week
    expect(getCalendarWeekDateKeys('2026-12-13')).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
    ]);
  });

  it('computes heat-map levels (rest, 0..4, bonus rest completion, future) and excludes archived habits', () => {
    const h1 = makeHabit({
      id: 'h1',
      scheduleType: 'weekdays',
      weekdays: [1, 3, 5], // Mon, Wed, Fri
      completedDateKeys: ['2026-12-09', '2026-12-08', '2026-12-07'], // Tue Dec 8 is a bonus rest-day check-in
    });
    const h2 = makeHabit({
      id: 'h2',
      scheduleType: 'weekdays',
      weekdays: [1, 3], // Mon, Wed
      completedDateKeys: ['2026-12-07'],
    });
    const h3 = makeHabit({
      id: 'h3',
      scheduleType: 'weekdays',
      weekdays: [1, 3],
      completedDateKeys: [],
    });
    const archived = makeHabit({
      id: 'h_arch',
      scheduleType: 'daily',
      archived: true,
      completedDateKeys: ['2026-12-07'],
    });

    // Today = Wed 2026-12-09
    const mapAll = buildCalendarWeekHeatMap({
      habits: [h1, h2, h3, archived],
      anchorDateKey: '2026-12-09',
      todayKey: '2026-12-09',
      weeksCount: 4,
    });

    expect(mapAll.weekRangeLabel).toBe('Dec 7 – Dec 13');
    expect(mapAll.weeks).toHaveLength(4);
    expect(mapAll.selectedWeek).toHaveLength(7);

    // Mon Dec 7: 2/3 done -> ratio ~0.666 -> level 3 (archived excluded)
    const mon = mapAll.selectedWeek[0];
    expect(mon.scheduledCount).toBe(3);
    expect(mon.completedCount).toBe(2);
    expect(mon.level).toBe(3);

    // Tue Dec 8: 0 scheduled, 1 bonus done -> ratio 1, level 4 (no NaN/Infinity)
    const tue = mapAll.selectedWeek[1];
    expect(tue.scheduledCount).toBe(0);
    expect(tue.completedCount).toBe(1);
    expect(tue.ratio).toBe(1);
    expect(tue.level).toBe(4);

    // Wed Dec 9 (today): 1/3 done -> ratio 0.333 <= 0.34 -> level 1
    const wed = mapAll.selectedWeek[2];
    expect(wed.isToday).toBe(true);
    expect(wed.scheduledCount).toBe(3);
    expect(wed.completedCount).toBe(1);
    expect(wed.level).toBe(1);

    // Thu Dec 10 (future)
    const thu = mapAll.selectedWeek[3];
    expect(thu.isFuture).toBe(true);
    expect(thu.level).toBe('future');

    // Single-habit filter for h2: Tue Dec 8 has 0 scheduled & 0 completed -> rest; Wed Dec 9 has 0/1 -> level 0; Mon Dec 7 has 1/1 -> level 4
    const mapSingle = buildCalendarWeekHeatMap({
      habits: [h1, h2, h3],
      anchorDateKey: '2026-12-09',
      todayKey: '2026-12-09',
      habitId: 'h2',
    });
    expect(mapSingle.selectedWeek[0].level).toBe(4);
    expect(mapSingle.selectedWeek[1].level).toBe('rest');
    expect(mapSingle.selectedWeek[2].level).toBe(0);
  });

  it('computes weekday-aware streaks without breaking on rest days or unchecked today', () => {
    // Mon/Wed/Fri habit: completed Mon Nov 30, Wed Dec 2, Fri Dec 4, Mon Dec 7
    // Today is Wed Dec 9 (scheduled, NOT yet checked off today) -> streak should still be 4
    const mwf = makeHabit({
      scheduleType: 'weekdays',
      weekdays: [1, 3, 5],
      completedDateKeys: ['2026-12-07', '2026-12-04', '2026-12-02', '2026-11-30'],
    });

    const beforeCheckToday = computeHabitStreak(mwf, '2026-12-09');
    expect(beforeCheckToday.currentStreak).toBe(4);
    expect(beforeCheckToday.bestStreak).toBe(4);
    expect(beforeCheckToday.last30Rate).toBeGreaterThan(0);

    // Once checked off today (Wed Dec 9), streak increments to 5
    const afterCheckToday = computeHabitStreak(
      toggleHabitCompletionLogic(mwf, '2026-12-09'),
      '2026-12-09'
    );
    expect(afterCheckToday.currentStreak).toBe(5);
    expect(afterCheckToday.bestStreak).toBe(5);

    // If Fri Dec 11 is missed and today is Mon Dec 14 (unchecked), streak breaks to 0 while bestStreak stays 5
    const afterMiss = computeHabitStreak(
      toggleHabitCompletionLogic(mwf, '2026-12-09'),
      '2026-12-14'
    );
    expect(afterMiss.currentStreak).toBe(0);
    expect(afterMiss.bestStreak).toBe(5);
  });
});
