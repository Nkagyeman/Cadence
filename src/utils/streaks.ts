import { addDays, parseDateKey } from './date';

export interface HabitDayCell {
  dateKey: string;
  label: string;
  done: boolean;
}

export interface HabitStreakSummary {
  currentStreak: number;
  bestStreak: number;
  completedToday: boolean;
  totalCompletions: number;
  completionRate28d: number;
  last7Days: HabitDayCell[];
  last28Days: { dateKey: string; done: boolean }[];
}

/**
 * Computes consecutive daily habit streak metrics.
 * A streak remains active if completed today OR completed yesterday (so an
 * ongoing streak isn't reset before the user checks in today).
 */
export function computeHabitStreak(
  completedDates: string[],
  todayKey: string
): HabitStreakSummary {
  const dateSet = new Set(completedDates);
  const completedToday = dateSet.has(todayKey);
  const yesterdayKey = addDays(todayKey, -1);

  let currentStreak = 0;
  let cursor = completedToday ? todayKey : dateSet.has(yesterdayKey) ? yesterdayKey : null;

  while (cursor && dateSet.has(cursor)) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }

  // Compute best consecutive run across all sorted unique dates
  const sorted = Array.from(dateSet).sort();
  let bestStreak = 0;
  let run = 0;
  let prevKey: string | null = null;

  for (const key of sorted) {
    if (prevKey && addDays(prevKey, 1) === key) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > bestStreak) bestStreak = run;
    prevKey = key;
  }

  const last7Days: HabitDayCell[] = [];
  for (let offset = -6; offset <= 0; offset += 1) {
    const key = addDays(todayKey, offset);
    const d = parseDateKey(key);
    last7Days.push({
      dateKey: key,
      label: d.toLocaleDateString('en-US', { weekday: 'narrow' }),
      done: dateSet.has(key),
    });
  }

  const last28Days: { dateKey: string; done: boolean }[] = [];
  let hits28 = 0;
  for (let offset = -27; offset <= 0; offset += 1) {
    const key = addDays(todayKey, offset);
    const done = dateSet.has(key);
    if (done) hits28 += 1;
    last28Days.push({ dateKey: key, done });
  }

  return {
    currentStreak,
    bestStreak,
    completedToday,
    totalCompletions: dateSet.size,
    completionRate28d: Math.round((hits28 / 28) * 100),
    last7Days,
    last28Days,
  };
}

export function toggleHabitDate(completedDates: string[], dateKey: string): string[] {
  const set = new Set(completedDates);
  if (set.has(dateKey)) {
    set.delete(dateKey);
  } else {
    set.add(dateKey);
  }
  return Array.from(set).sort();
}
