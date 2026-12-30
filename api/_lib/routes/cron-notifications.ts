import { createRequire } from 'node:module';
import { Temporal } from 'temporal-polyfill';
import type webpushTypes from 'web-push';
import { getIntegrationCapabilities } from '../../../src/lib/integrations/env.js';
import { findDueNotifications } from '../../../src/lib/push/due-notifications.js';
import { expandOccurrences } from '../../../src/lib/schedule/recurrence.js';
import { getAdminClientOrNull } from '../admin.js';
import { mapDbTaskRowsToScheduledItems } from '../task-mapper.js';
import { extractBearerToken, safeEqual } from '../tokens.js';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof webpushTypes;

/**
 * External 1-minute scheduler target: POST /api/cron/notifications
 * (Authorization: Bearer <CRON_SECRET>). Ready for cron-job.org or Supabase pg_cron + pg_net.
 */
async function handleNotificationsCron(request: Request): Promise<Response> {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return Response.json({ error: 'CRON_SECRET not configured' }, { status: 503 });
  }

  const bearer = extractBearerToken(request);
  if (!bearer || !safeEqual(bearer, cronSecret)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const caps = getIntegrationCapabilities(new URL(request.url).origin);
  const admin = getAdminClientOrNull();
  if (!admin || !caps.webPushVapid) {
    return Response.json({ status: 'not_configured', checkedUsers: 0, sent: 0, pruned: 0, errors: 0 });
  }

  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT!,
    (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY)!,
    process.env.VAPID_PRIVATE_KEY!
  );

  const { data: subs } = await admin
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth');

  if (!subs || subs.length === 0) {
    return Response.json({ checkedUsers: 0, sent: 0, pruned: 0, errors: 0 });
  }

  const subsByUser = new Map<string, typeof subs>();
  for (const s of subs) {
    const list = subsByUser.get(s.user_id) ?? [];
    list.push(s);
    subsByUser.set(s.user_id, list);
  }

  const nowInstant = Temporal.Now.instant();
  const rangeStart = nowInstant.subtract({ hours: 24 }).toString();
  const rangeEnd = nowInstant.add({ hours: 48 }).toString();

  let sent = 0;
  let pruned = 0;
  let errors = 0;

  for (const [userId, userSubs] of subsByUser.entries()) {
    const [{ data: profile }, { data: taskRows }] = await Promise.all([
      admin.from('profiles').select('timezone').eq('id', userId).maybeSingle(),
      admin.from('tasks').select('*').eq('user_id', userId),
    ]);

    const tz = profile?.timezone || 'UTC';
    const items = mapDbTaskRowsToScheduledItems(taskRows ?? [], tz);
    const occurrences = expandOccurrences(items, rangeStart, rangeEnd, tz);
    const due = findDueNotifications(occurrences, nowInstant.toString(), 90);

    for (const item of due) {
      const payloadStr = JSON.stringify({
        title: item.title,
        body: item.body,
        tag: item.tag,
        url: item.url,
      });

      for (const sub of userSubs) {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payloadStr
          );
          sent += 1;
        } catch (err: unknown) {
          const statusCode = (err as { statusCode?: number }).statusCode;
          if (statusCode === 404 || statusCode === 410) {
            await admin.from('push_subscriptions').delete().eq('id', sub.id);
            pruned += 1;
          } else {
            errors += 1;
          }
        }
      }
    }
  }

  return Response.json({
    checkedUsers: subsByUser.size,
    sent,
    pruned,
    errors,
  });
}

export async function GET(request: Request): Promise<Response> {
  return handleNotificationsCron(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleNotificationsCron(request);
}
