import { Temporal } from 'temporal-polyfill';
import type { EnergySettingsState, Habit } from '../../types.js';
import type { FocusSessionLog } from '../focus/timer.js';
import { computeHabitStats, resolveHabitWeekdays } from '../habits/streaks.js';
import { calculateDailyEnergy } from '../schedule/energy.js';
import { expandOccurrences } from '../schedule/recurrence.js';
import { getDayBoundsUtc } from '../schedule/timeline-math.js';
import type { CategoryColorToken, EnergyLevel, ScheduledItem } from '../schedule/types.js';
import { COLOR_TOKEN_STYLES } from '../schedule/visuals.js';

export interface DailyReviewMetric {
  dateKey: string;
  weekdayLabel: string;
  plannedMinutes: number;
  completedMinutes: number;
  completedCount: number;
  totalCount: number;
  unfinishedCount: number;
  energyUsed: number;
  energyLimit: number;
  energyStatus: 'ok' | 'warning' | 'over';
}

export interface CategoryBreakdownEntry {
  colorToken: CategoryColorToken;
  label: string;
  color: string;
  minutes: number;
  pct: number;
}

export interface WeeklyHabitAdherenceEntry {
  id: string;
  title: string;
  colorToken: CategoryColorToken;
  adherencePct: number;
  weekDays: Array<{ dateKey: string; done: boolean; scheduled: boolean }>;
}

export interface WeeklyReviewResult {
  weekStartDateKey: string;
  weekEndDateKey: string;
  days: DailyReviewMetric[];
  totals: {
    plannedMinutes: number;
    completedMinutes: number;
    completedCount: number;
    totalCount: number;
    completionRate: number;
    unfinishedCount: number;
    avgEnergyUsed: number;
    peakEnergyDay: {
      dateKey: string;
      weekdayLabel: string;
      energyUsed: number;
      energyLimit: number;
    } | null;
    totalFocusMinutes: number;
    habitAdherenceRate: number;
  };
  categoryBreakdown: CategoryBreakdownEntry[];
  habitSummaries: WeeklyHabitAdherenceEntry[];
  insights: string[];
}

export interface ComputeWeeklyReviewInput {
  weekStartDateKey: string;
  timezone: string;
  scheduledItems: ScheduledItem[];
  habits: Habit[];
  focusLogs: FocusSessionLog[];
  energySettings: Partial<EnergySettingsState>;
  nowIso?: string;
}

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const CATEGORY_TITLES: Record<CategoryColorToken, string> = {
  sky: 'General',
  indigo: 'Deep Work',
  mint: 'Fitness & Recharge',
  amber: 'Admin & Errands',
  coral: 'Urgent',
  lavender: 'Study',
};

/**
 * Returns the Monday YYYY-MM-DD starting the Mon–Sun week containing dateKey.
 */
export function getWeekStartMonday(dateKey: string): string {
  const pd = Temporal.PlainDate.from(dateKey);
  const deltaToMonday = pd.dayOfWeek - 1; // Temporal dayOfWeek: 1=Mon .. 7=Sun
  return pd.subtract({ days: deltaToMonday }).toString();
}

export function formatMinutesHours(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hrs = safe / 60;
  if (safe === 0) return '0h';
  if (safe < 60) return `${safe}m`;
  if (safe % 60 === 0) return `${hrs}h`;
  return `${hrs.toFixed(1)}h`;
}

/**
 * Pure Mon–Sun Weekly Review aggregation powered by Turn 2 recurrence + energy engines.
 */
export function computeWeeklyReview(
  input: ComputeWeeklyReviewInput
): WeeklyReviewResult {
  const weekStart = Temporal.PlainDate.from(
    getWeekStartMonday(input.weekStartDateKey)
  );
  const weekStartDateKey = weekStart.toString();
  const weekEnd = weekStart.add({ days: 6 });
  const weekEndDateKey = weekEnd.toString();
  const tz = input.timezone || 'UTC';
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();

  const weekStartBounds = getDayBoundsUtc(weekStartDateKey, tz);
  const weekEndBounds = getDayBoundsUtc(weekEndDateKey, tz);

  const weekOccurrences = expandOccurrences(
    input.scheduledItems,
    weekStartBounds.startAt,
    weekEndBounds.endAt,
    tz
  );

  const days: DailyReviewMetric[] = [];
  const categoryMinutes = new Map<CategoryColorToken, number>();

  let totalPlannedMinutes = 0;
  let totalCompletedMinutes = 0;
  let totalCompletedCount = 0;
  let totalBlockCount = 0;
  let totalUnfinishedCount = 0;
  let energySum = 0;
  let peakDay: WeeklyReviewResult['totals']['peakEnergyDay'] = null;

  for (let i = 0; i < 7; i += 1) {
    const dayDate = weekStart.add({ days: i });
    const dateKey = dayDate.toString();
    const bounds = getDayBoundsUtc(dateKey, tz);
    const dayOccs = weekOccurrences.filter(
      (occ) => occ.endMs > bounds.startMs && occ.startMs < bounds.endMs
    );

    const timed = dayOccs.filter((o) => !o.isAllDay);
    let plannedMin = 0;
    let completedMin = 0;
    let completedCount = 0;
    let unfinishedCount = 0;

    for (const occ of timed) {
      plannedMin += occ.durationMinutes;
      const prevCat = categoryMinutes.get(occ.colorToken) ?? 0;
      categoryMinutes.set(occ.colorToken, prevCat + occ.durationMinutes);

      if (occ.completed) {
        completedMin += occ.durationMinutes;
        completedCount += 1;
      } else if (occ.endMs <= nowMs) {
        unfinishedCount += 1;
      }
    }

    const energyWeekday = dayDate.dayOfWeek % 7;
    const energy = calculateDailyEnergy(
      dayOccs.map((o) => ({
        id: o.instanceId,
        startAt: o.startAt,
        endAt: o.endAt,
        durationMinutes: o.durationMinutes,
        isAllDay: o.isAllDay,
        energyLevel: o.energyLevel as EnergyLevel,
        energyPointsOverride: o.energyPointsOverride,
      })),
      input.energySettings,
      energyWeekday
    );

    const weekdayLabel = WEEKDAY_LABELS[i] ?? dateKey.slice(5);
    days.push({
      dateKey,
      weekdayLabel,
      plannedMinutes: plannedMin,
      completedMinutes: completedMin,
      completedCount,
      totalCount: timed.length,
      unfinishedCount,
      energyUsed: energy.usedPoints,
      energyLimit: energy.dailyLimit,
      energyStatus: energy.status,
    });

    totalPlannedMinutes += plannedMin;
    totalCompletedMinutes += completedMin;
    totalCompletedCount += completedCount;
    totalBlockCount += timed.length;
    totalUnfinishedCount += unfinishedCount;
    energySum += energy.usedPoints;

    if (!peakDay || energy.usedPoints > peakDay.energyUsed) {
      peakDay = {
        dateKey,
        weekdayLabel,
        energyUsed: energy.usedPoints,
        energyLimit: energy.dailyLimit,
      };
    }
  }

  const completionRate =
    totalBlockCount > 0
      ? Math.round((totalCompletedCount / totalBlockCount) * 100)
      : 0;

  const avgEnergyUsed = Math.round((energySum / 7) * 10) / 10;

  // Focus logs inside [weekStartDateKey, weekEndDateKey]
  const totalFocusMinutes = input.focusLogs
    .filter(
      (log) =>
        log.mode === 'focus' &&
        log.dateKey >= weekStartDateKey &&
        log.dateKey <= weekEndDateKey
    )
    .reduce((acc, log) => acc + Math.max(0, log.durationMinutes), 0);

  // Category breakdown sorted descending by minutes
  const categoryBreakdown: CategoryBreakdownEntry[] = Array.from(
    categoryMinutes.entries()
  )
    .filter(([, mins]) => mins > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([token, mins]) => ({
      colorToken: token,
      label: CATEGORY_TITLES[token],
      color: COLOR_TOKEN_STYLES[token].solid,
      minutes: mins,
      pct:
        totalPlannedMinutes > 0
          ? Math.round((mins / totalPlannedMinutes) * 100)
          : 0,
    }));

  // Habit adherence inside this Mon–Sun week
  let habitScheduledTotal = 0;
  let habitDoneTotal = 0;
  const habitSummaries: WeeklyHabitAdherenceEntry[] = input.habits.map((habit) => {
    const weekdays = resolveHabitWeekdays({
      weekdays: habit.weekdays,
      rrule: habit.rrule,
    });
    const completedSet = new Set(habit.completedDates);
    const weekDays: WeeklyHabitAdherenceEntry['weekDays'] = [];
    let scheduledInWeek = 0;
    let doneInWeek = 0;

    for (let i = 0; i < 7; i += 1) {
      const d = weekStart.add({ days: i });
      const dk = d.toString();
      const wd = d.dayOfWeek % 7;
      const isSched = weekdays.has(wd);
      const isDone = completedSet.has(dk);
      if (isSched) {
        scheduledInWeek += 1;
        if (isDone) doneInWeek += 1;
      }
      weekDays.push({ dateKey: dk, done: isDone, scheduled: isSched });
    }

    habitScheduledTotal += scheduledInWeek;
    habitDoneTotal += doneInWeek;
    const adherencePct =
      scheduledInWeek > 0 ? Math.round((doneInWeek / scheduledInWeek) * 100) : 0;

    // Warm check via computeHabitStats kept pure
    void computeHabitStats;

    return {
      id: habit.id,
      title: habit.title,
      colorToken: habit.colorToken ?? 'mint',
      adherencePct,
      weekDays,
    };
  });

  const habitAdherenceRate =
    habitScheduledTotal > 0
      ? Math.round((habitDoneTotal / habitScheduledTotal) * 100)
      : 0;

  // Up to 3 factual computed insights (zero motivational fluff)
  const insights: string[] = [];

  if (peakDay && peakDay.energyUsed > 0) {
    insights.push(
      `Peak load on ${peakDay.weekdayLabel} (${peakDay.energyUsed} / ${peakDay.energyLimit} energy)`
    );
  }

  if (categoryBreakdown[0] && totalPlannedMinutes > 0) {
    const top = categoryBreakdown[0];
    insights.push(
      `${top.label} accounted for ${top.pct}% of scheduled time (${formatMinutesHours(top.minutes)})`
    );
  }

  if (totalUnfinishedCount > 0) {
    insights.push(
      `${totalUnfinishedCount} unfinished ${totalUnfinishedCount === 1 ? 'block' : 'blocks'} ready to replan`
    );
  } else if (totalFocusMinutes > 0) {
    insights.push(
      `${formatMinutesHours(totalFocusMinutes)} logged in timed focus sessions this week`
    );
  } else if (totalBlockCount === 0) {
    insights.push('No timed blocks scheduled in this week window');
  }

  return {
    weekStartDateKey,
    weekEndDateKey,
    days,
    totals: {
      plannedMinutes: totalPlannedMinutes,
      completedMinutes: totalCompletedMinutes,
      completedCount: totalCompletedCount,
      totalCount: totalBlockCount,
      completionRate,
      unfinishedCount: totalUnfinishedCount,
      avgEnergyUsed,
      peakEnergyDay: peakDay,
      totalFocusMinutes,
      habitAdherenceRate,
    },
    categoryBreakdown,
    habitSummaries,
    insights: insights.slice(0, 3),
  };
}
