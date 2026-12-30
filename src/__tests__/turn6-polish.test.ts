import { describe, expect, it } from 'vitest';
import {
  completeTimer,
  createInitialFocusTimerState,
  formatTimer,
  getProgressRatio,
  getRemainingMs,
  pauseTimer,
  resetTimer,
  resumeTimer,
  startTimer,
  switchMode,
  syncTimerTick,
} from '../lib/focus/timer';
import {
  computeHabitStats,
  getTodayDateKeyInTimezone,
} from '../lib/habits/streaks';
import {
  computeWeeklyReview,
  getWeekStartMonday,
} from '../lib/review/weekly';
import type { ScheduledItem } from '../lib/schedule/types';
import type { Habit } from '../types';

describe('Turn 6: Habits & Streaks pure engine', () => {
  it('enforces today-pending grace rule, missed reset, and 84-day heatmap matrix', () => {
    // 2026-06-15 is Monday; Mon-Thu done? Let's do Wed Jun 10 .. Sun Jun 14 (5d), Mon Jun 15 pending
    const done = [
      '2026-06-10',
      '2026-06-11',
      '2026-06-12',
      '2026-06-13',
      '2026-06-14',
    ];
    const pendingStats = computeHabitStats({}, done, '2026-06-15', 84);
    expect(pendingStats.currentStreak).toBe(5);
    expect(pendingStats.bestStreak).toBe(5);
    expect(pendingStats.completedToday).toBe(false);
    expect(pendingStats.heatmapCells).toHaveLength(84);
    expect(pendingStats.heatmapCells[83].status).toBe('today_pending');

    // Checking in today increments current & best streak to 6
    const completedStats = computeHabitStats(
      {},
      [...done, '2026-06-15'],
      '2026-06-15',
      84
    );
    expect(completedStats.currentStreak).toBe(6);
    expect(completedStats.bestStreak).toBe(6);
    expect(completedStats.completedToday).toBe(true);
    expect(completedStats.heatmapCells[83].status).toBe('completed');

    // Missing a day breaks current streak while preserving bestStreak
    const gapStats = computeHabitStats(
      {},
      ['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04', '2026-06-15'],
      '2026-06-15',
      84
    );
    expect(gapStats.currentStreak).toBe(1);
    expect(gapStats.bestStreak).toBe(4);
  });

  it('preserves weekday-only streaks across weekends cleanly', () => {
    // Mon Jun 15 (pending), Fri Jun 12, Thu Jun 11, Wed Jun 10 done -> Sat/Sun skipped as unscheduled
    const weekdayDone = ['2026-06-10', '2026-06-11', '2026-06-12'];
    const stats = computeHabitStats(
      { weekdays: [1, 2, 3, 4, 5] },
      weekdayDone,
      '2026-06-15',
      84
    );
    expect(stats.currentStreak).toBe(3);
    expect(stats.bestStreak).toBe(3);
    const sat = stats.heatmapCells.find((c) => c.dateKey === '2026-06-13');
    const sun = stats.heatmapCells.find((c) => c.dateKey === '2026-06-14');
    expect(sat?.status).toBe('unscheduled');
    expect(sun?.status).toBe('unscheduled');
  });

  it('resolves today date boundaries accurately in different IANA timezones', () => {
    // 2026-06-15T03:30:00Z is still 2026-06-14 20:30 in Los Angeles, already 2026-06-15 05:30 in Zurich
    expect(
      getTodayDateKeyInTimezone('America/Los_Angeles', '2026-06-15T03:30:00Z')
    ).toBe('2026-06-14');
    expect(
      getTodayDateKeyInTimezone('Europe/Zurich', '2026-06-15T03:30:00Z')
    ).toBe('2026-06-15');
  });
});

describe('Turn 6: Timestamp-anchored Focus Timer engine', () => {
  it('survives a simulated 10-minute background gap without drift', () => {
    const t0 = Date.parse('2026-06-15T09:00:00Z');
    const initial = createInitialFocusTimerState('2026-06-15', 25);
    const running = startTimer(initial, t0, {
      id: 'b1',
      title: 'Deep Focus',
      durationMinutes: 25,
    });

    const t10 = t0 + 10 * 60_000;
    expect(getRemainingMs(running, t10)).toBe(15 * 60_000);
    expect(formatTimer(getRemainingMs(running, t10))).toBe('15:00');
    expect(getProgressRatio(running, t10)).toBeCloseTo(0.4, 5);

    // Pause at 10m remaining, resume 30 minutes later -> still 15m left!
    const paused = pauseTimer(running, t10);
    expect(paused.status).toBe('paused');
    const t40 = t0 + 40 * 60_000;
    expect(getRemainingMs(paused, t40)).toBe(15 * 60_000);

    const resumed = resumeTimer(paused, t40);
    expect(resumed.status).toBe('running');
    expect(getRemainingMs(resumed, t40 + 5 * 60_000)).toBe(10 * 60_000);

    // Auto-complete once wall-clock passes targetEndMs
    const { nextState, justCompleted } = syncTimerTick(
      resumed,
      t40 + 15 * 60_000 + 500,
      '2026-06-15'
    );
    expect(justCompleted).toBe(true);
    expect(nextState.status).toBe('completed');
    expect(nextState.completedPomodorosToday).toBe(1);
    expect(getProgressRatio(nextState, t40 + 20 * 60_000)).toBe(1);
  });

  it('handles mode switching, reset, and H:MM:SS formatting', () => {
    const s = createInitialFocusTimerState('2026-06-15', 75);
    expect(formatTimer(s.totalDurationMs)).toBe('1:15:00');

    const brk = switchMode(s, 'short_break');
    expect(brk.mode).toBe('short_break');
    expect(brk.totalDurationMs).toBe(5 * 60_000);

    const completed = completeTimer(
      startTimer(switchMode(brk, 'focus', 25), 1000),
      '2026-06-15'
    );
    expect(completed.completedPomodorosToday).toBe(1);

    const reset = resetTimer(completed);
    expect(reset.status).toBe('idle');
    expect(reset.remainingMsOnPause).toBe(25 * 60_000);
  });
});

describe('Turn 6: Weekly Review pure aggregator', () => {
  it('aggregates recurring blocks, energy load, categories, habits, focus logs, and factual insights', () => {
    expect(getWeekStartMonday('2026-06-17')).toBe('2026-06-15');

    const items: ScheduledItem[] = [
      {
        id: 'standup-rec',
        title: 'Daily Deep Build',
        completed: false,
        dtstartLocal: '2026-06-15T09:00:00',
        timezone: 'UTC',
        durationMinutes: 120,
        rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE',
        energyLevel: -3, // 4 * 3 = 12 pts/day
        colorToken: 'indigo',
      },
      {
        id: 'heavy-wed',
        title: 'Board Pitch Prep',
        completed: true,
        dtstartLocal: '2026-06-17T14:00:00',
        timezone: 'UTC',
        durationMinutes: 180, // 6 * 2 = 12 pts -> Wed total = 24 (> 20 limit)
        energyLevel: -2,
        colorToken: 'coral',
      },
    ];

    const habits: Habit[] = [
      {
        id: 'h1',
        title: 'Read',
        category: 'deep',
        targetTimeMinutes: null,
        reminderEnabled: false,
        completedDates: ['2026-06-15', '2026-06-16', '2026-06-17'],
        createdAt: '2026-06-01T00:00:00Z',
        colorToken: 'lavender',
      },
    ];

    const review = computeWeeklyReview({
      weekStartDateKey: '2026-06-17',
      timezone: 'UTC',
      scheduledItems: items,
      habits,
      focusLogs: [
        {
          id: 'fl-1',
          blockId: 'heavy-wed',
          blockTitle: 'Board Pitch Prep',
          mode: 'focus',
          durationMinutes: 50,
          completedAt: '2026-06-17T15:00:00Z',
          dateKey: '2026-06-17',
        },
      ],
      energySettings: { enabled: true, dailyLimit: 20, warningRatio: 0.85 },
      nowIso: '2026-06-18T12:00:00Z',
    });

    expect(review.weekStartDateKey).toBe('2026-06-15');
    expect(review.weekEndDateKey).toBe('2026-06-21');
    expect(review.totals.plannedMinutes).toBe(540); // 3 * 120 + 180
    expect(review.totals.completedMinutes).toBe(180);
    expect(review.totals.unfinishedCount).toBe(3); // 3 occurrences of standup
    expect(review.totals.totalFocusMinutes).toBe(50);
    expect(review.totals.peakEnergyDay?.weekdayLabel).toBe('Wed');
    expect(review.days[2].energyStatus).toBe('over');

    const catSum = review.categoryBreakdown.reduce((acc, c) => acc + c.minutes, 0);
    expect(catSum).toBe(review.totals.plannedMinutes);
    expect(review.insights.length).toBeGreaterThan(0);
    expect(review.insights.length).toBeLessThanOrEqual(3);
    expect(review.insights.some((line) => line.includes('Peak load on Wed'))).toBe(true);
  });
});
