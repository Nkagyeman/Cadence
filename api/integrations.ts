import * as googleCallback from './_lib/routes/google-callback.js';
import * as googleConnect from './_lib/routes/google-connect.js';
import * as googleDisconnect from './_lib/routes/google-disconnect.js';
import * as googleSync from './_lib/routes/google-sync.js';
import * as googleWebhook from './_lib/routes/google-webhook.js';
import * as icsRoute from './_lib/routes/integrations-ics.js';
import * as tokensRoute from './_lib/routes/integrations-tokens.js';

function resolveRoute(request: Request): {
  group: string;
  action: string;
} {
  const url = new URL(request.url);
  const qpRoute = url.searchParams.get('route');
  const qpAction = url.searchParams.get('action') || '';
  if (qpRoute) {
    return { group: qpRoute, action: qpAction };
  }

  const parts = url.pathname.split('/').filter(Boolean);
  // Expect /api/integrations/<group>/<action?>
  const idx = parts.indexOf('integrations');
  const group = idx >= 0 ? (parts[idx + 1] ?? '') : '';
  const action = idx >= 0 ? (parts[idx + 2] ?? '') : '';
  return { group, action };
}

export async function GET(request: Request): Promise<Response> {
  const { group, action } = resolveRoute(request);
  if (group === 'tokens') return tokensRoute.GET(request);
  if (group === 'ics') return icsRoute.GET(request);
  if (group === 'google') {
    if (action === 'connect') return googleConnect.GET(request);
    if (action === 'callback') return googleCallback.GET(request);
    if (action === 'sync') return googleSync.GET(request);
  }
  return Response.json({ error: 'Not found' }, { status: 404 });
}

export async function POST(request: Request): Promise<Response> {
  const { group, action } = resolveRoute(request);
  if (group === 'tokens') return tokensRoute.POST(request);
  if (group === 'google') {
    if (action === 'sync') return googleSync.POST(request);
    if (action === 'webhook') return googleWebhook.POST(request);
    if (action === 'disconnect') return googleDisconnect.POST(request);
  }
  return Response.json({ error: 'Not found' }, { status: 404 });
}

export async function PATCH(request: Request): Promise<Response> {
  const { group, action } = resolveRoute(request);
  if (group === 'google' && action === 'sync') {
    return googleSync.PATCH(request);
  }
  return Response.json({ error: 'Not found' }, { status: 404 });
}

export async function DELETE(request: Request): Promise<Response> {
  const { group } = resolveRoute(request);
  if (group === 'tokens') return tokensRoute.DELETE(request);
  return Response.json({ error: 'Not found' }, { status: 404 });
}
