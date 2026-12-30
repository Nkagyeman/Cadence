import crypto from 'node:crypto';
import { getIntegrationCapabilities } from '../../../src/lib/integrations/env';
import { verifyAuthenticatedUser } from '../../_lib/admin';
import { signOAuthState } from '../../_lib/google-sync-server';

export async function GET(request: Request): Promise<Response> {
  const origin = new URL(request.url).origin;
  const caps = getIntegrationCapabilities(origin);

  if (!caps.googleOAuth || !caps.encryptionKey || !caps.supabaseServiceRole) {
    return Response.redirect(`${caps.appUrl}/settings?google=not_configured`, 302);
  }

  const user = await verifyAuthenticatedUser(request);
  if (!user) {
    return Response.redirect(`${caps.appUrl}/settings?google=auth_required`, 302);
  }

  const nonce = crypto.randomBytes(16).toString('base64url');
  const signedState = signOAuthState({ userId: user.userId, nonce });

  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: `${caps.appUrl}/api/integrations/google/callback`,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope: [
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/calendar.readonly',
      'https://www.googleapis.com/auth/userinfo.email',
    ].join(' '),
    state: signedState,
  });

  const isHttps = caps.appUrl.startsWith('https://');
  const cookieParts = [
    `cadence_gcal_state=${signedState}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=600',
    ...(isHttps ? ['Secure'] : []),
  ];

  return new Response(null, {
    status: 302,
    headers: {
      Location: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      'Set-Cookie': cookieParts.join('; '),
    },
  });
}
