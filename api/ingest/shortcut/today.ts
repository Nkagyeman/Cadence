import { Temporal } from 'temporal-polyfill';
import { calculateDailyEnergy } from '../../../src/lib/schedule/energy';
import { expandOccurrences } from '../../../src/lib/schedule/recurrence';
import { getDayBoundsUtc } from '../../../src/lib/schedule/timeline-math';
import { getAdminClientOrNull } from '../../_lib/admin';
import { mapDbTaskRowsToScheduledItems } from '../../_lib/task-mapper';
import {
  extractBearerToken,
  lookupActiveIntegrationToken,
} from '../../_lib/tokens';

function toHHMMInZone(instantIso: string, timezone: string): string {
  const zdt = Temporal.Instant.from(instantIso).toZonedDateTimeISO(timezone);
  return `${String(zdt.hour).padStart(2, '0')}:${String(zdt.minute).padStart(2, '0')}`;
}

export async function GET(request: Request): Promise<Response> {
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

  const tokenRecord = await lookupActiveIntegrationToken(
    admin,
    rawToken,
    'shortcut_ingest'
  );
  if (!tokenRecord) {
    return Response.json({ error: 'Invalid or revoked token' }, { status: 401 });
  }

  const [{ data: profile }, { data: energyRow }, { data: taskRows }] =
    await Promise.all([
      admin
        .from('profiles')
        .select('timezone')
        .eq('id', tokenRecord.user_id)
        .maybeSingle(),
      admin
        .from('energy_settings')
        .select('enabled, daily_limit, warning_ratio, weekday_overrides')
        .eq('user_id', tokenRecord.user_id)
        .maybeSingle(),
      admin.from('tasks').select('*').eq('user_id', tokenRecord.user_id),
    ]);

  const timezone = profile?.timezone || 'UTC';
  const nowInstant = Temporal.Now.instant();
  const nowMs = nowInstant.epochMilliseconds;
  const todayZdt = nowInstant.toZonedDateTimeISO(timezone);
  const dateKey = todayZdt.toPlainDate().toString();
  const bounds = getDayBoundsUtc(dateKey, timezone);

  const scheduledItems = mapDbTaskRowsToScheduledItems(taskRows ?? [], timezone);
  const occurrences = expandOccurrences(
    scheduledItems,
    bounds.startAt,
    bounds.endAt,
    timezone
  );

  const timedBlocks = occurrences.filter((o) => !o.isAllDay);
  const currentOcc =
    timedBlocks.find((o) => !o.completed && o.startMs <= nowMs && o.endMs > nowMs) ??
    null;
  const nextOcc =
    timedBlocks.find((o) => !o.completed && o.startMs > nowMs) ?? null;

  const energySummary = calculateDailyEnergy(
    occurrences.map((o) => ({
      id: o.instanceId,
      startAt: o.startAt,
      endAt: o.endAt,
      durationMinutes: o.durationMinutes,
      isAllDay: o.isAllDay,
      energyLevel: o.energyLevel,
      energyPointsOverride: o.energyPointsOverride,
    })),
    energyRow
      ? {
          enabled: energyRow.enabled,
          dailyLimit: energyRow.daily_limit,
          warningRatio: Number(energyRow.warning_ratio),
          weekdayOverrides:
            (energyRow.weekday_overrides as Record<string, number>) ?? {},
        }
      : {},
    todayZdt.dayOfWeek % 7
  );

  const formatSummaryBlock = (occ: (typeof timedBlocks)[number] | null) =>
    occ
      ? {
          title: occ.title,
          startTime: toHHMMInZone(occ.startAt, timezone),
          endTime: toHHMMInZone(occ.endAt, timezone),
          durationMinutes: occ.durationMinutes,
          isCompleted: occ.completed,
        }
      : null;

  return Response.json({
    date: dateKey,
    timezone,
    currentBlock: formatSummaryBlock(currentOcc),
    nextBlock: formatSummaryBlock(nextOcc),
    energy: {
      used: energySummary.usedPoints,
      limit: energySummary.dailyLimit,
      status: energySummary.status,
    },
    remainingCount: timedBlocks.filter((o) => !o.completed).length,
    blocks: timedBlocks.map((o) => ({
      title: o.title,
      startTime: toHHMMInZone(o.startAt, timezone),
      endTime: toHHMMInZone(o.endAt, timezone),
      durationMinutes: o.durationMinutes,
      isCompleted: o.completed,
    })),
  });
}
