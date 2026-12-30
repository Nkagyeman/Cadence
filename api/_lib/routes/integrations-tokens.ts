import {
  getIntegrationCapabilities,
  resolveAppUrl,
} from '../../../src/lib/integrations/env.js';
import { getAdminClientOrNull, verifyAuthenticatedUser } from '../admin.js';
import {
  generateIntegrationToken,
  hashIntegrationToken,
  type IntegrationTokenKind,
} from '../tokens.js';

export async function GET(request: Request): Promise<Response> {
  const origin = new URL(request.url).origin;
  const capabilities = getIntegrationCapabilities(origin);
  const admin = getAdminClientOrNull();
  if (!admin) {
    return Response.json(
      { status: 'not_configured', capabilities, tokens: [] },
      { status: 200 }
    );
  }

  const user = await verifyAuthenticatedUser(request);
  if (!user) {
    return Response.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { data, error } = await admin
    .from('integration_tokens')
    .select('id, kind, label, last_used_at, created_at, revoked_at')
    .eq('user_id', user.userId)
    .order('created_at', { ascending: false });

  if (error) {
    return Response.json({ error: 'Failed to load tokens' }, { status: 500 });
  }

  return Response.json({ status: 'ok', capabilities, tokens: data ?? [] });
}

export async function POST(request: Request): Promise<Response> {
  const admin = getAdminClientOrNull();
  if (!admin) {
    return Response.json(
      { error: 'Supabase service role is not configured' },
      { status: 503 }
    );
  }

  const user = await verifyAuthenticatedUser(request);
  if (!user) {
    return Response.json({ error: 'Authentication required' }, { status: 401 });
  }

  let body: { kind?: IntegrationTokenKind; label?: string; rotate?: boolean };
  try {
    body = (await request.json()) as {
      kind?: IntegrationTokenKind;
      label?: string;
      rotate?: boolean;
    };
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const kind = body.kind;
  if (kind !== 'ics_feed' && kind !== 'shortcut_ingest') {
    return Response.json({ error: 'Invalid token kind' }, { status: 400 });
  }

  if (body.rotate) {
    await admin
      .from('integration_tokens')
      .update({ revoked_at: new Date().toISOString() })
      .eq('user_id', user.userId)
      .eq('kind', kind)
      .is('revoked_at', null);
  }

  const plaintextToken = generateIntegrationToken();
  const tokenHash = hashIntegrationToken(plaintextToken);
  const label =
    body.label?.trim().slice(0, 80) ||
    (kind === 'ics_feed' ? 'Apple Calendar Feed' : 'iOS Shortcuts Bridge');

  const { data, error } = await admin
    .from('integration_tokens')
    .insert({
      user_id: user.userId,
      kind,
      label,
      token_hash: tokenHash,
    })
    .select('id, kind, label, created_at')
    .single();

  if (error || !data) {
    return Response.json({ error: 'Could not create token' }, { status: 500 });
  }

  const appUrl = resolveAppUrl(new URL(request.url).origin);
  const httpsUrl =
    kind === 'ics_feed'
      ? `${appUrl}/api/integrations/ics/${plaintextToken}`
      : `${appUrl}/api/ingest/shortcut`;
  const webcalUrl =
    kind === 'ics_feed'
      ? httpsUrl.replace(/^https?:\/\//i, 'webcal://')
      : undefined;

  return Response.json({
    tokenRecord: data,
    token: plaintextToken,
    httpsUrl,
    webcalUrl,
  });
}

export async function DELETE(request: Request): Promise<Response> {
  const admin = getAdminClientOrNull();
  if (!admin) {
    return Response.json(
      { error: 'Supabase service role is not configured' },
      { status: 503 }
    );
  }

  const user = await verifyAuthenticatedUser(request);
  if (!user) {
    return Response.json({ error: 'Authentication required' }, { status: 401 });
  }

  const url = new URL(request.url);
  let tokenId = url.searchParams.get('id');
  if (!tokenId) {
    try {
      const body = (await request.json()) as { id?: string };
      tokenId = body.id ?? null;
    } catch {
      tokenId = null;
    }
  }

  if (!tokenId) {
    return Response.json({ error: 'Token id required' }, { status: 400 });
  }

  const { error } = await admin
    .from('integration_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', tokenId)
    .eq('user_id', user.userId);

  if (error) {
    return Response.json({ error: 'Failed to revoke token' }, { status: 500 });
  }

  return Response.json({ revoked: true, id: tokenId });
}
