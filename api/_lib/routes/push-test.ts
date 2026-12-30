import { createRequire } from 'node:module';
import type webpushTypes from 'web-push';
import { getIntegrationCapabilities } from '../../../src/lib/integrations/env.js';
import { getAdminClientOrNull, verifyAuthenticatedUser } from '../admin.js';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof webpushTypes;

export async function POST(request: Request): Promise<Response> {
  const caps = getIntegrationCapabilities(new URL(request.url).origin);
  const admin = getAdminClientOrNull();

  if (!caps.webPushVapid || !admin) {
    return Response.json({ status: 'not_configured' }, { status: 200 });
  }

  const user = await verifyAuthenticatedUser(request);
  if (!user) {
    return Response.json({ error: 'Authentication required' }, { status: 401 });
  }

  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT!,
    (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY)!,
    process.env.VAPID_PRIVATE_KEY!
  );

  const { data: subs } = await admin
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('user_id', user.userId);

  let sent = 0;
  let pruned = 0;

  for (const sub of subs ?? []) {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        JSON.stringify({
          title: 'Cadence alerts are live',
          body: 'Push notifications are active for this device.',
          tag: `cadence-test-${Date.now()}`,
          url: '/settings',
        })
      );
      sent += 1;
    } catch (err: unknown) {
      const statusCode = (err as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await admin.from('push_subscriptions').delete().eq('id', sub.id);
        pruned += 1;
      }
    }
  }

  return Response.json({ sent, pruned });
}
