import { Temporal } from 'temporal-polyfill';
import type { ExpandedOccurrence } from '../schedule/types.js';

export interface BuildIcsFeedOptions {
  calendarName: string;
  timezone: string;
  occurrences: ExpandedOccurrence[];
  nowIso?: string;
}

const CRLF = '\r\n';
const encoder = new TextEncoder();

export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Folds an RFC 5545 content line at 75 UTF-8 octets without splitting
 * multi-byte UTF-8 codepoints (including surrogate-pair emojis) mid-sequence.
 */
export function foldIcsLine(line: string): string {
  if (encoder.encode(line).length <= 75) {
    return line;
  }

  const out: string[] = [];
  let current = '';
  let currentBytes = 0;
  let maxBytes = 75;

  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    if (currentBytes + chBytes > maxBytes) {
      out.push(current);
      current = ` ${ch}`;
      currentBytes = 1 + chBytes;
      maxBytes = 75;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }

  if (current) {
    out.push(current);
  }
  return out.join(CRLF);
}

function formatUtcStamp(instantIso: string): string {
  const zdt = Temporal.Instant.from(instantIso).toZonedDateTimeISO('UTC');
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${zdt.year}${pad(zdt.month)}${pad(zdt.day)}T${pad(zdt.hour)}${pad(zdt.minute)}${pad(zdt.second)}Z`;
}

function formatCompactDate(dateStr: string): string {
  return dateStr.replace(/-/g, '');
}

function addOneDayCompact(dateStr: string): string {
  const next = Temporal.PlainDate.from(dateStr).add({ days: 1 }).toString();
  return formatCompactDate(next);
}

function sanitizeUidToken(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, '-');
}

/**
 * Pure RFC 5545 iCalendar generator driven by Turn 2 ExpandedOccurrence rows.
 */
export function buildIcsFeed(options: BuildIcsFeedOptions): string {
  const dtStamp = formatUtcStamp(options.nowIso ?? new Date().toISOString());

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Cadence//Planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(options.calendarName || 'Cadence')}`,
    `X-WR-TIMEZONE:${escapeIcsText(options.timezone || 'UTC')}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];

  for (const occ of options.occurrences) {
    if (!occ.startAt || !occ.endAt) continue;

    const baseId = occ.seriesId ?? occ.sourceId;
    const occPart = occ.occurrenceKey ?? occ.startAt;
    const uid = `${sanitizeUidToken(baseId)}-${sanitizeUidToken(occPart)}@cadence.app`;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${dtStamp}`);

    if (occ.isAllDay) {
      const dateStr = occ.localStart.slice(0, 10);
      lines.push(`DTSTART;VALUE=DATE:${formatCompactDate(dateStr)}`);
      lines.push(`DTEND;VALUE=DATE:${addOneDayCompact(dateStr)}`);
    } else {
      lines.push(`DTSTART:${formatUtcStamp(occ.startAt)}`);
      lines.push(`DTEND:${formatUtcStamp(occ.endAt)}`);
    }

    lines.push(`SUMMARY:${escapeIcsText(occ.title)}`);

    const descParts: string[] = [];
    if (occ.notes) descParts.push(occ.notes);
    if (occ.subtasks.length > 0) {
      const done = occ.subtasks.filter((s) => s.completed).length;
      descParts.push(`Subtasks: ${done}/${occ.subtasks.length}`);
    }
    if (descParts.length > 0) {
      lines.push(`DESCRIPTION:${escapeIcsText(descParts.join('\n\n'))}`);
    }

    lines.push(`STATUS:${occ.completed ? 'COMPLETED' : 'CONFIRMED'}`);

    for (const offset of occ.notificationOffsets) {
      const safeMin = Math.max(0, Math.min(1440, Math.round(offset)));
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push(`DESCRIPTION:${escapeIcsText(occ.title)}`);
      lines.push(safeMin === 0 ? 'TRIGGER:PT0S' : `TRIGGER:-PT${safeMin}M`);
      lines.push('END:VALARM');
    }

    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');

  return lines.map(foldIcsLine).join(CRLF) + CRLF;
}
