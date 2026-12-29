import type { Task } from '../types';
import { parseDateKey } from './date';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatIcsLocalDateTime(dateKey: string, minutesFromMidnight: number): string {
  const base = parseDateKey(dateKey);
  const hours = Math.floor(minutesFromMidnight / 60);
  const mins = minutesFromMidnight % 60;
  return (
    `${base.getFullYear()}` +
    `${pad2(base.getMonth() + 1)}` +
    `${pad2(base.getDate())}` +
    `T${pad2(hours)}${pad2(mins)}00`
  );
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

/**
 * Builds an RFC 5545 .ics calendar payload with VALARM triggers so iPhone users
 * can import scheduled blocks into Apple Calendar for reliable Lock Screen alarms.
 */
export function generateIcsForTasks(tasks: Task[]): string {
  const scheduled = tasks.filter(
    (t) => !t.completed && t.scheduledDate !== null && t.startMinutes !== null
  );

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Cadence//Daily Planner//EN',
    'CALSCALE:GREGORIAN',
  ];

  const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';

  for (const task of scheduled) {
    const start = task.startMinutes as number;
    const end = start + Math.max(15, task.durationMinutes);
    const dateKey = task.scheduledDate as string;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:cadence-${task.id}@cadence.local`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART:${formatIcsLocalDateTime(dateKey, start)}`);
    lines.push(`DTEND:${formatIcsLocalDateTime(dateKey, end)}`);
    lines.push(`SUMMARY:${escapeIcsText(task.title)}`);
    if (task.notes) {
      lines.push(`DESCRIPTION:${escapeIcsText(task.notes)}`);
    }
    if (task.reminderMinutesBefore !== null) {
      const lead = task.reminderMinutesBefore;
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push(`DESCRIPTION:${escapeIcsText(task.title)}`);
      lines.push(`TRIGGER:-PT${lead}M`);
      lines.push('END:VALARM');
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadIcsFile(tasks: Task[], filename = 'cadence-schedule.ics'): void {
  const content = generateIcsForTasks(tasks);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
