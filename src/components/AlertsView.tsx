import {
  Bell,
  Calendar,
  CalendarArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Globe,
  RefreshCw,
  RotateCw,
  Share,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getPublicVapidKey, type IntegrationCapabilities } from '../lib/integrations/env';
import {
  getPushClientStatus,
  subscribeToPush,
  unsubscribeFromPush,
  type PushClientStatus,
} from '../lib/push/client';
import type { AppSettings, EnergySettingsState, Habit, Task } from '../types';
import { formatMinutes, toDateKey } from '../utils/date';
import { downloadIcsFile } from '../utils/ics';
import { playGentleChime } from '../utils/reminders';

interface IntegrationTokenRecord {
  id: string;
  kind: 'ics_feed' | 'shortcut_ingest';
  label: string;
  last_used_at: string | null;
  created_at: string;
  revoked_at: string | null;
}

interface GoogleCalendarEntry {
  id: string;
  summary?: string;
  primary?: boolean;
  selected?: boolean;
}

interface GoogleConnectionRecord {
  id: string;
  account_email: string | null;
  calendar_ids: Array<GoogleCalendarEntry | string>;
  sync_direction: 'one_way' | 'two_way';
  last_synced_at: string | null;
  status: 'active' | 'paused' | 'error';
}

interface RevealedTokenPayload {
  kind: 'ics_feed' | 'shortcut_ingest';
  token: string;
  httpsUrl: string;
  webcalUrl?: string;
}

interface AlertsViewProps {
  tasks: Task[];
  habits: Habit[];
  settings: AppSettings;
  notificationPermission: NotificationPermission | 'unsupported';
  isStandalonePwa: boolean;
  onRequestNotificationPermission: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onTestReminder: () => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  energySettings?: EnergySettingsState;
  onUpdateEnergySettings?: (patch: Partial<EnergySettingsState>) => void;
  timezone?: string;
  googleNotice?: string | null;
  onDismissGoogleNotice?: () => void;
}

const FALLBACK_TIMEZONES = [
  'UTC',
  'Africa/Accra',
  'Europe/London',
  'Europe/Zurich',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Asia/Dubai',
  'Asia/Tokyo',
  'Australia/Sydney',
];

function getAvailableTimezones(currentTz: string): string[] {
  const intlWithSupported = Intl as unknown as {
    supportedValuesOf?: (key: string) => string[];
  };
  try {
    if (typeof intlWithSupported.supportedValuesOf === 'function') {
      const list = intlWithSupported.supportedValuesOf('timeZone');
      if (list.length > 0) {
        return currentTz && !list.includes(currentTz) ? [currentTz, ...list] : list;
      }
    }
  } catch {
    // Use fallback below
  }
  return currentTz && !FALLBACK_TIMEZONES.includes(currentTz)
    ? [currentTz, ...FALLBACK_TIMEZONES]
    : FALLBACK_TIMEZONES;
}

function formatIsoStamp(iso: string | null | undefined, tz: string): string {
  if (!iso) return 'Never';
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

export function AlertsView({
  tasks,
  habits,
  settings,
  notificationPermission,
  isStandalonePwa,
  onRequestNotificationPermission,
  onUpdateSettings,
  onTestReminder,
  onExportBackup,
  onImportBackup,
  energySettings,
  onUpdateEnergySettings,
  timezone,
  googleNotice,
  onDismissGoogleNotice,
}: AlertsViewProps) {
  const todayKey = toDateKey();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const resolvedTimezone = useMemo(() => {
    if (timezone) return timezone;
    if (settings.timezone) return settings.timezone;
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  }, [timezone, settings.timezone]);

  const timezones = useMemo(
    () => getAvailableTimezones(resolvedTimezone),
    [resolvedTimezone]
  );

  const [capabilities, setCapabilities] = useState<IntegrationCapabilities | null>(null);
  const [tokens, setTokens] = useState<IntegrationTokenRecord[]>([]);
  const [tokensBackendUnavailable, setTokensBackendUnavailable] = useState(false);
  const [revealedIcs, setRevealedIcs] = useState<RevealedTokenPayload | null>(null);
  const [revealedShortcut, setRevealedShortcut] =
    useState<RevealedTokenPayload | null>(null);
  const [tokenBusyKind, setTokenBusyKind] = useState<'ics_feed' | 'shortcut_ingest' | null>(
    null
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [googleState, setGoogleState] = useState<{
    status: 'loading' | 'not_configured' | 'disconnected' | 'connected' | 'unauthenticated';
    connection: GoogleConnectionRecord | null;
    busy: boolean;
    error: string | null;
  }>({
    status: 'loading',
    connection: null,
    busy: false,
    error: null,
  });

  const [pushStatus, setPushStatus] = useState<PushClientStatus>({
    supported: typeof Notification !== 'undefined',
    permission: notificationPermission,
    isIosDevice: false,
    isStandalonePwa,
    isSubscribed: false,
    endpoint: null,
  });
  const [pushBusy, setPushBusy] = useState(false);
  const [integrationFeedback, setIntegrationFeedback] = useState<string | null>(null);

  const vapidPublicKey = getPublicVapidKey();

  const loadPushAndServerState = useCallback(async () => {
    const clientPush = await getPushClientStatus();
    setPushStatus(clientPush);

    try {
      const [tokensRes, googleRes] = await Promise.all([
        fetch('/api/integrations/tokens'),
        fetch('/api/integrations/google/sync'),
      ]);

      if (tokensRes.ok) {
        const data = (await tokensRes.json()) as {
          status?: string;
          capabilities?: IntegrationCapabilities;
          tokens?: IntegrationTokenRecord[];
        };
        if (data.capabilities) setCapabilities(data.capabilities);
        setTokens(Array.isArray(data.tokens) ? data.tokens : []);
        setTokensBackendUnavailable(data.status === 'not_configured');
      } else {
        setTokensBackendUnavailable(true);
      }

      if (googleRes.ok) {
        const gData = (await googleRes.json()) as {
          status?: 'not_configured' | 'disconnected' | 'connected';
          capabilities?: IntegrationCapabilities;
          connection?: GoogleConnectionRecord | null;
        };
        if (gData.capabilities) setCapabilities(gData.capabilities);
        setGoogleState({
          status: gData.status ?? 'not_configured',
          connection: gData.connection ?? null,
          busy: false,
          error: null,
        });
      } else if (googleRes.status === 401) {
        setGoogleState({
          status: 'unauthenticated',
          connection: null,
          busy: false,
          error: null,
        });
      } else {
        setGoogleState({
          status: 'not_configured',
          connection: null,
          busy: false,
          error: null,
        });
      }
    } catch {
      setTokensBackendUnavailable(true);
      setGoogleState({
        status: 'not_configured',
        connection: null,
        busy: false,
        error: null,
      });
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadPushAndServerState();
    };
    void run();
    return () => {
      active = false;
    };
  }, [loadPushAndServerState]);

  const activeIcsToken = useMemo(
    () => tokens.find((t) => t.kind === 'ics_feed' && !t.revoked_at) ?? null,
    [tokens]
  );

  const activeShortcutToken = useMemo(
    () => tokens.find((t) => t.kind === 'shortcut_ingest' && !t.revoked_at) ?? null,
    [tokens]
  );

  const upcomingTaskReminders = useMemo(
    () =>
      tasks
        .filter(
          (t) =>
            !t.completed &&
            t.scheduledDate === todayKey &&
            t.startMinutes !== null &&
            t.reminderMinutesBefore !== null
        )
        .sort((a, b) => (a.startMinutes ?? 0) - (b.startMinutes ?? 0)),
    [tasks, todayKey]
  );

  const activeHabitReminders = useMemo(
    () => habits.filter((h) => h.reminderEnabled && h.targetTimeMinutes !== null),
    [habits]
  );

  const scheduledOpenCount = useMemo(
    () =>
      tasks.filter(
        (t) => !t.completed && t.scheduledDate !== null && t.startMinutes !== null
      ).length,
    [tasks]
  );

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      setIntegrationFeedback('Copy unavailable in this browser.');
    }
  };

  const handleToggleWebPush = async () => {
    if (pushBusy) return;
    if (pushStatus.isIosDevice && !pushStatus.isStandalonePwa) {
      setIntegrationFeedback('Add Cadence to your iPhone Home Screen to enable Web Push.');
      return;
    }

    if (!pushStatus.isSubscribed && !vapidPublicKey && !capabilities?.webPushVapid) {
      onRequestNotificationPermission();
      return;
    }

    setPushBusy(true);
    setIntegrationFeedback(null);
    try {
      if (pushStatus.isSubscribed) {
        await unsubscribeFromPush();
        onUpdateSettings({ notificationsEnabled: false });
        setIntegrationFeedback('Web Push disabled for this device.');
      } else {
        if (!vapidPublicKey) {
          onRequestNotificationPermission();
        } else {
          const result = await subscribeToPush(vapidPublicKey);
          if (result.ok) {
            onUpdateSettings({ notificationsEnabled: true });
            setIntegrationFeedback('Web Push enabled for this device.');
          } else {
            setIntegrationFeedback(result.error ?? 'Could not enable Web Push.');
          }
        }
      }
      const next = await getPushClientStatus();
      setPushStatus(next);
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestAlert = async () => {
    if (settings.soundEnabled) playGentleChime();
    onTestReminder();
    if (pushStatus.isSubscribed) {
      try {
        await fetch('/api/push/test', { method: 'POST' });
      } catch {
        // Keep calm in-app test alert working offline
      }
    }
  };

  const handleCreateOrRotateToken = async (
    kind: 'ics_feed' | 'shortcut_ingest',
    rotate: boolean
  ) => {
    setTokenBusyKind(kind);
    setIntegrationFeedback(null);
    try {
      const res = await fetch('/api/integrations/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, rotate }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setIntegrationFeedback(
          err.error ||
            'Sign in and configure Supabase service role keys to mint live sync URLs.'
        );
        return;
      }
      const payload = (await res.json()) as {
        tokenRecord: IntegrationTokenRecord;
        token: string;
        httpsUrl: string;
        webcalUrl?: string;
      };
      const revealed: RevealedTokenPayload = {
        kind,
        token: payload.token,
        httpsUrl: payload.httpsUrl,
        webcalUrl: payload.webcalUrl,
      };
      if (kind === 'ics_feed') {
        setRevealedIcs(revealed);
      } else {
        setRevealedShortcut(revealed);
      }
      await loadPushAndServerState();
    } catch {
      setIntegrationFeedback('Sync service is unavailable in offline/local mode.');
    } finally {
      setTokenBusyKind(null);
    }
  };

  const handleRevokeToken = async (tokenId: string, kind: 'ics_feed' | 'shortcut_ingest') => {
    setTokenBusyKind(kind);
    try {
      const res = await fetch(`/api/integrations/tokens?id=${encodeURIComponent(tokenId)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        if (kind === 'ics_feed') setRevealedIcs(null);
        else setRevealedShortcut(null);
        await loadPushAndServerState();
      }
    } finally {
      setTokenBusyKind(null);
    }
  };

  const handleGoogleSyncNow = async () => {
    setGoogleState((prev) => ({ ...prev, busy: true, error: null }));
    try {
      const res = await fetch('/api/integrations/google/sync', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        pulled?: number;
        pushed?: number;
      };
      if (!res.ok) {
        setGoogleState((prev) => ({
          ...prev,
          busy: false,
          error: data.error || 'Sync failed',
        }));
        return;
      }
      setIntegrationFeedback(
        `Google sync complete (${data.pulled ?? 0} pulled, ${data.pushed ?? 0} pushed).`
      );
      await loadPushAndServerState();
    } catch {
      setGoogleState((prev) => ({ ...prev, busy: false, error: 'Network error' }));
    }
  };

  const handleGoogleUpdateConfig = async (patch: {
    syncDirection?: 'one_way' | 'two_way';
    calendarIds?: Array<GoogleCalendarEntry | string>;
  }) => {
    setGoogleState((prev) => ({ ...prev, busy: true, error: null }));
    try {
      const res = await fetch('/api/integrations/google/sync', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        await loadPushAndServerState();
      } else {
        setGoogleState((prev) => ({ ...prev, busy: false, error: 'Failed to update' }));
      }
    } catch {
      setGoogleState((prev) => ({ ...prev, busy: false, error: 'Network error' }));
    }
  };

  const handleGoogleDisconnect = async () => {
    setGoogleState((prev) => ({ ...prev, busy: true, error: null }));
    try {
      await fetch('/api/integrations/google/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deleteImported: false }),
      });
      await loadPushAndServerState();
    } catch {
      setGoogleState((prev) => ({ ...prev, busy: false, error: 'Disconnect failed' }));
    }
  };

  const pushStatusLabel = useMemo(() => {
    if (pushStatus.isIosDevice && !pushStatus.isStandalonePwa) {
      return 'Install to Home Screen for iOS Push';
    }
    if (pushStatus.permission === 'denied') return 'Blocked in browser';
    if (pushStatus.isSubscribed) return 'Active';
    if (!vapidPublicKey && !capabilities?.webPushVapid) return 'Keys pending setup';
    if (notificationPermission === 'granted') return 'Ready';
    return 'Off';
  }, [pushStatus, vapidPublicKey, capabilities, notificationPermission]);

  const googleStatusLabel = useMemo(() => {
    if (googleState.status === 'connected') return 'Connected';
    if (googleState.status === 'disconnected') return 'Not connected';
    if (googleState.status === 'unauthenticated') return 'Sign in required';
    if (capabilities && (!capabilities.googleOAuth || !capabilities.encryptionKey)) {
      return 'Env setup pending';
    }
    return googleState.status === 'loading' ? 'Checking' : 'Env setup pending';
  }, [googleState.status, capabilities]);

  const appOrigin =
    capabilities?.appUrl ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://cadence.app');

  const shortcutIngestUrl =
    revealedShortcut?.httpsUrl || `${appOrigin}/api/ingest/shortcut`;
  const shortcutTodayUrl = `${appOrigin}/api/ingest/shortcut/today`;
  const mcpEndpointUrl = `${appOrigin}/api/mcp`;
  const mcpConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        cadence: {
          serverUrl: mcpEndpointUrl,
          headers: {
            Authorization: 'Bearer <YOUR_TOKEN>',
          },
        },
      },
    },
    null,
    2
  );
  const shortcutBodySnippet = JSON.stringify(
    {
      title: 'Pay electricity bill 18:00 15m',
      listName: 'Reminders',
      schedule: false,
      externalId: 'rem-sample-101',
    },
    null,
    2
  );

  return (
    <div className="settings-screen">
      {(googleNotice || integrationFeedback) && (
        <div className="settings-notice-bar" role="status">
          <span>{googleNotice || integrationFeedback}</span>
          <button
            type="button"
            className="settings-text-btn"
            onClick={() => {
              onDismissGoogleNotice?.();
              setIntegrationFeedback(null);
            }}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 1. Notifications (Web Push) */}
      <section className="settings-section" aria-labelledby="settings-push-heading">
        <div className="settings-section-kicker" id="settings-push-heading">
          Notifications
        </div>

        <div className="settings-row">
          <div className="settings-row-main">
            <div className="settings-row-icon">
              <Bell size={17} strokeWidth={1.75} />
            </div>
            <div>
              <div className="settings-row-title">Web Push Alerts</div>
              <div className="settings-row-sub">
                <span
                  className={`settings-status-pill ${
                    pushStatus.isSubscribed ? 'active' : ''
                  }`}
                >
                  {pushStatusLabel}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={pushStatus.isSubscribed || settings.notificationsEnabled}
            aria-label="Toggle Web Push alerts"
            className={`sky-switch ${
              pushStatus.isSubscribed || settings.notificationsEnabled ? 'on' : ''
            }`}
            disabled={pushBusy}
            onClick={handleToggleWebPush}
          >
            <span className="sky-switch-thumb" />
          </button>
        </div>

        {!isStandalonePwa && (
          <div className="settings-subtle-block">
            <div className="settings-subtle-head">
              <Smartphone size={14} strokeWidth={1.75} />
              <span>Install to iPhone Home Screen for background alerts</span>
            </div>
            <ol className="settings-steps-list">
              <li>
                Open Cadence in <strong>Safari</strong> on iPhone.
              </li>
              <li>
                Tap <Share size={12} strokeWidth={1.75} style={{ verticalAlign: 'middle' }} />{' '}
                <strong>Share</strong>, then tap <strong>Add to Home Screen</strong>.
              </li>
            </ol>
          </div>
        )}

        <div className="settings-row">
          <div className="settings-row-main">
            <div className="settings-row-icon">
              <Volume2 size={17} strokeWidth={1.75} />
            </div>
            <div>
              <div className="settings-row-title">In-App Chime</div>
              <div className="settings-row-sub">
                Play a soft tone when reminders fire while open
              </div>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.soundEnabled}
            aria-label="Toggle reminder sound chime"
            className={`sky-switch ${settings.soundEnabled ? 'on' : ''}`}
            onClick={() => onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
          >
            <span className="sky-switch-thumb" />
          </button>
        </div>

        <div className="settings-actions-inline">
          <button
            type="button"
            className="ghost-btn"
            onClick={handleSendTestAlert}
          >
            <Bell size={14} strokeWidth={1.75} />
            <span>Test Alert</span>
          </button>

          {notificationPermission !== 'granted' &&
            notificationPermission !== 'unsupported' && (
              <button
                type="button"
                className="subtle-pill-btn"
                onClick={onRequestNotificationPermission}
              >
                <span>Allow Browser Alerts</span>
              </button>
            )}
        </div>

        {upcomingTaskReminders.length + activeHabitReminders.length > 0 && (
          <div className="settings-sub-list">
            <div className="settings-sub-list-title tnum">
              Today&apos;s Scheduled Reminders (
              {upcomingTaskReminders.length + activeHabitReminders.length})
            </div>
            {upcomingTaskReminders.map((t) => (
              <div key={t.id} className="settings-sub-list-row">
                <span>{t.title}</span>
                <span className="tnum settings-muted-meta">
                  {formatMinutes((t.startMinutes ?? 0) - (t.reminderMinutesBefore ?? 0))} (
                  {t.reminderMinutesBefore === 0
                    ? 'at start'
                    : `${t.reminderMinutesBefore}m prior`}
                  )
                </span>
              </div>
            ))}
            {activeHabitReminders.map((h) => (
              <div key={h.id} className="settings-sub-list-row">
                <span>Habit: {h.title}</span>
                <span className="tnum settings-muted-meta">
                  {formatMinutes(h.targetTimeMinutes ?? 0)} daily
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. Google Calendar */}
      <section className="settings-section" aria-labelledby="settings-google-heading">
        <div className="settings-section-kicker" id="settings-google-heading">
          Google Calendar
        </div>

        <div className="settings-row">
          <div className="settings-row-main">
            <div className="settings-row-icon">
              <Calendar size={17} strokeWidth={1.75} />
            </div>
            <div>
              <div className="settings-row-title">
                {googleState.connection?.account_email || 'Google Calendar Sync'}
              </div>
              <div className="settings-row-sub tnum">
                <span
                  className={`settings-status-pill ${
                    googleState.status === 'connected' ? 'active' : ''
                  }`}
                >
                  {googleStatusLabel}
                </span>
                {googleState.connection?.last_synced_at && (
                  <span>
                    {' '}
                    · Synced{' '}
                    {formatIsoStamp(
                      googleState.connection.last_synced_at,
                      resolvedTimezone
                    )}
                  </span>
                )}
              </div>
            </div>
          </div>

          {googleState.status === 'connected' ? (
            <div className="settings-row-controls">
              <button
                type="button"
                className="subtle-pill-btn"
                disabled={googleState.busy}
                onClick={handleGoogleSyncNow}
              >
                <RefreshCw size={13} strokeWidth={1.75} />
                <span>Sync now</span>
              </button>
              <button
                type="button"
                className="settings-text-btn danger"
                disabled={googleState.busy}
                onClick={handleGoogleDisconnect}
              >
                Disconnect
              </button>
            </div>
          ) : (
            <a
              href="/api/integrations/google/connect"
              className="sky-btn"
              style={{ textDecoration: 'none', minHeight: 36, padding: '0 14px' }}
            >
              <span>Connect Google Calendar</span>
            </a>
          )}
        </div>

        {googleState.status === 'connected' && googleState.connection && (
          <div className="settings-subtle-block">
            <div className="settings-segmented-row">
              <span className="settings-small-label">Sync direction</span>
              <div className="settings-segmented" role="group" aria-label="Sync direction">
                <button
                  type="button"
                  className={`settings-seg-btn ${
                    googleState.connection.sync_direction === 'one_way' ? 'active' : ''
                  }`}
                  disabled={googleState.busy}
                  onClick={() => handleGoogleUpdateConfig({ syncDirection: 'one_way' })}
                >
                  One-way import
                </button>
                <button
                  type="button"
                  className={`settings-seg-btn ${
                    googleState.connection.sync_direction === 'two_way' ? 'active' : ''
                  }`}
                  disabled={googleState.busy}
                  onClick={() => handleGoogleUpdateConfig({ syncDirection: 'two_way' })}
                >
                  Two-way sync
                </button>
              </div>
            </div>

            {Array.isArray(googleState.connection.calendar_ids) &&
              googleState.connection.calendar_ids.length > 0 && (
                <div className="settings-cal-list">
                  {googleState.connection.calendar_ids.map((cal) => {
                    const id = typeof cal === 'string' ? cal : cal.id;
                    const label =
                      typeof cal === 'string' ? cal : cal.summary || cal.id;
                    const isSelected =
                      typeof cal === 'string' ? true : cal.selected !== false;
                    return (
                      <label key={id} className="settings-cal-item">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => {
                            const updated = googleState.connection!.calendar_ids.map(
                              (entry) => {
                                if (typeof entry === 'string') {
                                  return entry === id
                                    ? { id: entry, summary: entry, selected: e.target.checked }
                                    : { id: entry, summary: entry, selected: true };
                                }
                                return entry.id === id
                                  ? { ...entry, selected: e.target.checked }
                                  : entry;
                              }
                            );
                            void handleGoogleUpdateConfig({ calendarIds: updated });
                          }}
                        />
                        <span>{label}</span>
                      </label>
                    );
                  })}
                </div>
              )}
          </div>
        )}

        {googleState.error && (
          <div className="settings-error-line">{googleState.error}</div>
        )}
      </section>

      {/* 3. Apple Calendar (.ics Feed) */}
      <section className="settings-section" aria-labelledby="settings-ics-heading">
        <div className="settings-section-kicker" id="settings-ics-heading">
          Apple Calendar (.ics Feed)
        </div>

        <div className="settings-row">
          <div className="settings-row-main">
            <div className="settings-row-icon">
              <CalendarArrowUp size={17} strokeWidth={1.75} />
            </div>
            <div>
              <div className="settings-row-title">Private Calendar Subscription</div>
              <div className="settings-row-sub">
                View Cadence blocks automatically across MacBook Air, iPhone, iPad, and Watch.
              </div>
              {activeIcsToken && (
                <div className="settings-row-sub tnum" style={{ marginTop: 3 }}>
                  Active feed · Last used{' '}
                  {formatIsoStamp(activeIcsToken.last_used_at, resolvedTimezone)}
                </div>
              )}
            </div>
          </div>

          <div className="settings-row-controls">
            {activeIcsToken ? (
              <>
                <button
                  type="button"
                  className="subtle-pill-btn"
                  disabled={tokenBusyKind === 'ics_feed'}
                  onClick={() => handleCreateOrRotateToken('ics_feed', true)}
                >
                  <RotateCw size={13} strokeWidth={1.75} />
                  <span>Rotate</span>
                </button>
                <button
                  type="button"
                  className="settings-text-btn danger"
                  disabled={tokenBusyKind === 'ics_feed'}
                  onClick={() => handleRevokeToken(activeIcsToken.id, 'ics_feed')}
                >
                  <Trash2 size={13} strokeWidth={1.75} />
                  <span>Revoke</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                className="subtle-pill-btn"
                disabled={tokenBusyKind === 'ics_feed' || tokensBackendUnavailable}
                onClick={() => handleCreateOrRotateToken('ics_feed', false)}
              >
                <span>Create feed URL</span>
              </button>
            )}
          </div>
        </div>

        {revealedIcs && (
          <div className="settings-reveal-box">
            <div className="settings-reveal-title">
              Private feed created — copy now (shown once)
            </div>
            {revealedIcs.webcalUrl && (
              <div className="settings-copy-row">
                <code className="settings-code-line">{revealedIcs.webcalUrl}</code>
                <button
                  type="button"
                  className="subtle-pill-btn"
                  onClick={() => handleCopy('ics-webcal', revealedIcs.webcalUrl!)}
                >
                  {copiedKey === 'ics-webcal' ? (
                    <Check size={13} strokeWidth={1.75} />
                  ) : (
                    <Copy size={13} strokeWidth={1.75} />
                  )}
                  <span>{copiedKey === 'ics-webcal' ? 'Copied' : 'webcal://'}</span>
                </button>
              </div>
            )}
            <div className="settings-copy-row">
              <code className="settings-code-line">{revealedIcs.httpsUrl}</code>
              <button
                type="button"
                className="subtle-pill-btn"
                onClick={() => handleCopy('ics-https', revealedIcs.httpsUrl)}
              >
                {copiedKey === 'ics-https' ? (
                  <Check size={13} strokeWidth={1.75} />
                ) : (
                  <Copy size={13} strokeWidth={1.75} />
                )}
                <span>{copiedKey === 'ics-https' ? 'Copied' : 'https://'}</span>
              </button>
            </div>
            <ol className="settings-steps-list">
              <li>Copy the <strong>webcal://</strong> link above.</li>
              <li>On iPhone or Mac, open <strong>Calendar</strong> → <strong>Add Subscription Calendar</strong>.</li>
              <li>Paste the URL and choose hourly auto-refresh.</li>
            </ol>
          </div>
        )}

        <div className="settings-actions-inline">
          <button
            type="button"
            className="ghost-btn"
            disabled={scheduledOpenCount === 0}
            onClick={() => downloadIcsFile(tasks, `cadence-${todayKey}.ics`)}
          >
            <Download size={14} strokeWidth={1.75} />
            <span className="tnum">Download Snapshot .ics ({scheduledOpenCount})</span>
          </button>
          {tokensBackendUnavailable && (
            <span className="settings-muted-meta">
              Live URL feeds unlock once Supabase service keys are added.
            </span>
          )}
        </div>
      </section>

      {/* 4. iOS Shortcuts (Apple Reminders Bridge) */}
      <section className="settings-section" aria-labelledby="settings-shortcuts-heading">
        <div className="settings-section-kicker" id="settings-shortcuts-heading">
          iOS Shortcuts (Apple Reminders)
        </div>

        <div className="settings-row">
          <div className="settings-row-main">
            <div className="settings-row-icon">
              <CheckCircle2 size={17} strokeWidth={1.75} />
            </div>
            <div>
              <div className="settings-row-title">Shortcuts Webhook Bridge</div>
              <div className="settings-row-sub">
                Import Apple Reminders into Cadence Inbox or read your active block via Action Button.
              </div>
              {activeShortcutToken && (
                <div className="settings-row-sub tnum" style={{ marginTop: 3 }}>
                  Active token · Last used{' '}
                  {formatIsoStamp(activeShortcutToken.last_used_at, resolvedTimezone)}
                </div>
              )}
            </div>
          </div>

          <div className="settings-row-controls">
            {activeShortcutToken ? (
              <>
                <button
                  type="button"
                  className="subtle-pill-btn"
                  disabled={tokenBusyKind === 'shortcut_ingest'}
                  onClick={() => handleCreateOrRotateToken('shortcut_ingest', true)}
                >
                  <RotateCw size={13} strokeWidth={1.75} />
                  <span>Rotate</span>
                </button>
                <button
                  type="button"
                  className="settings-text-btn danger"
                  disabled={tokenBusyKind === 'shortcut_ingest'}
                  onClick={() =>
                    handleRevokeToken(activeShortcutToken.id, 'shortcut_ingest')
                  }
                >
                  <Trash2 size={13} strokeWidth={1.75} />
                  <span>Revoke</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                className="subtle-pill-btn"
                disabled={tokenBusyKind === 'shortcut_ingest' || tokensBackendUnavailable}
                onClick={() => handleCreateOrRotateToken('shortcut_ingest', false)}
              >
                <span>Create token</span>
              </button>
            )}
          </div>
        </div>

        {revealedShortcut && (
          <div className="settings-reveal-box">
            <div className="settings-reveal-title">
              Bearer token created — copy now (shown once)
            </div>
            <div className="settings-copy-row">
              <code className="settings-code-line">{revealedShortcut.token}</code>
              <button
                type="button"
                className="subtle-pill-btn"
                onClick={() => handleCopy('sc-token', revealedShortcut.token)}
              >
                {copiedKey === 'sc-token' ? (
                  <Check size={13} strokeWidth={1.75} />
                ) : (
                  <Copy size={13} strokeWidth={1.75} />
                )}
                <span>{copiedKey === 'sc-token' ? 'Copied' : 'Token'}</span>
              </button>
            </div>
            <div className="settings-copy-row">
              <code className="settings-code-line">POST {shortcutIngestUrl}</code>
              <button
                type="button"
                className="subtle-pill-btn"
                onClick={() => handleCopy('sc-post', shortcutIngestUrl)}
              >
                <Copy size={13} strokeWidth={1.75} />
                <span>{copiedKey === 'sc-post' ? 'Copied' : 'POST URL'}</span>
              </button>
            </div>
            <div className="settings-copy-row">
              <code className="settings-code-line">GET {shortcutTodayUrl}</code>
              <button
                type="button"
                className="subtle-pill-btn"
                onClick={() => handleCopy('sc-get', shortcutTodayUrl)}
              >
                <Copy size={13} strokeWidth={1.75} />
                <span>{copiedKey === 'sc-get' ? 'Copied' : 'Today URL'}</span>
              </button>
            </div>
            <div className="settings-snippet-head">
              <span>JSON Body Snippet (Bearer Authorization)</span>
              <button
                type="button"
                className="settings-text-btn"
                onClick={() => handleCopy('sc-json', shortcutBodySnippet)}
              >
                {copiedKey === 'sc-json' ? 'Copied JSON' : 'Copy JSON'}
              </button>
            </div>
            <pre className="settings-code-pre">{shortcutBodySnippet}</pre>
          </div>
        )}
      </section>

      {/* 4b. AI Assistant / MCP */}
      <section className="settings-section" aria-labelledby="settings-mcp-heading">
        <div className="settings-section-kicker" id="settings-mcp-heading">
          AI Assistant / MCP
        </div>

        <div className="settings-row">
          <div className="settings-row-main">
            <div className="settings-row-icon">
              <Sparkles size={17} strokeWidth={1.75} />
            </div>
            <div>
              <div className="settings-row-title">Streamable HTTP MCP Server</div>
              <div className="settings-row-sub">
                Reuses your active iOS Shortcuts bearer token to read today&apos;s schedule,
                inspect Inbox, create tasks, and complete blocks from Antigravity.
              </div>
            </div>
          </div>
        </div>

        <div className="settings-copy-row">
          <code className="settings-code-line">{mcpEndpointUrl}</code>
          <button
            type="button"
            className="subtle-pill-btn"
            onClick={() => handleCopy('mcp-url', mcpEndpointUrl)}
          >
            {copiedKey === 'mcp-url' ? (
              <Check size={13} strokeWidth={1.75} />
            ) : (
              <Copy size={13} strokeWidth={1.75} />
            )}
            <span>{copiedKey === 'mcp-url' ? 'Copied' : 'Endpoint'}</span>
          </button>
        </div>

        <div className="settings-snippet-head">
          <span>Antigravity MCP JSON</span>
          <button
            type="button"
            className="settings-text-btn"
            onClick={() => handleCopy('mcp-json', mcpConfigSnippet)}
          >
            {copiedKey === 'mcp-json' ? 'Copied JSON' : 'Copy Antigravity MCP JSON'}
          </button>
        </div>
        <pre className="settings-code-pre">{mcpConfigSnippet}</pre>
      </section>

      {/* 5. Preferences & Backup */}
      <section className="settings-section" aria-labelledby="settings-prefs-heading">
        <div className="settings-section-kicker" id="settings-prefs-heading">
          Preferences & Backup
        </div>

        <div className="settings-row">
          <div className="settings-row-main">
            <div className="settings-row-icon">
              <Globe size={17} strokeWidth={1.75} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <label className="settings-row-title" htmlFor="timezone-select">
                Timezone
              </label>
              <div className="settings-row-sub">
                Anchors recurring blocks cleanly across daylight saving changes
              </div>
            </div>
          </div>
          <select
            id="timezone-select"
            className="text-input settings-tz-select tnum"
            value={resolvedTimezone}
            onChange={(e) => onUpdateSettings({ timezone: e.target.value })}
          >
            {timezones.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>

        {energySettings && onUpdateEnergySettings && (
          <div className="settings-row">
            <div className="settings-row-main">
              <div className="settings-row-icon">
                <Zap size={17} strokeWidth={1.75} />
              </div>
              <div>
                <div className="settings-row-title">Energy Monitor</div>
                <div className="settings-row-sub tnum">
                  Daily capacity ring ({energySettings.dailyLimit} pts limit)
                </div>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={energySettings.enabled}
              aria-label="Toggle Energy Monitor"
              className={`sky-switch ${energySettings.enabled ? 'on' : ''}`}
              onClick={() =>
                onUpdateEnergySettings({ enabled: !energySettings.enabled })
              }
            >
              <span className="sky-switch-thumb" />
            </button>
          </div>
        )}

        <div className="form-grid-2" style={{ paddingTop: 6 }}>
          <div className="field-group">
            <label className="field-label" htmlFor="day-start-select">
              Timeline Starts
            </label>
            <select
              id="day-start-select"
              className="text-input tnum"
              value={settings.dayStartHour}
              onChange={(e) =>
                onUpdateSettings({
                  dayStartHour: Math.min(Number(e.target.value), settings.dayEndHour - 2),
                })
              }
            >
              {[5, 6, 7, 8, 9, 10].map((h) => (
                <option key={h} value={h}>
                  {h}:00 AM
                </option>
              ))}
            </select>
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="day-end-select">
              Timeline Ends
            </label>
            <select
              id="day-end-select"
              className="text-input tnum"
              value={settings.dayEndHour}
              onChange={(e) =>
                onUpdateSettings({
                  dayEndHour: Math.max(Number(e.target.value), settings.dayStartHour + 2),
                })
              }
            >
              {[18, 19, 20, 21, 22, 23, 24].map((h) => (
                <option key={h} value={h}>
                  {h === 24 ? '12:00 AM' : `${h - 12}:00 PM`}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="settings-actions-inline" style={{ paddingTop: 8 }}>
          <button type="button" className="ghost-btn" onClick={onExportBackup}>
            <Download size={14} strokeWidth={1.75} />
            <span>Export JSON Backup</span>
          </button>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={14} strokeWidth={1.75} />
            <span>Import Backup</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImportBackup(file);
              e.target.value = '';
            }}
          />
        </div>
      </section>
    </div>
  );
}
