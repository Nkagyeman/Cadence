import type { ScheduledItem } from '../../src/lib/schedule/types.js';
import type { Database } from '../../src/lib/supabase/database.types.js';

type TaskRow = Database['public']['Tables']['tasks']['Row'];

function parseSubtasks(raw: TaskRow['subtasks']) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is { id: string; title: string; completed: boolean } =>
      Boolean(
        x &&
          typeof x === 'object' &&
          'title' in x &&
          typeof (x as { title?: unknown }).title === 'string'
      )
    )
    .map((x, idx) => ({
      id: typeof x.id === 'string' && x.id ? x.id : `st-${idx + 1}`,
      title: x.title,
      completed: Boolean(x.completed),
    }));
}

export function mapDbTaskRowsToScheduledItems(
  rows: TaskRow[],
  fallbackTimezone = 'UTC'
): ScheduledItem[] {
  const items: ScheduledItem[] = [];

  for (const row of rows) {
    if (
      row.start_at === null &&
      row.dtstart_local === null &&
      row.start_minutes === null &&
      !row.is_all_day &&
      !row.rrule &&
      !row.is_exception
    ) {
      continue;
    }

    const tz = row.timezone || fallbackTimezone || 'UTC';
    let dtstartLocal = row.dtstart_local;
    if (!dtstartLocal && row.scheduled_date && row.start_minutes !== null) {
      const hh = String(Math.floor(row.start_minutes / 60)).padStart(2, '0');
      const mm = String(row.start_minutes % 60).padStart(2, '0');
      dtstartLocal = `${row.scheduled_date}T${hh}:${mm}:00`;
    }

    items.push({
      id: row.id,
      title: row.title,
      notes: row.notes,
      completed: row.completed,
      completedAt: row.completed_at,
      startAt: row.start_at,
      endAt: row.end_at,
      dtstartLocal,
      timezone: tz,
      durationMinutes: row.duration_minutes ?? 60,
      rrule: row.rrule,
      seriesId: row.series_id,
      occurrenceKey: row.occurrence_key,
      isException: row.is_exception,
      isCancelled: row.is_cancelled,
      isAllDay: row.is_all_day,
      energyLevel: row.energy_level,
      energyPointsOverride: row.energy_points_override,
      iconKey: row.icon_key,
      colorToken: row.color_token,
      notificationOffsets: row.notification_offsets ?? [],
      subtasks: parseSubtasks(row.subtasks),
    });
  }

  return items;
}
