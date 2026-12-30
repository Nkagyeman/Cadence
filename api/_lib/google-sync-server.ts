import crypto from 'node:crypto';
import {
  mapCadenceBlockToGoogleEvent,
  mapGoogleEventToCadence,
  resolveSyncConflict,
  shouldPushToGoogle,
  type GoogleCalendarEvent,
} from '../../src/lib/integrations/google-sync.js';
import { resolveAppUrl } from '../../src/lib/integrations/env.js';
import type { AdminSupabaseClient } from './admin.js';
import { decryptSecret, encryptSecret, resolveEncryptionKey } from './crypto.js';
import { safeEqual } from './tokens.js';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_CALENDAR_API = 'https://www.googleapis.com/calendar/v3';

export function signOAuthState(payload: { userId: string; nonce: string }): string {
  const key = resolveEncryptionKey();
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', key).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyOAuthState(
  token: string
): { userId: string; nonce: string } | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const data = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  try {
    const key = resolveEncryptionKey();
    const expected = crypto.createHmac('sha256', key).update(data).digest('base64url');
    if (!safeEqual(sig, expected)) return null;
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as {
      userId?: string;
      nonce?: string;
    };
    if (!parsed.userId || !parsed.nonce) return null;
    return { userId: parsed.userId, nonce: parsed.nonce };
  } catch {
    return null;
  }
}

export function computeWebhookChannelToken(channelId: string): string {
  const key = resolveEncryptionKey();
  return crypto
    .createHmac('sha256', key)
    .update(`gcal-watch:${channelId}`)
    .digest('base64url');
}

async function refreshAccessTokenIfNeeded(
  admin: AdminSupabaseClient,
  connectionId: string
): Promise<string> {
  const { data: secrets, error } = await admin
    .from('calendar_connection_secrets')
    .select('*')
    .eq('connection_id', connectionId)
    .single();

  if (error || !secrets) {
    throw new Error('Google connection secrets unavailable');
  }

  const accessPlain = secrets.encrypted_access_token
    ? decryptSecret(secrets.encrypted_access_token)
    : null;
  const expiresMs = secrets.token_expires_at
    ? Date.parse(secrets.token_expires_at)
    : 0;

  if (accessPlain && expiresMs - Date.now() > 5 * 60_000) {
    return accessPlain;
  }

  if (!secrets.encrypted_refresh_token) {
    if (accessPlain) return accessPlain;
    throw new Error('Missing Google refresh token');
  }

  const refreshPlain = decryptSecret(secrets.encrypted_refresh_token);
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('Google OAuth client credentials not configured');
  }

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshPlain,
      grant_type: 'refresh_token',
    }),
  });

  if (!res.ok) {
    throw new Error(`Google token refresh failed (${res.status})`);
  }

  const tokenData = (await res.json()) as {
    access_token: string;
    expires_in?: number;
    refresh_token?: string;
  };
  const nextExpiry = new Date(
    Date.now() + (tokenData.expires_in ?? 3600) * 1000
  ).toISOString();

  await admin
    .from('calendar_connection_secrets')
    .update({
      encrypted_access_token: encryptSecret(tokenData.access_token),
      encrypted_refresh_token: tokenData.refresh_token
        ? encryptSecret(tokenData.refresh_token)
        : secrets.encrypted_refresh_token,
      token_expires_at: nextExpiry,
    })
    .eq('connection_id', connectionId);

  return tokenData.access_token;
}

export async function syncGoogleConnection(
  admin: AdminSupabaseClient,
  connectionId: string
): Promise<{ pulled: number; pushed: number; status: 'active' | 'error' }> {
  const { data: conn, error: connErr } = await admin
    .from('calendar_connections')
    .select('*')
    .eq('id', connectionId)
    .single();

  if (connErr || !conn) {
    throw new Error('Calendar connection not found');
  }

  try {
    const accessToken = await refreshAccessTokenIfNeeded(admin, connectionId);
    const { data: profile } = await admin
      .from('profiles')
      .select('timezone')
      .eq('id', conn.user_id)
      .maybeSingle();
    const defaultTz = profile?.timezone || 'UTC';

    const selectedCalendars = Array.isArray(conn.calendar_ids)
      ? (conn.calendar_ids as Array<{ id?: string } | string>).map((c) =>
          typeof c === 'string' ? c : c.id || 'primary'
        )
      : ['primary'];
    const calendarsToSync =
      selectedCalendars.length > 0 ? selectedCalendars : ['primary'];

    let pulled = 0;
    let pushed = 0;
    let nextSyncToken = conn.sync_token;

    // 1. Inbound Pull per calendar
    for (const calendarId of calendarsToSync) {
      let pageToken: string | undefined;
      let useFullWindow = !conn.sync_token;

      const fetchCalendarPage = async (syncTok: string | null, pTok?: string) => {
        const params = new URLSearchParams({ singleEvents: 'false', maxResults: '250' });
        if (syncTok) {
          params.set('syncToken', syncTok);
        } else {
          const now = Date.now();
          params.set('timeMin', new Date(now - 7 * 86400_000).toISOString());
          params.set('timeMax', new Date(now + 60 * 86400_000).toISOString());
        }
        if (pTok) params.set('pageToken', pTok);

        return fetch(
          `${GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events?${params}`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
      };

      do {
        let res = await fetchCalendarPage(useFullWindow ? null : nextSyncToken, pageToken);
        if (res.status === 410) {
          // Reset expired syncToken and perform safe full window sync
          useFullWindow = true;
          nextSyncToken = null;
          pageToken = undefined;
          res = await fetchCalendarPage(null);
        }
        if (!res.ok) {
          throw new Error(`Google Calendar pull failed (${res.status})`);
        }

        const payload = (await res.json()) as {
          items?: GoogleCalendarEvent[];
          nextPageToken?: string;
          nextSyncToken?: string;
        };

        for (const ev of payload.items ?? []) {
          const cadencePrivateId = ev.extendedProperties?.private?.cadenceId;
          const { data: existing } = cadencePrivateId
            ? await admin
                .from('tasks')
                .select('*')
                .eq('id', cadencePrivateId)
                .eq('user_id', conn.user_id)
                .maybeSingle()
            : await admin
                .from('tasks')
                .select('*')
                .eq('user_id', conn.user_id)
                .eq('external_provider', 'google')
                .eq('external_calendar_id', calendarId)
                .eq('external_event_id', ev.id)
                .maybeSingle();

          if (
            existing &&
            resolveSyncConflict(existing.updated_at, ev.updated) === 'local'
          ) {
            continue;
          }

          const mapped = mapGoogleEventToCadence(ev, existing ?? null, defaultTz, calendarId);

          if (existing) {
            await admin
              .from('tasks')
              .update(mapped)
              .eq('id', existing.id)
              .eq('user_id', conn.user_id);
          } else if (!mapped.is_cancelled) {
            await admin.from('tasks').insert({
              user_id: conn.user_id,
              ...mapped,
            });
          }
          pulled += 1;
        }

        pageToken = payload.nextPageToken;
        if (payload.nextSyncToken) {
          nextSyncToken = payload.nextSyncToken;
        }
      } while (pageToken);
    }

    // 2. Outbound Push when two-way sync is active
    if (conn.sync_direction === 'two_way') {
      const targetCalendarId = calendarsToSync[0] || 'primary';
      const query = admin
        .from('tasks')
        .select('*')
        .eq('user_id', conn.user_id);
      const { data: localRows } = conn.last_synced_at
        ? await query.gte('updated_at', conn.last_synced_at)
        : await query;

      for (const row of localRows ?? []) {
        const originatedInCadence = row.external_provider !== 'google';
        if (!shouldPushToGoogle({ ...row, originatedInCadence }, 'two_way')) {
          continue;
        }

        if (row.is_cancelled && row.external_event_id) {
          await fetch(
            `${GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(
              row.external_calendar_id || targetCalendarId
            )}/events/${encodeURIComponent(row.external_event_id)}`,
            {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${accessToken}` },
            }
          );
          pushed += 1;
          continue;
        }

        const eventBody = mapCadenceBlockToGoogleEvent(row);
        const calId = row.external_calendar_id || targetCalendarId;
        const endpoint = row.external_event_id
          ? `${GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(row.external_event_id)}`
          : `${GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(calId)}/events`;

        const pushRes = await fetch(endpoint, {
          method: row.external_event_id ? 'PATCH' : 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(eventBody),
        });

        if (pushRes.ok) {
          const createdOrUpdated = (await pushRes.json()) as {
            id?: string;
            etag?: string;
            updated?: string;
          };
          await admin
            .from('tasks')
            .update({
              external_calendar_id: calId,
              external_event_id: createdOrUpdated.id ?? row.external_event_id,
              external_etag: createdOrUpdated.etag ?? row.external_etag,
              external_updated_at:
                createdOrUpdated.updated ?? new Date().toISOString(),
            })
            .eq('id', row.id);
          pushed += 1;
        }
      }
    }

    await admin
      .from('calendar_connections')
      .update({
        sync_token: nextSyncToken,
        last_synced_at: new Date().toISOString(),
        status: 'active',
      })
      .eq('id', connectionId);

    return { pulled, pushed, status: 'active' };
  } catch {
    await admin
      .from('calendar_connections')
      .update({ status: 'error' })
      .eq('id', connectionId);
    return { pulled: 0, pushed: 0, status: 'error' };
  }
}

/**
 * Renews Google Calendar watch channels expiring within 24 hours.
 */
export async function renewExpiringWatchChannels(
  admin: AdminSupabaseClient
): Promise<{ renewed: number; skipped: number }> {
  const appUrl = resolveAppUrl();
  if (!appUrl.startsWith('https://')) {
    return { renewed: 0, skipped: 0 };
  }

  const thresholdIso = new Date(Date.now() + 24 * 3600_000).toISOString();
  const { data: conns } = await admin
    .from('calendar_connections')
    .select('*')
    .eq('status', 'active')
    .not('webhook_channel_id', 'is', null)
    .lt('webhook_expires_at', thresholdIso);

  let renewed = 0;
  let skipped = 0;

  for (const conn of conns ?? []) {
    try {
      const accessToken = await refreshAccessTokenIfNeeded(admin, conn.id);
      const channelId = crypto.randomUUID();
      const channelToken = computeWebhookChannelToken(channelId);
      const res = await fetch(
        `${GOOGLE_CALENDAR_API}/calendars/primary/events/watch`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            id: channelId,
            type: 'web_hook',
            address: `${appUrl}/api/integrations/google/webhook`,
            token: channelToken,
          }),
        }
      );

      if (!res.ok) {
        skipped += 1;
        continue;
      }

      const watchRes = (await res.json()) as { expiration?: string };
      const expiresAt = watchRes.expiration
        ? new Date(Number(watchRes.expiration)).toISOString()
        : new Date(Date.now() + 6 * 86400_000).toISOString();

      await admin
        .from('calendar_connections')
        .update({
          webhook_channel_id: channelId,
          webhook_expires_at: expiresAt,
        })
        .eq('id', conn.id);

      renewed += 1;
    } catch {
      skipped += 1;
    }
  }

  return { renewed, skipped };
}
