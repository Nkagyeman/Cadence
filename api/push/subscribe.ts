import { getAdminClientOrNull, verifyAuthenticatedUser } from '../_lib/admin';

export async function POST(request: Request): Promise<Response> {
  const admin = getAdminClientOrNull();
  if (!admin) {
    return Response.json({ status: 'not_configured' }, { status: 200 });
  }

  const user = await verifyAuthenticatedUser(request);
  if (!user) {
    return Response.json({ error: 'Authentication required' }, { status: 401 });
  }

  let body: {
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
    userAgent?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  if (!body.endpoint || !body.keys?.p256dh || !body.keys?.auth) {
    return Response.json(
      { error: 'endpoint, keys.p256dh, and keys.auth are required' },
      { status: 400 }
    );
  }

  const { error } = await admin.from('push_subscriptions').upsert(
    {
      user_id: user.userId,
      endpoint: body.endpoint,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      user_agent: body.userAgent ?? null,
    },
    { onConflict: 'endpoint' }
  );

  if (error) {
    return Response.json({ error: 'Failed to save subscription' }, { status: 500 });
  }

  return Response.json({ subscribed: true });
}

export async function DELETE(request: Request): Promise<Response> {
  const admin = getAdminClientOrNull();
  if (!admin) {
    return Response.json({ status: 'not_configured' }, { status: 200 });
  }

  const user = await verifyAuthenticatedUser(request);
  if (!user) {
    return Response.json({ error: 'Authentication required' }, { status: 401 });
  }

  let endpoint = new URL(request.url).searchParams.get('endpoint');
  if (!endpoint) {
    try {
      const body = (await request.json()) as { endpoint?: string };
      endpoint = body.endpoint ?? null;
    } catch {
      endpoint = null;
    }
  }

  if (!endpoint) {
    return Response.json({ error: 'endpoint required' }, { status: 400 });
  }

  await admin
    .from('push_subscriptions')
    .delete()
    .eq('user_id', user.userId)
    .eq('endpoint', endpoint);

  return Response.json({ unsubscribed: true });
}
