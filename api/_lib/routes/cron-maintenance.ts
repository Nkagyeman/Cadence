import { getIntegrationCapabilities } from '../../../src/lib/integrations/env.js';
import { getAdminClientOrNull } from '../admin.js';
import { renewExpiringWatchChannels } from '../google-sync-server.js';
import { extractBearerToken, safeEqual } from '../tokens.js';

async function handleMaintenance(request: Request): Promise<Response> {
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
  if (!admin || !caps.googleOAuth || !caps.encryptionKey) {
    return Response.json({ status: 'skipped_google_not_configured', renewed: 0, skipped: 0 });
  }

  const result = await renewExpiringWatchChannels(admin);
  return Response.json({ status: 'ok', ...result });
}

export async function GET(request: Request): Promise<Response> {
  return handleMaintenance(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleMaintenance(request);
}
