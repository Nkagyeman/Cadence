import crypto from 'node:crypto';
import type { AdminSupabaseClient } from './admin.js';

export type IntegrationTokenKind = 'ics_feed' | 'shortcut_ingest';

export function generateIntegrationToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashIntegrationToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex').toLowerCase();
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.get('authorization');
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export interface ActiveTokenRecord {
  id: string;
  user_id: string;
  kind: IntegrationTokenKind;
  label: string;
}

/**
 * Validates a raw integration token against integration_tokens where revoked_at IS NULL,
 * updating last_used_at asynchronously without failing the caller if update is skipped.
 */
export async function lookupActiveIntegrationToken(
  admin: AdminSupabaseClient,
  rawToken: string,
  kind: IntegrationTokenKind
): Promise<ActiveTokenRecord | null> {
  if (!rawToken) return null;
  const tokenHash = hashIntegrationToken(rawToken);

  try {
    const { data, error } = await admin
      .from('integration_tokens')
      .select('id, user_id, kind, label')
      .eq('token_hash', tokenHash)
      .eq('kind', kind)
      .is('revoked_at', null)
      .maybeSingle();

    if (error || !data) return null;

    // Best-effort touch last_used_at
    void admin
      .from('integration_tokens')
      .update({ last_used_at: new Date().toISOString() })
      .eq('id', data.id);

    return data as ActiveTokenRecord;
  } catch {
    return null;
  }
}
