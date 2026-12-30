import { Temporal } from 'temporal-polyfill';

export type HabitCellStatus =
  | 'completed'
  | 'missed'
  | 'unscheduled'
  | 'today_pending'
  | 'future';

export interface HabitHeatmapCell {
  dateKey: string;
  /** 0 = Sun .. 6 = Sat */
  weekday: number;
  status: HabitCellStatus;
}

export interface HabitRecentDayCell {
  dateKey: string;
  label: string;
  status: HabitCellStatus;
}

export interface HabitStatsResult {
  currentStreak: number;
  bestStreak: number;
  completedToday: boolean;
  totalCompletions: number;
  adherence7d: number;
  adherence30d: number;
  adherenceWindow: number;
  windowDays: number;
  recent7Days: HabitRecentDayCell[];
  heatmapCells: HabitHeatmapCell[];
}

export interface HabitScheduleInput {
  weekdays?: number[] | null;
  rrule?: string | null;
}

const BYDAY_TO_WEEKDAY: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

const WEEKDAY_NARROW_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/**
 * Resolves the active weekday set (0=Sun..6=Sat) for a habit.
 * Empty / unspecified defaults to daily (all 7 days).
 */
export function resolveHabitWeekdays(habit: HabitScheduleInput): Set<number> {
  if (Array.isArray(habit.weekdays) && habit.weekdays.length > 0) {
    const filtered = habit.weekdays.filter(
      (d) => Number.isInteger(d) && d >= 0 && d <= 6
    );
    if (filtered.length > 0) return new Set(filtered);
  }

  if (habit.rrule) {
    const match = /BYDAY=([A-Z,]+)/i.exec(habit.rrule);
    if (match) {
      const days = match[1]
        .toUpperCase()
        .split(',')
        .map((code) => BYDAY_TO_WEEKDAY[code.trim()])
        .filter((d) => d !== undefined);
      if (days.length > 0) return new Set(days);
    }
  }

  return new Set([0, 1, 2, 3, 4, 5, 6]);
}

/**
 * Returns YYYY-MM-DD for the current instant in the provided IANA timezone
 * without UTC-midnight drift.
 */
export function getTodayDateKeyInTimezone(
  timezone = 'UTC',
  nowInstantIso?: string
): string {
  const instant = nowInstantIso
    ? Temporal.Instant.from(nowInstantIso)
    : Temporal.Now.instant();
  try {
    return instant.toZonedDateTimeISO(timezone || 'UTC').toPlainDate().toString();
  } catch {
    return instant.toZonedDateTimeISO('UTC').toPlainDate().toString();
  }
}

function weekdayOfPlainDate(date: Temporal.PlainDate): number {
  return date.dayOfWeek % 7;
}

function computeAdherenceRate(
  endDate: Temporal.PlainDate,
  daysCount: number,
  scheduledWeekdays: Set<number>,
  completedSet: Set<string>
): number {
  let scheduled = 0;
  let completed = 0;
  for (let offset = -(daysCount - 1); offset <= 0; offset += 1) {
    const d = endDate.add({ days: offset });
    if (!scheduledWeekdays.has(weekdayOfPlainDate(d))) continue;
    scheduled += 1;
    if (completedSet.has(d.toString())) completed += 1;
  }
  if (scheduled === 0) return 0;
  return Math.round((completed / scheduled) * 100);
}

/**
 * Pure timezone-safe habit streak & consistency heatmap calculator.
 */
export function computeHabitStats(
  habit: HabitScheduleInput,
  completedDateKeys: string[],
  todayDateKey: string,
  windowDays = 84
): HabitStatsResult {
  const safeWindow = Math.max(7, Math.min(365, Math.round(windowDays)));
  const today = Temporal.PlainDate.from(todayDateKey);
  const scheduledWeekdays = resolveHabitWeekdays(habit);
  const completedSet = new Set(
    completedDateKeys.filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))
  );

  const completedToday = completedSet.has(todayDateKey);
  const sortedDates = Array.from(completedSet).sort();

  // Current streak: walk backward over scheduled days. If today is scheduled and pending,
  // do not break the active streak until yesterday/previous scheduled day is checked.
  let currentStreak = 0;
  const maxCurrentLookback = 1460;
  for (let offset = 0; offset < maxCurrentLookback; offset += 1) {
    const d = today.subtract({ days: offset });
    const key = d.toString();
    const isScheduled = scheduledWeekdays.has(weekdayOfPlainDate(d));
    const isDone = completedSet.has(key);

    if (!isScheduled) {
      // Unscheduled days only count if user explicitly completed them? No: preserve streak cleanly.
      if (isDone) currentStreak += 1;
      continue;
    }

    if (offset === 0 && !isDone) {
      // Today-pending grace rule
      continue;
    }

    if (isDone) {
      currentStreak += 1;
    } else {
      break;
    }
  }

  // Longest streak across recorded history (up to today)
  let bestStreak = 0;
  let running = 0;
  const earliestCompleted = sortedDates[0]
    ? Temporal.PlainDate.from(sortedDates[0])
    : today.subtract({ days: safeWindow - 1 });
  const historyStart =
    Temporal.PlainDate.compare(earliestCompleted, today) <= 0
      ? earliestCompleted
      : today;

  const totalSpanDays = Math.min(
    3650,
    Math.max(0, historyStart.until(today, { largestUnit: 'days' }).days)
  );
  const walkStart = today.subtract({ days: totalSpanDays });

  for (let i = 0; i <= totalSpanDays; i += 1) {
    const d = walkStart.add({ days: i });
    const key = d.toString();
    const isScheduled = scheduledWeekdays.has(weekdayOfPlainDate(d));
    const isDone = completedSet.has(key);

    if (isDone) {
      running += 1;
      if (running > bestStreak) bestStreak = running;
    } else if (isScheduled) {
      if (i === totalSpanDays && !isDone) {
        // Pending today does not shorten historical streak
      } else {
        running = 0;
      }
    }
  }

  // 84-day (12-week) matrix cells
  const heatmapCells: HabitHeatmapCell[] = [];
  for (let offset = -(safeWindow - 1); offset <= 0; offset += 1) {
    const d = today.add({ days: offset });
    const key = d.toString();
    const wd = weekdayOfPlainDate(d);
    const isScheduled = scheduledWeekdays.has(wd);
    const isDone = completedSet.has(key);

    let status: HabitCellStatus;
    if (isDone) {
      status = 'completed';
    } else if (offset > 0) {
      status = 'future';
    } else if (offset === 0) {
      status = isScheduled ? 'today_pending' : 'unscheduled';
    } else {
      status = isScheduled ? 'missed' : 'unscheduled';
    }

    heatmapCells.push({ dateKey: key, weekday: wd, status });
  }

  const recent7Days: HabitRecentDayCell[] = heatmapCells.slice(-7).map((cell) => ({
    dateKey: cell.dateKey,
    label: WEEKDAY_NARROW_LABELS[cell.weekday] ?? '',
    status: cell.status,
  }));

  return {
    currentStreak,
    bestStreak,
    completedToday,
    totalCompletions: completedSet.size,
    adherence7d: computeAdherenceRate(today, 7, scheduledWeekdays, completedSet),
    adherence30d: computeAdherenceRate(today, 30, scheduledWeekdays, completedSet),
    adherenceWindow: computeAdherenceRate(
      today,
      safeWindow,
      scheduledWeekdays,
      completedSet
    ),
    windowDays: safeWindow,
    recent7Days,
    heatmapCells,
  };
}
