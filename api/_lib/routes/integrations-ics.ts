import { Temporal } from 'temporal-polyfill';
import { buildIcsFeed } from '../../../src/lib/integrations/ics.js';
import { expandOccurrences } from '../../../src/lib/schedule/recurrence.js';
import { getAdminClientOrNull } from '../admin.js';
import { mapDbTaskRowsToScheduledItems } from '../task-mapper.js';
import { lookupActiveIntegrationToken } from '../tokens.js';

function extractTokenFromUrl(request: Request): string {
  const url = new URL(request.url);
  const qp = url.searchParams.get('token');
  if (qp) return decodeURIComponent(qp.replace(/\.ics$/i, ''));
  const parts = url.pathname.split('/').filter(Boolean);
  const last = parts[parts.length - 1] ?? '';
  return decodeURIComponent(last.replace(/\.ics$/i, ''));
}

export async function GET(request: Request): Promise<Response> {
  const admin = getAdminClientOrNull();
  if (!admin) {
    return new Response(
      'Private .ics subscription feed requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
      { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
    );
  }

  const rawToken = extractTokenFromUrl(request);
  const tokenRecord = await lookupActiveIntegrationToken(admin, rawToken, 'ics_feed');
  if (!tokenRecord) {
    return new Response('Feed not found', { status: 404 });
  }

  const { data: profile } = await admin
    .from('profiles')
    .select('timezone')
    .eq('id', tokenRecord.user_id)
    .maybeSingle();

  const timezone = profile?.timezone || 'UTC';

  const { data: taskRows, error } = await admin
    .from('tasks')
    .select('*')
    .eq('user_id', tokenRecord.user_id);

  if (error) {
    return new Response('Unable to load calendar feed', { status: 500 });
  }

  const now = Temporal.Now.instant();
  const rangeStart = now.subtract({ hours: 24 * 14 }).toString();
  const rangeEnd = now.add({ hours: 24 * 90 }).toString();

  const scheduledItems = mapDbTaskRowsToScheduledItems(taskRows ?? [], timezone);
  const occurrences = expandOccurrences(
    scheduledItems,
    rangeStart,
    rangeEnd,
    timezone
  );

  const icsBody = buildIcsFeed({
    calendarName: 'Cadence',
    timezone,
    occurrences,
    nowIso: now.toString(),
  });

  return new Response(icsBody, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Cache-Control': 'private, max-age=300',
      'Content-Disposition': 'inline; filename="cadence.ics"',
    },
  });
}
