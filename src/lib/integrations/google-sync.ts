import { Temporal } from 'temporal-polyfill';
import type { Database } from '../supabase/database.types.js';

export type TaskRow = Database['public']['Tables']['tasks']['Row'];
export type TaskInsert = Database['public']['Tables']['tasks']['Insert'];

export interface GoogleCalendarEvent {
  id: string;
  etag?: string;
  status?: 'confirmed' | 'tentative' | 'cancelled';
  summary?: string;
  description?: string;
  updated?: string;
  recurrence?: string[];
  start?: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
  end?: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
  extendedProperties?: {
    private?: Record<string, string>;
  };
}

export interface MappedCadenceFromGoogle {
  title: string;
  notes: string | null;
  scheduled_date: string | null;
  start_minutes: number | null;
  start_at: string | null;
  end_at: string | null;
  dtstart_local: string | null;
  timezone: string;
  duration_minutes: number;
  is_all_day: boolean;
  is_cancelled: boolean;
  rrule: string | null;
  external_provider: 'google';
  external_calendar_id: string;
  external_event_id: string;
  external_etag: string | null;
  external_updated_at: string | null;
  // Preserved local user enrichment when updating an existing row
  energy_level: TaskRow['energy_level'];
  icon_key: string | null;
  color_token: TaskRow['color_token'];
  subtasks: TaskRow['subtasks'];
  notification_offsets: number[];
}

function extractRRuleFromGoogle(recurrence?: string[]): string | null {
  if (!Array.isArray(recurrence)) return null;
  for (const line of recurrence) {
    if (/^RRULE:/i.test(line)) {
      return line.replace(/^RRULE:/i, '').trim();
    }
  }
  return null;
}

/**
 * Pure mapper from Google Calendar v3 event to Cadence task row fields.
 * Preserves local energy, icon, color, subtasks, and notifications on updates.
 */
export function mapGoogleEventToCadence(
  event: GoogleCalendarEvent,
  existingRow: Partial<TaskRow> | null,
  defaultTimezone: string,
  calendarId: string
): MappedCadenceFromGoogle {
  const isCancelled = event.status === 'cancelled';
  const tz =
    event.start?.timeZone ||
    existingRow?.timezone ||
    defaultTimezone ||
    'UTC';

  let isAllDay = false;
  let scheduledDate: string | null = existingRow?.scheduled_date ?? null;
  let startMinutes: number | null = existingRow?.start_minutes ?? null;
  let startAt: string | null = existingRow?.start_at ?? null;
  let endAt: string | null = existingRow?.end_at ?? null;
  let dtstartLocal: string | null = existingRow?.dtstart_local ?? null;
  let durationMinutes = existingRow?.duration_minutes ?? 60;

  if (event.start?.date) {
    isAllDay = true;
    scheduledDate = event.start.date;
    startMinutes = 0;
    dtstartLocal = `${event.start.date}T00:00:00`;
    const startZdt = Temporal.PlainDate.from(event.start.date).toZonedDateTime({
      timeZone: tz,
      plainTime: '00:00:00',
    });
    startAt = startZdt.toInstant().toString();

    // Google Calendar all-day end.date is exclusive (e.g. 2026-12-30 -> 2026-12-31)
    const endDateStr = event.end?.date || Temporal.PlainDate.from(event.start.date).add({ days: 1 }).toString();
    const endZdt = Temporal.PlainDate.from(endDateStr).toZonedDateTime({
      timeZone: tz,
      plainTime: '00:00:00',
    });
    endAt = endZdt.toInstant().toString();
    const days = Math.max(
      1,
      Temporal.PlainDate.from(event.start.date).until(Temporal.PlainDate.from(endDateStr)).days
    );
    durationMinutes = Math.min(1440, days * 1440);
  } else if (event.start?.dateTime) {
    isAllDay = false;
    const startInstant = Temporal.Instant.from(event.start.dateTime);
    const startZdt = startInstant.toZonedDateTimeISO(tz);
    const endInstant = event.end?.dateTime
      ? Temporal.Instant.from(event.end.dateTime)
      : startInstant.add({ minutes: 60 });

    scheduledDate = startZdt.toPlainDate().toString();
    startMinutes = startZdt.hour * 60 + startZdt.minute;
    dtstartLocal = startZdt.toPlainDateTime().toString().slice(0, 19);
    startAt = startInstant.toString();
    endAt = endInstant.toString();
    durationMinutes = Math.max(
      15,
      Math.min(1440, Math.round((endInstant.epochMilliseconds - startInstant.epochMilliseconds) / 60000))
    );
  }

  return {
    title: event.summary?.trim() || existingRow?.title || '(No title)',
    notes: event.description !== undefined ? event.description : existingRow?.notes ?? null,
    scheduled_date: scheduledDate,
    start_minutes: startMinutes,
    start_at: startAt,
    end_at: endAt,
    dtstart_local: dtstartLocal,
    timezone: tz,
    duration_minutes: durationMinutes,
    is_all_day: isAllDay,
    is_cancelled: isCancelled,
    rrule: extractRRuleFromGoogle(event.recurrence) ?? existingRow?.rrule ?? null,
    external_provider: 'google',
    external_calendar_id: calendarId,
    external_event_id: event.id,
    external_etag: event.etag ?? null,
    external_updated_at: event.updated ?? new Date().toISOString(),
    energy_level: existingRow?.energy_level ?? 0,
    icon_key: existingRow?.icon_key ?? 'calendar',
    color_token: existingRow?.color_token ?? 'sky',
    subtasks: existingRow?.subtasks ?? [],
    notification_offsets: existingRow?.notification_offsets ?? [],
  };
}

/**
 * Maps a Cadence block row to a Google Calendar v3 event payload with private ownership marker.
 */
export function mapCadenceBlockToGoogleEvent(
  row: Pick<
    TaskRow,
    | 'id'
    | 'title'
    | 'notes'
    | 'is_all_day'
    | 'scheduled_date'
    | 'start_at'
    | 'end_at'
    | 'dtstart_local'
    | 'timezone'
    | 'duration_minutes'
    | 'rrule'
  >
): Record<string, unknown> {
  const tz = row.timezone || 'UTC';
  const base: Record<string, unknown> = {
    summary: row.title,
    description: row.notes ?? undefined,
    extendedProperties: {
      private: {
        cadenceId: row.id,
      },
    },
  };

  if (row.rrule) {
    base.recurrence = [`RRULE:${row.rrule.replace(/^RRULE:/i, '')}`];
  }

  if (row.is_all_day) {
    const startDate =
      row.scheduled_date ||
      row.dtstart_local?.slice(0, 10) ||
      new Date().toISOString().slice(0, 10);
    const endDate = Temporal.PlainDate.from(startDate).add({ days: 1 }).toString();
    base.start = { date: startDate };
    base.end = { date: endDate };
    return base;
  }

  let startIso = row.start_at;
  let endIso = row.end_at;
  if (!startIso && row.dtstart_local) {
    const zdt = Temporal.PlainDateTime.from(row.dtstart_local.replace(' ', 'T')).toZonedDateTime(tz);
    startIso = zdt.toInstant().toString();
    endIso = zdt.toInstant().add({ minutes: row.duration_minutes ?? 60 }).toString();
  }
  if (!endIso && startIso) {
    endIso = Temporal.Instant.from(startIso)
      .add({ minutes: row.duration_minutes ?? 60 })
      .toString();
  }

  base.start = { dateTime: startIso, timeZone: tz };
  base.end = { dateTime: endIso, timeZone: tz };
  return base;
}

/**
 * Echo-loop guard for two-way Google Calendar sync:
 * Never push unscheduled Inbox tasks, apple_ics imports, or Google-originated imports.
 */
export function shouldPushToGoogle(
  row: Pick<
    TaskRow,
    'scheduled_date' | 'start_minutes' | 'start_at' | 'is_all_day' | 'external_provider' | 'external_event_id'
  > & { originatedInCadence?: boolean },
  syncDirection: 'one_way' | 'two_way'
): boolean {
  if (syncDirection !== 'two_way') return false;
  const isScheduled =
    row.is_all_day ||
    row.start_at !== null ||
    (row.scheduled_date !== null && row.start_minutes !== null);
  if (!isScheduled) return false;

  if (row.external_provider === 'apple_ics') return false;
  if (row.external_provider === 'google' && !row.originatedInCadence) {
    return false;
  }
  return true;
}

/**
 * Deterministic last-write-wins timestamp conflict resolution.
 */
export function resolveSyncConflict(
  localUpdatedAt: string | null | undefined,
  remoteUpdatedAt: string | null | undefined
): 'local' | 'remote' {
  const localMs = localUpdatedAt ? Date.parse(localUpdatedAt) : 0;
  const remoteMs = remoteUpdatedAt ? Date.parse(remoteUpdatedAt) : 0;
  if (!Number.isFinite(localMs) && !Number.isFinite(remoteMs)) return 'remote';
  if (!Number.isFinite(remoteMs)) return 'local';
  if (!Number.isFinite(localMs)) return 'remote';
  return localMs > remoteMs ? 'local' : 'remote';
}
