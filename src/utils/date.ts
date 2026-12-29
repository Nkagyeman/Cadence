/**
 * Formats a Date into a local YYYY-MM-DD key without UTC timezone drift.
 */
export function toDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDays(dateKey: string, deltaDays: number): string {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() + deltaDays);
  return toDateKey(date);
}

export function getMinutesSinceMidnight(date: Date = new Date()): number {
  return date.getHours() * 60 + date.getMinutes();
}

export function snapMinutes(minutes: number, step = 15): number {
  return Math.round(minutes / step) * step;
}

export function clampTimeSlot(
  startMinutes: number,
  durationMinutes: number,
  minStartMinutes: number,
  maxEndMinutes: number
): number {
  const maxStart = Math.max(minStartMinutes, maxEndMinutes - durationMinutes);
  return Math.min(Math.max(startMinutes, minStartMinutes), maxStart);
}

export function formatMinutes(minutes: number): string {
  const normalized = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hours24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(mins).padStart(2, '0')} ${period}`;
}

export function formatHourShort(hour24: number): string {
  const period = hour24 >= 12 ? 'PM' : 'AM';
  const hours12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hours12} ${period}`;
}

export function formatTimeRange(startMinutes: number, durationMinutes: number): string {
  return `${formatMinutes(startMinutes)} – ${formatMinutes(startMinutes + durationMinutes)}`;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const hrs = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

export function formatDateHeader(
  dateKey: string,
  todayKey: string
): { title: string; subtitle: string; isToday: boolean } {
  const date = parseDateKey(dateKey);
  const weekday = date.toLocaleDateString('en-US', { weekday: 'short' });
  const monthDay = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const yesterdayKey = addDays(todayKey, -1);
  const tomorrowKey = addDays(todayKey, 1);

  if (dateKey === todayKey) {
    return { title: 'Today', subtitle: `${weekday}, ${monthDay}`, isToday: true };
  }
  if (dateKey === tomorrowKey) {
    return { title: 'Tomorrow', subtitle: `${weekday}, ${monthDay}`, isToday: false };
  }
  if (dateKey === yesterdayKey) {
    return { title: 'Yesterday', subtitle: `${weekday}, ${monthDay}`, isToday: false };
  }
  return {
    title: date.toLocaleDateString('en-US', { weekday: 'long' }),
    subtitle: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
    isToday: false,
  };
}

export function formatMonthYear(dateKey: string): { month: string; year: string } {
  const date = parseDateKey(dateKey);
  return {
    month: date.toLocaleDateString('en-US', { month: 'long' }),
    year: String(date.getFullYear()),
  };
}

export interface WeekDayItem {
  dateKey: string;
  dayNumber: number;
  shortLabel: string;
}

/**
 * Returns the Monday–Sunday 7-day sequence containing `dateKey`.
 */
export function getWeekDays(dateKey: string): WeekDayItem[] {
  const anchor = parseDateKey(dateKey);
  const jsDay = anchor.getDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat
  const diffToMonday = jsDay === 0 ? -6 : 1 - jsDay;
  const monday = new Date(anchor);
  monday.setDate(anchor.getDate() + diffToMonday);

  const days: WeekDayItem[] = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    days.push({
      dateKey: toDateKey(d),
      dayNumber: d.getDate(),
      shortLabel: d.toLocaleDateString('en-US', { weekday: 'short' }),
    });
  }
  return days;
}

export function toTimeInputValue(minutes: number): string {
  const h = String(Math.floor(minutes / 60)).padStart(2, '0');
  const m = String(minutes % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function fromTimeInputValue(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}
