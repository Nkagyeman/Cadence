import {
  Bell,
  CalendarArrowUp,
  CheckCircle2,
  Download,
  Share,
  Smartphone,
  Upload,
  Volume2,
} from 'lucide-react';
import { useRef } from 'react';
import type { AppSettings, Habit, Task } from '../types';
import { formatMinutes, toDateKey } from '../utils/date';
import { downloadIcsFile } from '../utils/ics';
import { playGentleChime } from '../utils/reminders';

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
}: AlertsViewProps) {
  const todayKey = toDateKey();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const upcomingTaskReminders = tasks
    .filter(
      (t) =>
        !t.completed &&
        t.scheduledDate === todayKey &&
        t.startMinutes !== null &&
        t.reminderMinutesBefore !== null
    )
    .sort((a, b) => (a.startMinutes ?? 0) - (b.startMinutes ?? 0));

  const activeHabitReminders = habits
    .filter((h) => h.reminderEnabled && h.targetTimeMinutes !== null)
    .sort((a, b) => (a.targetTimeMinutes ?? 0) - (b.targetTimeMinutes ?? 0));

  const scheduledOpenCount = tasks.filter(
    (t) => !t.completed && t.scheduledDate !== null && t.startMinutes !== null
  ).length;

  return (
    <div className="view-body">
      {/* iPhone Home Screen Installation */}
      <section className="grouped-section">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontWeight: 700,
              fontSize: 15,
            }}
          >
            <Smartphone size={17} strokeWidth={1.75} style={{ color: 'var(--sky-primary)' }} />
            <span>iPhone App Mode</span>
          </div>
          {isStandalonePwa ? (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--sky-deep)',
              }}
            >
              <CheckCircle2 size={13} strokeWidth={1.75} /> Installed
            </span>
          ) : (
            <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
              Browser Tab
            </span>
          )}
        </div>

        {isStandalonePwa ? (
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)' }}>
            Running full-screen from your iPhone Home Screen with offline support.
          </p>
        ) : (
          <ol
            style={{
              margin: 0,
              paddingLeft: 18,
              fontSize: 13.5,
              color: 'var(--ink-secondary)',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <li>
              Open this page in <strong>Safari</strong> on your iPhone.
            </li>
            <li>
              Tap the <Share size={12} strokeWidth={1.75} style={{ verticalAlign: 'middle' }} />{' '}
              <strong>Share</strong> button at the bottom of Safari.
            </li>
            <li>
              Tap <strong>Add to Home Screen</strong> for a fullscreen app icon.
            </li>
          </ol>
        )}
      </section>

      {/* Reminders & Notification Controls */}
      <section className="grouped-section">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontWeight: 700,
              fontSize: 15,
            }}
          >
            <Bell size={17} strokeWidth={1.75} style={{ color: 'var(--sky-primary)' }} />
            <span>Reminders & Alerts</span>
          </div>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)' }}>
            {notificationPermission === 'granted'
              ? 'Alerts Allowed'
              : notificationPermission === 'denied'
                ? 'Blocked in Settings'
                : notificationPermission === 'unsupported'
                  ? 'In-App Only'
                  : 'Permission Needed'}
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {notificationPermission !== 'granted' &&
            notificationPermission !== 'unsupported' && (
              <button
                type="button"
                className="sky-btn"
                onClick={onRequestNotificationPermission}
              >
                <Bell size={14} strokeWidth={1.75} />
                <span>Enable System Notifications</span>
              </button>
            )}
          <button
            type="button"
            className="ghost-btn"
            onClick={() => {
              if (settings.soundEnabled) playGentleChime();
              onTestReminder();
            }}
          >
            <Volume2 size={14} strokeWidth={1.75} />
            <span>Test Alert</span>
          </button>
          <button
            type="button"
            className={`chip-btn ${settings.soundEnabled ? 'active' : ''}`}
            style={{
              minHeight: 36,
              padding: '0 12px',
              background: settings.soundEnabled ? undefined : 'var(--bg-subtle)',
            }}
            onClick={() => onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
          >
            Sound Chime: {settings.soundEnabled ? 'On' : 'Off'}
          </button>
        </div>

        <div className="quiet-well">
          <div style={{ fontSize: 13 }}>
            <div style={{ fontWeight: 600 }}>Apple Calendar Lock-Screen Alarms</div>
            <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
              Export scheduled blocks with alert triggers straight into iOS Calendar.
            </div>
          </div>
          <button
            type="button"
            className="subtle-pill-btn"
            disabled={scheduledOpenCount === 0}
            onClick={() => downloadIcsFile(tasks, `cadence-${todayKey}.ics`)}
          >
            <CalendarArrowUp size={14} strokeWidth={1.75} />
            <span className="tnum">Export .ics ({scheduledOpenCount})</span>
          </button>
        </div>
      </section>

      {/* Today's Scheduled Alerts */}
      <section className="grouped-section">
        <div className="section-heading" style={{ margin: 0 }}>
          <span>Today&apos;s Scheduled Reminders</span>
          <span className="tnum">
            {upcomingTaskReminders.length + activeHabitReminders.length}
          </span>
        </div>

        {upcomingTaskReminders.length === 0 && activeHabitReminders.length === 0 ? (
          <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
            No active reminders scheduled for today.
          </div>
        ) : (
          <div className="flat-list">
            {upcomingTaskReminders.map((t) => (
              <div
                key={t.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: 13.5,
                  padding: '9px 0',
                  borderBottom: '1px solid var(--border-hairline)',
                }}
              >
                <span>{t.title}</span>
                <span className="tnum" style={{ color: 'var(--ink-secondary)' }}>
                  {formatMinutes((t.startMinutes ?? 0) - (t.reminderMinutesBefore ?? 0))} (
                  {t.reminderMinutesBefore === 0
                    ? 'at start'
                    : `${t.reminderMinutesBefore}m prior`}
                  )
                </span>
              </div>
            ))}
            {activeHabitReminders.map((h) => (
              <div
                key={h.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: 13.5,
                  padding: '9px 0',
                  borderBottom: '1px solid var(--border-hairline)',
                }}
              >
                <span>Habit: {h.title}</span>
                <span className="tnum" style={{ color: 'var(--ink-secondary)' }}>
                  {formatMinutes(h.targetTimeMinutes ?? 0)} daily
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Schedule Hours & Backup */}
      <section className="grouped-section">
        <div className="section-heading" style={{ margin: 0 }}>
          <span>Schedule Hours & Backup</span>
        </div>

        <div className="form-grid-2">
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

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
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
