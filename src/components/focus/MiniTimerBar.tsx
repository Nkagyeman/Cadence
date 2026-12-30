import { Pause, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  formatTimer,
  getRemainingMs,
  type FocusTimerState,
} from '../../lib/focus/timer';

interface MiniTimerBarProps {
  timerState: FocusTimerState;
  onOpenFocus: () => void;
  onTogglePauseResume: () => void;
}

export function MiniTimerBar({
  timerState,
  onOpenFocus,
  onTogglePauseResume,
}: MiniTimerBarProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const sync = () => setNowMs(Date.now());
    const interval =
      timerState.status === 'running' ? window.setInterval(sync, 250) : null;
    window.addEventListener('visibilitychange', sync);
    return () => {
      if (interval !== null) window.clearInterval(interval);
      window.removeEventListener('visibilitychange', sync);
    };
  }, [timerState.status]);

  if (timerState.status !== 'running' && timerState.status !== 'paused') {
    return null;
  }

  const remainingMs = getRemainingMs(timerState, nowMs);
  const dotColor = timerState.mode === 'focus' ? '#38A3E0' : '#2FA58E';
  const title =
    timerState.linkedBlock?.title ||
    (timerState.mode === 'focus' ? 'Focus Session' : 'Break');

  return (
    <div className="mini-timer-dock" role="region" aria-label="Active focus timer bar">
      <div className="mini-timer-pill">
        <button
          type="button"
          className="mini-timer-link"
          onClick={onOpenFocus}
        >
          <span className="mini-timer-dot" style={{ backgroundColor: dotColor }} />
          <span className="mini-timer-title">{title}</span>
          <span className="mini-timer-clock tnum">{formatTimer(remainingMs)}</span>
        </button>

        <button
          type="button"
          className="mini-timer-toggle"
          aria-label={
            timerState.status === 'running' ? 'Pause timer' : 'Resume timer'
          }
          onClick={onTogglePauseResume}
        >
          {timerState.status === 'running' ? (
            <Pause size={14} strokeWidth={2} />
          ) : (
            <Play size={14} strokeWidth={2} />
          )}
        </button>
      </div>
    </div>
  );
}
