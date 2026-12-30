import { Temporal } from 'temporal-polyfill';
import { normalizeShortcutIngestItems } from '../../../src/lib/integrations/shortcut.js';
import { getAdminClientOrNull } from '../admin.js';
import {
  extractBearerToken,
  hashIntegrationToken,
  lookupActiveIntegrationToken,
} from '../tokens.js';

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_CALLS = 30;
const tokenRateBuckets = new Map<string, number[]>();

function checkShortcutRateLimit(tokenHash: string, now = Date.now()): boolean {
  const prev = tokenRateBuckets.get(tokenHash) ?? [];
  const recent = prev.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_CALLS) {
    tokenRateBuckets.set(tokenHash, recent);
    return false;
  }
  recent.push(now);
  tokenRateBuckets.set(tokenHash, recent);
  return true;
}

export async function POST(request: Request): Promise<Response> {
  const admin = getAdminClientOrNull();
  if (!admin) {
    return Response.json(
      { error: 'Supabase service role is not configured' },
      { status: 503 }
    );
  }

  const rawToken = extractBearerToken(request);
  if (!rawToken) {
    return Response.json({ error: 'Missing bearer token' }, { status: 401 });
  }

  const tokenHash = hashIntegrationToken(rawToken);
  if (!checkShortcutRateLimit(tokenHash)) {
    return Response.json({ error: 'Rate limit exceeded' }, { status: 429 });
  }

  const tokenRecord = await lookupActiveIntegrationToken(
    admin,
    rawToken,
    'shortcut_ingest'
  );
  if (!tokenRecord) {
    return Response.json({ error: 'Invalid or revoked token' }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const { data: profile } = await admin
    .from('profiles')
    .select('timezone')
    .eq('id', tokenRecord.user_id)
    .maybeSingle();

  const timezone = profile?.timezone || 'UTC';
  const baseDate = Temporal.Now.zonedDateTimeISO(timezone).toPlainDate().toString();

  const parsed = normalizeShortcutIngestItems(rawBody, { baseDate, timezone });
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  let inserted = 0;
  let skipped = 0;
  const createdItems: Array<{ id: string; title: string }> = [];

  for (const item of parsed.items) {
    if (item.externalEventId) {
      const { data: existing } = await admin
        .from('tasks')
        .select('id')
        .eq('user_id', tokenRecord.user_id)
        .eq('external_provider', 'shortcut')
        .eq('external_calendar_id', item.externalCalendarId)
        .eq('external_event_id', item.externalEventId)
        .maybeSingle();

      if (existing) {
        skipped += 1;
        continue;
      }
    }

    let startAt: string | null = null;
    let endAt: string | null = null;
    let dtstartLocal: string | null = null;

    if (item.scheduledDate && item.startTime !== null) {
      const hh = String(Math.floor(item.startTime / 60)).padStart(2, '0');
      const mm = String(item.startTime % 60).padStart(2, '0');
      dtstartLocal = `${item.scheduledDate}T${hh}:${mm}:00`;
      const zdt = Temporal.PlainDateTime.from(dtstartLocal).toZonedDateTime(timezone);
      startAt = zdt.toInstant().toString();
      endAt = zdt.toInstant().add({ minutes: item.durationMinutes }).toString();
    }

    const { data: created, error } = await admin
      .from('tasks')
      .insert({
        user_id: tokenRecord.user_id,
        title: item.title,
        notes: item.notes,
        scheduled_date: item.scheduledDate,
        start_minutes: item.startTime,
        start_at: startAt,
        end_at: endAt,
        dtstart_local: dtstartLocal,
        timezone,
        duration_minutes: item.durationMinutes,
        is_all_day: item.isAllDay,
        energy_level: item.energyLevel,
        color_token: item.colorToken,
        icon_key: item.iconKey,
        notification_offsets: item.notificationOffsets,
        external_provider: 'shortcut',
        external_calendar_id: item.externalCalendarId,
        external_event_id: item.externalEventId,
      })
      .select('id, title')
      .single();

    if (error) {
      skipped += 1;
      continue;
    }

    inserted += 1;
    if (created) createdItems.push(created);
  }

  return Response.json({ inserted, skipped, items: createdItems });
}
