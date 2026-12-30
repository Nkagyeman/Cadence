import { getAdminClientOrNull } from '../../_lib/admin';
import {
  computeWebhookChannelToken,
  syncGoogleConnection,
} from '../../_lib/google-sync-server';
import { safeEqual } from '../../_lib/tokens';

export async function POST(request: Request): Promise<Response> {
  const admin = getAdminClientOrNull();
  if (!admin) {
    return new Response('Not configured', { status: 503 });
  }

  const channelId = request.headers.get('x-goog-channel-id');
  const channelToken = request.headers.get('x-goog-channel-token');
  const resourceState = request.headers.get('x-goog-resource-state');

  if (!channelId || !channelToken) {
    return new Response('Missing Google channel headers', { status: 400 });
  }

  try {
    const expectedToken = computeWebhookChannelToken(channelId);
    if (!safeEqual(channelToken, expectedToken)) {
      return new Response('Invalid channel token', { status: 401 });
    }
  } catch {
    return new Response('Encryption key unconfigured', { status: 503 });
  }

  const { data: conn } = await admin
    .from('calendar_connections')
    .select('id')
    .eq('webhook_channel_id', channelId)
    .maybeSingle();

  if (!conn) {
    return new Response('Unknown channel', { status: 404 });
  }

  if (resourceState === 'sync') {
    return new Response('ok', { status: 200 });
  }

  await syncGoogleConnection(admin, conn.id);
  return new Response('ok', { status: 200 });
}
