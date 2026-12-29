import { Check, Pause, Play, Plus, Square } from 'lucide-react';
import type { ActiveFocusSession } from '../types';

interface FocusBannerProps {
  session: ActiveFocusSession;
  onTogglePause: () => void;
  onAddFiveMinutes: () => void;
  onCompleteTask: () => void;
  onStop: () => void;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function FocusBanner({
  session,
  onTogglePause,
  onAddFiveMinutes,
  onCompleteTask,
  onStop,
}: FocusBannerProps) {
  return (
    <div className="focus-bar" role="region" aria-label="Active focus timer">
      <div style={{ minWidth: 0 }}>
        <div
          style={{
            fontSize: 11,
            fontWeight: 600,
            color: 'var(--sky-deep)',
            letterSpacing: '0.03em',
          }}
        >
          Focus Session
        </div>
        <div
          style={{
            fontSize: 14,
            fontWeight: 600,
            color: 'var(--ink-primary)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {session.taskTitle}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        <span
          className="tnum"
          style={{
            fontSize: 17,
            fontWeight: 700,
            color: 'var(--ink-primary)',
            marginRight: 4,
          }}
        >
          {formatClock(session.remainingSeconds)}
        </span>
        <button
          type="button"
          className="ghost-btn"
          style={{ minHeight: 32, padding: '0 9px' }}
          onClick={onTogglePause}
          aria-label={session.running ? 'Pause focus timer' : 'Resume focus timer'}
        >
          {session.running ? (
            <Pause size={14} strokeWidth={1.75} />
          ) : (
            <Play size={14} strokeWidth={1.75} />
          )}
        </button>
        <button
          type="button"
          className="ghost-btn"
          style={{ minHeight: 32, padding: '0 10px' }}
          onClick={onAddFiveMinutes}
          title="Add 5 minutes"
          aria-label="Add 5 minutes"
        >
          <Plus size={13} strokeWidth={1.75} />
          <span>5m</span>
        </button>
        <button
          type="button"
          className="sky-btn"
          style={{ minHeight: 32, padding: '0 12px', fontSize: 12.5 }}
          onClick={onCompleteTask}
          aria-label="Complete focused task"
        >
          <Check size={14} strokeWidth={2} />
          <span>Done</span>
        </button>
        <button
          type="button"
          className="ghost-btn"
          style={{ minHeight: 32, padding: '0 9px' }}
          onClick={onStop}
          aria-label="End focus session"
        >
          <Square size={13} strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}
