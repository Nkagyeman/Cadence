import { getIntegrationCapabilities } from '../../../src/lib/integrations/env';
import type { Database } from '../../../src/lib/supabase/database.types';
import { getAdminClientOrNull, verifyAuthenticatedUser } from '../../_lib/admin';
import { syncGoogleConnection } from '../../_lib/google-sync-server';

export async function GET(request: Request): Promise<Response> {
  const capabilities = getIntegrationCapabilities(new URL(request.url).origin);
  const admin = getAdminClientOrNull();
  if (!admin) {
    return Response.json({
      status: 'not_configured',
      capabilities,
      connection: null,
    });
  }

  const user = await verifyAuthenticatedUser(request);
  if (!user) {
    return Response.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { data: conn } = await admin
    .from('calendar_connections')
    .select(
      'id, provider, account_email, calendar_ids, sync_direction, last_synced_at, status, updated_at'
    )
    .eq('user_id', user.userId)
    .eq('provider', 'google')
    .maybeSingle();

  return Response.json({
    status: conn ? 'connected' : 'disconnected',
    capabilities,
    connection: conn ?? null,
  });
}

export async function POST(request: Request): Promise<Response> {
  const admin = getAdminClientOrNull();
  if (!admin) {
    return Response.json({ status: 'not_configured' }, { status: 200 });
  }

  const user = await verifyAuthenticatedUser(request);
  if (!user) {
    return Response.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { data: conn } = await admin
    .from('calendar_connections')
    .select('id')
    .eq('user_id', user.userId)
    .eq('provider', 'google')
    .maybeSingle();

  if (!conn) {
    return Response.json({ error: 'No Google connection found' }, { status: 404 });
  }

  const summary = await syncGoogleConnection(admin, conn.id);
  return Response.json(summary);
}

export async function PATCH(request: Request): Promise<Response> {
  const admin = getAdminClientOrNull();
  if (!admin) {
    return Response.json({ status: 'not_configured' }, { status: 200 });
  }

  const user = await verifyAuthenticatedUser(request);
  if (!user) {
    return Response.json({ error: 'Authentication required' }, { status: 401 });
  }

  let body: {
    calendarIds?: Array<{ id: string; summary?: string } | string>;
    syncDirection?: 'one_way' | 'two_way';
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const patch: Database['public']['Tables']['calendar_connections']['Update'] = {};
  if (Array.isArray(body.calendarIds)) {
    patch.calendar_ids = body.calendarIds as Database['public']['Tables']['calendar_connections']['Update']['calendar_ids'];
  }
  if (body.syncDirection === 'one_way' || body.syncDirection === 'two_way') {
    patch.sync_direction = body.syncDirection;
  }

  const { data, error } = await admin
    .from('calendar_connections')
    .update(patch)
    .eq('user_id', user.userId)
    .eq('provider', 'google')
    .select('*')
    .single();

  if (error || !data) {
    return Response.json({ error: 'Update failed' }, { status: 404 });
  }

  return Response.json({ connection: data });
}
