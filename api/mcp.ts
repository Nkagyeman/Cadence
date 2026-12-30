import { Temporal } from 'temporal-polyfill';
import { calculateDailyEnergy } from '../src/lib/schedule/energy.js';
import { parseQuickAdd } from '../src/lib/schedule/quick-parse.js';
import { expandOccurrences } from '../src/lib/schedule/recurrence.js';
import { findFreeGaps, getDayBoundsUtc } from '../src/lib/schedule/timeline-math.js';
import { getAdminClientOrNull, type AdminSupabaseClient } from './_lib/admin.js';
import { dispatchMcpJsonRpc, type McpToolExecutor } from './_lib/mcp-rpc.js';
import { mapDbTaskRowsToScheduledItems } from './_lib/task-mapper.js';
import {
  extractBearerToken,
  lookupActiveIntegrationToken,
  safeEqual,
} from './_lib/tokens.js';

function minutesToHHMM(mins: number): string {
  const safe = Math.max(0, Math.min(1439, Math.round(mins)));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

async function resolveMcpUserId(
  request: Request,
  admin: AdminSupabaseClient
): Promise<string | null> {
  const token = extractBearerToken(request);
  if (!token) return null;

  const envApiToken = process.env.CADENCE_API_TOKEN;
  const envOwnerId = process.env.CADENCE_OWNER_USER_ID;
  if (envApiToken && envOwnerId && safeEqual(token, envApiToken)) {
    return envOwnerId;
  }

  const record = await lookupActiveIntegrationToken(
    admin,
    token,
    'shortcut_ingest'
  );
  return record?.user_id ?? null;
}

function buildExecutor(
  admin: AdminSupabaseClient,
  userId: string
): McpToolExecutor {
  return {
    async getDaySchedule({ date, timezone }) {
      const [{ data: profile }, { data: energyRow }, { data: taskRows }] =
        await Promise.all([
          admin.from('profiles').select('timezone').eq('id', userId).maybeSingle(),
          admin
            .from('energy_settings')
            .select('enabled, daily_limit, warning_ratio, weekday_overrides')
            .eq('user_id', userId)
            .maybeSingle(),
          admin.from('tasks').select('*').eq('user_id', userId),
        ]);

      const tz = timezone || profile?.timezone || 'UTC';
      const targetDate =
        date || Temporal.Now.instant().toZonedDateTimeISO(tz).toPlainDate().toString();
      const bounds = getDayBoundsUtc(targetDate, tz);
      const scheduledItems = mapDbTaskRowsToScheduledItems(taskRows ?? [], tz);
      const occurrences = expandOccurrences(
        scheduledItems,
        bounds.startAt,
        bounds.endAt,
        tz
      );

      const timedBlocks = occurrences.filter((o) => !o.isAllDay);
      const freeGaps = findFreeGaps(
        timedBlocks.map((o) => ({
          id: o.instanceId,
          startAt: o.startAt,
          endAt: o.endAt,
        })),
        bounds.startAt,
        bounds.endAt,
        15
      );

      const weekday = Temporal.PlainDate.from(targetDate).dayOfWeek % 7;
      const energy = calculateDailyEnergy(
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
        weekday
      );

      return {
        date: targetDate,
        timezone: tz,
        occurrences: occurrences.map((o) => ({
          id: o.sourceId,
          seriesId: o.seriesId,
          occurrenceKey: o.occurrenceKey,
          title: o.title,
          completed: o.completed,
          isAllDay: o.isAllDay,
          startAt: o.startAt,
          endAt: o.endAt,
          durationMinutes: o.durationMinutes,
          energyLevel: o.energyLevel,
          colorToken: o.colorToken,
        })),
        freeGaps: freeGaps.map((g) => ({
          startAt: g.startAt,
          endAt: g.endAt,
          durationMinutes: g.durationMinutes,
        })),
        energy: {
          usedPoints: energy.usedPoints,
          dailyLimit: energy.dailyLimit,
          remainingPoints: energy.remainingPoints,
          status: energy.status,
        },
      };
    },

    async getInboxTasks({ limit = 25 }) {
      const { data, error } = await admin
        .from('tasks')
        .select(
          'id, title, notes, duration_minutes, priority, energy_level, icon_key, color_token, created_at'
        )
        .eq('user_id', userId)
        .eq('completed', false)
        .eq('is_cancelled', false)
        .eq('is_all_day', false)
        .is('scheduled_date', null)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) {
        throw new Error('Failed to fetch Inbox tasks');
      }
      return { tasks: data ?? [] };
    },

    async createTask({ input, schedule }) {
      const { data: profile } = await admin
        .from('profiles')
        .select('timezone')
        .eq('id', userId)
        .maybeSingle();

      const tz = profile?.timezone || 'UTC';
      const baseDate = Temporal.Now.instant()
        .toZonedDateTimeISO(tz)
        .toPlainDate()
        .toString();

      const parsed = parseQuickAdd(input, { baseDate, timezone: tz });
      const durationMinutes = Math.max(
        15,
        Math.min(720, parsed.durationMinutes ?? 30)
      );
      const shouldSchedule =
        schedule ?? (parsed.startTime !== null || parsed.isAllDay || parsed.date !== null);

      const scheduledDate = shouldSchedule ? parsed.date ?? baseDate : null;
      const startMinutes =
        shouldSchedule && !parsed.isAllDay ? parsed.startTime ?? 9 * 60 : parsed.isAllDay ? 0 : null;

      let startAt: string | null = null;
      let endAt: string | null = null;
      let dtstartLocal: string | null = null;

      if (scheduledDate) {
        const hhmm = parsed.isAllDay ? '00:00' : minutesToHHMM(startMinutes ?? 540);
        dtstartLocal = `${scheduledDate}T${hhmm}:00`;
        const zdt = Temporal.PlainDateTime.from(dtstartLocal).toZonedDateTime(tz);
        startAt = zdt.toInstant().toString();
        endAt = zdt
          .toInstant()
          .add({ minutes: parsed.isAllDay ? 1440 : durationMinutes })
          .toString();
      }

      const categoryMap: Record<string, string> = {
        sky: 'work',
        indigo: 'deep',
        mint: 'health',
        amber: 'errands',
        lavender: 'personal',
        coral: 'work',
      };

      const { data, error } = await admin
        .from('tasks')
        .insert({
          user_id: userId,
          title: parsed.cleanTitle || input.slice(0, 120),
          completed: false,
          priority: parsed.colorToken === 'coral' ? 'high' : 'normal',
          category: categoryMap[parsed.colorToken] ?? 'work',
          scheduled_date: scheduledDate,
          start_minutes: startMinutes,
          duration_minutes: durationMinutes,
          start_at: startAt,
          end_at: endAt,
          dtstart_local: dtstartLocal,
          timezone: tz,
          rrule: parsed.rrule,
          is_all_day: Boolean(shouldSchedule && parsed.isAllDay),
          energy_level: parsed.energyLevel ?? 0,
          icon_key: parsed.iconKey,
          color_token: parsed.colorToken,
          notification_offsets: parsed.notificationOffsets,
        })
        .select('id, title, scheduled_date, start_minutes, duration_minutes, color_token')
        .single();

      if (error || !data) {
        throw new Error('Failed to create task');
      }

      return { created: data };
    },

    async completeTask({ id, occurrenceKey, date }) {
      const { data: existing, error } = await admin
        .from('tasks')
        .select('*')
        .eq('id', id)
        .eq('user_id', userId)
        .maybeSingle();

      if (error || !existing) {
        throw new Error('Task not found');
      }

      const nowIso = new Date().toISOString();

      if (existing.rrule && (occurrenceKey || date)) {
        const key =
          occurrenceKey ||
          (existing.is_all_day
            ? date!
            : `${date}T${minutesToHHMM(existing.start_minutes ?? 540)}`);

        const { data: exc, error: excErr } = await admin
          .from('tasks')
          .upsert(
            {
              user_id: userId,
              series_id: existing.id,
              occurrence_key: key,
              is_exception: true,
              is_cancelled: false,
              title: existing.title,
              notes: existing.notes,
              completed: true,
              completed_at: nowIso,
              priority: existing.priority,
              category: existing.category,
              scheduled_date: date ?? key.slice(0, 10),
              start_minutes: existing.start_minutes,
              duration_minutes: existing.duration_minutes,
              timezone: existing.timezone,
              energy_level: existing.energy_level,
              icon_key: existing.icon_key,
              color_token: existing.color_token,
            },
            { onConflict: 'user_id,series_id,occurrence_key' }
          )
          .select('id, series_id, occurrence_key, completed, completed_at')
          .single();

        if (excErr || !exc) {
          throw new Error('Failed to complete recurring occurrence');
        }
        return { completed: exc };
      }

      const { data: updated, error: updErr } = await admin
        .from('tasks')
        .update({ completed: true, completed_at: nowIso })
        .eq('id', id)
        .eq('user_id', userId)
        .select('id, title, completed, completed_at')
        .single();

      if (updErr || !updated) {
        throw new Error('Failed to complete task');
      }
      return { completed: updated };
    },
  };
}

export async function POST(request: Request): Promise<Response> {
  const admin = getAdminClientOrNull();
  if (!admin) {
    return Response.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32002, message: 'Supabase service role is not configured' },
      },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' },
      },
      { status: 400 }
    );
  }

  const reqId =
    body && typeof body === 'object' && !Array.isArray(body)
      ? ((body as { id?: string | number | null }).id ?? null)
      : null;

  const userId = await resolveMcpUserId(request, admin);
  if (!userId) {
    return Response.json(
      {
        jsonrpc: '2.0',
        id: reqId,
        error: { code: -32001, message: 'Unauthorized bearer token' },
      },
      { status: 401 }
    );
  }

  const executor = buildExecutor(admin, userId);
  const result = await dispatchMcpJsonRpc(body, executor);
  if (result.status === 204 || result.body === null) {
    return new Response(null, { status: 204 });
  }
  return Response.json(result.body, { status: result.status });
}
