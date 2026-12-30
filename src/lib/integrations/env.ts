export interface IntegrationCapabilities {
  googleOAuth: boolean;
  encryptionKey: boolean;
  supabaseServiceRole: boolean;
  webPushVapid: boolean;
  cronSecret: boolean;
  appUrl: string;
}

function readEnvMap(): Record<string, string | undefined> {
  const g = globalThis as unknown as {
    process?: { env?: Record<string, string | undefined> };
  };
  return g.process?.env ?? {};
}

export function resolveAppUrl(requestOrigin?: string): string {
  const env = readEnvMap();
  const configured =
    env.NEXT_PUBLIC_APP_URL ||
    env.VITE_APP_URL ||
    (env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined) ||
    (env.VERCEL_URL ? `https://${env.VERCEL_URL}` : undefined) ||
    requestOrigin ||
    (globalThis as { location?: { origin?: string } }).location?.origin ||
    '';

  return (configured || 'http://localhost:5173').replace(/\/$/, '');
}

/**
 * Pure capability detector returning boolean flags (never exposing secret values).
 */
export function getIntegrationCapabilities(
  requestOrigin?: string
): IntegrationCapabilities {
  const env = readEnvMap();

  const supabaseUrl = Boolean(env.SUPABASE_URL || env.VITE_SUPABASE_URL);
  const serviceRole = Boolean(env.SUPABASE_SERVICE_ROLE_KEY);

  const googleOAuth = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  const encryptionKey = Boolean(env.TOKEN_ENCRYPTION_KEY || env.ENCRYPTION_KEY);

  const vapidPublic = Boolean(
    env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || env.VITE_VAPID_PUBLIC_KEY
  );
  const webPushVapid = Boolean(
    vapidPublic && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT
  );
  const cronSecret = Boolean(env.CRON_SECRET);

  return {
    googleOAuth,
    encryptionKey,
    supabaseServiceRole: supabaseUrl && serviceRole,
    webPushVapid,
    cronSecret,
    appUrl: resolveAppUrl(requestOrigin),
  };
}

export function getPublicVapidKey(): string | null {
  const metaEnv =
    typeof import.meta !== 'undefined'
      ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      : undefined;
  const procEnv = readEnvMap();
  return (
    metaEnv?.VITE_VAPID_PUBLIC_KEY ||
    metaEnv?.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
    procEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
    procEnv.VITE_VAPID_PUBLIC_KEY ||
    null
  );
}
