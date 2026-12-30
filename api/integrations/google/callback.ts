import { getIntegrationCapabilities } from '../../../src/lib/integrations/env';
import { getAdminClientOrNull } from '../../_lib/admin';
import { encryptSecret } from '../../_lib/crypto';
import { syncGoogleConnection, verifyOAuthState } from '../../_lib/google-sync-server';
import { safeEqual } from '../../_lib/tokens';

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return rest.join('=');
  }
  return null;
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const caps = getIntegrationCapabilities(url.origin);
  const admin = getAdminClientOrNull();

  if (!admin || !caps.googleOAuth || !caps.encryptionKey) {
    return Response.redirect(`${caps.appUrl}/settings?google=not_configured`, 302);
  }

  const code = url.searchParams.get('code');
  const stateParam = url.searchParams.get('state');
  const cookieState = readCookie(request.headers.get('cookie'), 'cadence_gcal_state');

  if (!code || !stateParam || !cookieState || !safeEqual(stateParam, cookieState)) {
    return Response.redirect(`${caps.appUrl}/settings?google=invalid_state`, 302);
  }

  const verified = verifyOAuthState(stateParam);
  if (!verified) {
    return Response.redirect(`${caps.appUrl}/settings?google=invalid_state`, 302);
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: `${caps.appUrl}/api/integrations/google/callback`,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenRes.ok) {
      return Response.redirect(`${caps.appUrl}/settings?google=token_error`, 302);
    }

    const tokens = (await tokenRes.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };

    const [userInfoRes, calListRes] = await Promise.all([
      fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      }),
      fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      }),
    ]);

    const userInfo = userInfoRes.ok
      ? ((await userInfoRes.json()) as { email?: string })
      : {};
    const calList = calListRes.ok
      ? ((await calListRes.json()) as {
          items?: Array<{ id: string; summary?: string; primary?: boolean }>;
        })
      : { items: [{ id: 'primary', summary: 'Primary', primary: true }] };

    const primaryCalendars = (calList.items ?? [])
      .filter((c) => c.primary)
      .map((c) => ({ id: c.id, summary: c.summary ?? 'Primary' }));

    const { data: existingConn } = await admin
      .from('calendar_connections')
      .select('id')
      .eq('user_id', verified.userId)
      .eq('provider', 'google')
      .maybeSingle();

    let connectionId = existingConn?.id;
    if (connectionId) {
      await admin
        .from('calendar_connections')
        .update({
          account_email: userInfo.email ?? null,
          calendar_ids: primaryCalendars,
          status: 'active',
        })
        .eq('id', connectionId);
    } else {
      const { data: inserted } = await admin
        .from('calendar_connections')
        .insert({
          user_id: verified.userId,
          provider: 'google',
          account_email: userInfo.email ?? null,
          calendar_ids: primaryCalendars,
          sync_direction: 'two_way',
          status: 'active',
        })
        .select('id')
        .single();
      connectionId = inserted?.id;
    }

    if (connectionId) {
      await admin.from('calendar_connection_secrets').upsert({
        connection_id: connectionId,
        encrypted_access_token: encryptSecret(tokens.access_token),
        encrypted_refresh_token: tokens.refresh_token
          ? encryptSecret(tokens.refresh_token)
          : null,
        token_expires_at: new Date(
          Date.now() + (tokens.expires_in ?? 3600) * 1000
        ).toISOString(),
      });

      // Best-effort initial sync
      void syncGoogleConnection(admin, connectionId);
    }

    return new Response(null, {
      status: 302,
      headers: {
        Location: `${caps.appUrl}/settings?google=connected`,
        'Set-Cookie': 'cadence_gcal_state=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0',
      },
    });
  } catch {
    return Response.redirect(`${caps.appUrl}/settings?google=error`, 302);
  }
}
