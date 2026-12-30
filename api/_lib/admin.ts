import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../src/lib/supabase/database.types.js';

export type AdminSupabaseClient = SupabaseClient<Database>;

function getEnvMap(): Record<string, string | undefined> {
  return process.env;
}

/**
 * Returns a service-role Supabase client when configured, or null if env vars are absent.
 * Never throws during module import or build.
 */
export function getAdminClientOrNull(): AdminSupabaseClient | null {
  const env = getEnvMap();
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    return null;
  }

  return createClient<Database>(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

/**
 * Verifies the caller's Supabase Bearer JWT from the Authorization header.
 */
export async function verifyAuthenticatedUser(
  request: Request
): Promise<{ userId: string } | null> {
  const env = getEnvMap();
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const anonKey =
    env.SUPABASE_ANON_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !anonKey) return null;

  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const jwt = authHeader.slice('Bearer '.length).trim();
  if (!jwt) return null;

  try {
    const res = await fetch(`${url.replace(/\/$/, '')}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${jwt}`,
        apikey: anonKey,
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { id?: string };
    return data.id ? { userId: data.id } : null;
  } catch {
    return null;
  }
}
