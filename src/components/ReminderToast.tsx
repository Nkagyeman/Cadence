import { Bell, Check, Clock, X } from 'lucide-react';
import type { DueReminder } from '../types';

interface ReminderToastProps {
  reminders: DueReminder[];
  onComplete: (reminder: DueReminder) => void;
  onSnooze: (reminder: DueReminder, minutes: number) => void;
  onDismiss: (reminder: DueReminder) => void;
}

export function ReminderToast({
  reminders,
  onComplete,
  onSnooze,
  onDismiss,
}: ReminderToastProps) {
  if (reminders.length === 0) return null;

  return (
    <div className="reminder-stack" role="status" aria-live="polite">
      {reminders.map((rem) => (
        <div key={rem.key} className="reminder-toast">
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9 }}>
              <Bell
                size={16}
                strokeWidth={1.75}
                style={{ marginTop: 2, color: 'var(--sky-primary)', flexShrink: 0 }}
              />
              <div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{rem.title}</div>
                <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                  {rem.body}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(rem)}
              aria-label="Dismiss reminder"
              className="header-icon-btn"
              style={{ width: 28, height: 28 }}
            >
              <X size={15} strokeWidth={1.75} />
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="sky-btn"
              onClick={() => onComplete(rem)}
              style={{ flex: 1, minHeight: 34, fontSize: 12.5 }}
            >
              <Check size={14} strokeWidth={2} />
              <span>Mark Done</span>
            </button>
            {rem.kind === 'task' && (
              <button
                type="button"
                className="ghost-btn"
                onClick={() => onSnooze(rem, 15)}
                style={{ minHeight: 34, fontSize: 12.5 }}
              >
                <Clock size={13} strokeWidth={1.75} />
                <span>Shift +15m</span>
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
