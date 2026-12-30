import {
  Check,
  ChevronDown,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { createElement, useEffect, useRef, useState } from 'react';
import {
  formatTimer,
  getProgressRatio,
  getRemainingMs,
  type FocusMode,
  type FocusTimerState,
  type LinkedFocusBlock,
} from '../../lib/focus/timer';
import { COLOR_TOKEN_STYLES, getIconComponent } from '../../lib/schedule';
import type { Task } from '../../types';
import { formatDuration } from '../../utils/date';
import { playGentleChime } from '../../utils/reminders';

interface FocusViewProps {
  timerState: FocusTimerState;
  todayTasks: Task[];
  soundEnabled: boolean;
  onStartOrResume: () => void;
  onPause: () => void;
  onReset: () => void;
  onCompleteOrSkip: () => void;
  onSwitchMode: (mode: FocusMode, minutes?: number) => void;
  onSelectBlock: (block: LinkedFocusBlock | null) => void;
  onMarkBlockDone: (taskId: string) => void;
  onToggleSound: () => void;
}

const MODE_LABEL: Record<FocusMode, string> = {
  focus: 'Focus',
  short_break: 'Short Break',
  long_break: 'Long Break',
};

const PRESET_OPTIONS: Array<{
  key: string;
  label: string;
  mode: FocusMode;
  minutes: number;
}> = [
  { key: 'focus-25', label: '25m', mode: 'focus', minutes: 25 },
  { key: 'focus-45', label: '45m', mode: 'focus', minutes: 45 },
  { key: 'focus-60', label: '60m', mode: 'focus', minutes: 60 },
  { key: 'short-5', label: '5m Break', mode: 'short_break', minutes: 5 },
  { key: 'long-15', label: '15m Break', mode: 'long_break', minutes: 15 },
];

export function FocusView({
  timerState,
  todayTasks,
  soundEnabled,
  onStartOrResume,
  onPause,
  onReset,
  onCompleteOrSkip,
  onSwitchMode,
  onSelectBlock,
  onMarkBlockDone,
  onToggleSound,
}: FocusViewProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showBlockPicker, setShowBlockPicker] = useState(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  // Sync wall-clock countdown + visibilitychange instant catch-up
  useEffect(() => {
    const updateNow = () => setNowMs(Date.now());
    const interval =
      timerState.status === 'running'
        ? window.setInterval(updateNow, 250)
        : null;
    const onVis = () => {
      if (document.visibilityState === 'visible') updateNow();
    };
    window.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', updateNow);
    return () => {
      if (interval !== null) window.clearInterval(interval);
      window.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', updateNow);
    };
  }, [timerState.status]);

  // Screen Wake Lock while Focus timer is running
  useEffect(() => {
    let active = true;
    const navWithWakeLock = navigator as Navigator & {
      wakeLock?: {
        request: (type: 'screen') => Promise<{ release: () => Promise<void> }>;
      };
    };

    const requestLock = async () => {
      if (!active || timerState.status !== 'running') return;
      if (!navWithWakeLock.wakeLock) return;
      try {
        wakeLockRef.current = await navWithWakeLock.wakeLock.request('screen');
      } catch {
        // Ignore browser permission/battery-saver rejection
      }
    };

    const releaseLock = async () => {
      const sentinel = wakeLockRef.current;
      wakeLockRef.current = null;
      if (sentinel) {
        await sentinel.release().catch(() => undefined);
      }
    };

    if (timerState.status === 'running') {
      void requestLock();
    } else {
      void releaseLock();
    }

    const onVis = () => {
      if (document.visibilityState === 'visible' && timerState.status === 'running') {
        void requestLock();
      }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
      void releaseLock();
    };
  }, [timerState.status]);

  const remainingMs = getRemainingMs(timerState, nowMs);
  const progress = getProgressRatio(timerState, nowMs);

  const size = 244;
  const strokeWidth = 7;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  const isBreak = timerState.mode !== 'focus';
  const ringColor = isBreak ? '#2FA58E' : '#38A3E0';
  const trackColor = isBreak ? '#E6F5F1' : '#E8F4FC';

  const linkedStyle = timerState.linkedBlock
    ? COLOR_TOKEN_STYLES[timerState.linkedBlock.colorToken ?? 'sky']
    : COLOR_TOKEN_STYLES.sky;

  const openTodayBlocks = todayTasks.filter(
    (t) => !t.completed && t.scheduledDate !== null && t.startMinutes !== null
  );

  const activePresetKey =
    timerState.mode === 'short_break'
      ? 'short-5'
      : timerState.mode === 'long_break'
        ? 'long-15'
        : `focus-${timerState.focusMinutesPreset}`;

  return (
    <div className="focus-view">
      {/* Linked Block Selector Pill */}
      <div className="focus-block-anchor">
        <button
          type="button"
          className="focus-linked-pill"
          aria-expanded={showBlockPicker}
          onClick={() => setShowBlockPicker((s) => !s)}
        >
          {timerState.linkedBlock ? (
            <>
              <span
                className="focus-linked-icon"
                style={{
                  backgroundColor: linkedStyle.wash,
                  color: linkedStyle.solid,
                }}
              >
                {createElement(getIconComponent(timerState.linkedBlock.iconKey), {
                  size: 13,
                  strokeWidth: 1.75,
                })}
              </span>
              <span className="focus-linked-title">
                {timerState.linkedBlock.title}
              </span>
            </>
          ) : (
            <>
              <Sparkles size={14} strokeWidth={1.75} style={{ color: 'var(--sky-primary)' }} />
              <span>Free Focus · Link block</span>
            </>
          )}
          <ChevronDown size={14} strokeWidth={1.75} style={{ color: 'var(--ink-muted)' }} />
        </button>

        {showBlockPicker && (
          <div className="focus-block-popover" role="listbox" aria-label="Link timeline block">
            <button
              type="button"
              className={`focus-pick-row ${!timerState.linkedBlock ? 'active' : ''}`}
              onClick={() => {
                onSelectBlock(null);
                setShowBlockPicker(false);
              }}
            >
              <span>Free Focus (Unlinked)</span>
            </button>
            {openTodayBlocks.map((task) => (
              <button
                key={task.id}
                type="button"
                className={`focus-pick-row ${
                  timerState.linkedBlock?.id === task.id ? 'active' : ''
                }`}
                onClick={() => {
                  onSelectBlock({
                    id: task.id,
                    title: task.title,
                    iconKey: task.iconKey,
                    colorToken: task.colorToken,
                    durationMinutes: task.durationMinutes,
                  });
                  setShowBlockPicker(false);
                }}
              >
                <span className="focus-pick-name">{task.title}</span>
                <span className="tnum settings-muted-meta">
                  {formatDuration(task.durationMinutes)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Circular Countdown Ring */}
      <div className="focus-ring-wrap">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="focus-ring-svg"
          role="img"
          aria-label={`${MODE_LABEL[timerState.mode]} countdown ${formatTimer(remainingMs)}`}
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={trackColor}
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={ringColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: 'stroke-dashoffset 220ms linear, stroke 180ms ease-out' }}
          />
        </svg>

        <div className="focus-ring-center">
          <span className="focus-mode-label">{MODE_LABEL[timerState.mode]}</span>
          <span className="focus-clock tnum">{formatTimer(remainingMs)}</span>
          <span className="focus-session-count tnum">
            {timerState.completedPomodorosToday} completed today
          </span>
        </div>
      </div>

      {/* Completion Action Bar */}
      {timerState.status === 'completed' && (
        <div className="focus-complete-actions">
          {timerState.linkedBlock && (
            <button
              type="button"
              className="sky-btn"
              onClick={() => onMarkBlockDone(timerState.linkedBlock!.id)}
            >
              <Check size={15} strokeWidth={2} />
              <span>Mark block done</span>
            </button>
          )}
          <button
            type="button"
            className="subtle-pill-btn"
            onClick={() =>
              onSwitchMode(timerState.mode === 'focus' ? 'short_break' : 'focus')
            }
          >
            <span>
              {timerState.mode === 'focus' ? 'Start 5m break' : 'Back to focus'}
            </span>
          </button>
        </div>
      )}

      {/* Three Flat Circular Controls */}
      <div className="focus-controls">
        <button
          type="button"
          className="focus-circle-btn secondary"
          aria-label="Reset timer"
          onClick={onReset}
        >
          <RotateCcw size={20} strokeWidth={1.75} />
        </button>

        <button
          type="button"
          className="focus-circle-btn primary"
          aria-label={timerState.status === 'running' ? 'Pause focus timer' : 'Start focus timer'}
          style={{ backgroundColor: ringColor }}
          onClick={() => {
            if (timerState.status === 'running') {
              onPause();
            } else {
              if (soundEnabled) {
                // Unlock Web Audio context softly on user interaction gesture
                try {
                  const AudioCtx = window.AudioContext;
                  if (AudioCtx) {
                    const ctx = new AudioCtx();
                    void ctx.close();
                  }
                } catch {
                  // Ignore audio unlock restrictions
                }
              }
              onStartOrResume();
            }
          }}
        >
          {timerState.status === 'running' ? (
            <Pause size={24} strokeWidth={2} />
          ) : (
            <Play size={24} strokeWidth={2} style={{ marginLeft: 2 }} />
          )}
        </button>

        <button
          type="button"
          className="focus-circle-btn secondary"
          aria-label="Complete or skip phase"
          onClick={() => {
            if (soundEnabled) playGentleChime();
            onCompleteOrSkip();
          }}
        >
          <SkipForward size={20} strokeWidth={1.75} />
        </button>
      </div>

      {/* Mode & Preset Selector + Quiet Audio Chime Toggle */}
      <div className="focus-presets-wrap">
        <div className="focus-presets-row" role="group" aria-label="Timer presets">
          {PRESET_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              className={`chip-btn tnum ${activePresetKey === opt.key ? 'active' : ''}`}
              onClick={() => onSwitchMode(opt.mode, opt.minutes)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="settings-text-btn"
          onClick={onToggleSound}
          aria-label={soundEnabled ? 'Mute completion chime' : 'Enable completion chime'}
          style={{ color: 'var(--ink-secondary)', fontSize: 12.5 }}
        >
          {soundEnabled ? (
            <Volume2 size={14} strokeWidth={1.75} />
          ) : (
            <VolumeX size={14} strokeWidth={1.75} />
          )}
          <span>{soundEnabled ? 'Completion chime on' : 'Chime muted'}</span>
        </button>
      </div>
    </div>
  );
}
