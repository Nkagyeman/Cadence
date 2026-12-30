import type { CategoryColorToken } from '../schedule/types.js';

export type FocusMode = 'focus' | 'short_break' | 'long_break';
export type FocusStatus = 'idle' | 'running' | 'paused' | 'completed';

export interface LinkedFocusBlock {
  id: string;
  title: string;
  iconKey?: string | null;
  colorToken?: CategoryColorToken;
  durationMinutes: number;
}

export interface FocusTimerState {
  mode: FocusMode;
  status: FocusStatus;
  totalDurationMs: number;
  remainingMsOnPause: number;
  targetEndMs: number | null;
  linkedBlock: LinkedFocusBlock | null;
  completedPomodorosToday: number;
  completedDateKey: string;
  focusMinutesPreset: number;
}

export interface FocusSessionLog {
  id: string;
  blockId: string | null;
  blockTitle: string | null;
  mode: FocusMode;
  durationMinutes: number;
  completedAt: string;
  dateKey: string;
}

export interface FocusLogRepository {
  listLogs(): FocusSessionLog[];
  appendLog(log: FocusSessionLog): void;
}

export const FOCUS_TIMER_STORAGE_KEY = 'cadence.focusTimer.v1';
export const FOCUS_LOGS_STORAGE_KEY = 'cadence.focusLogs.v1';

export const localStorageFocusLogRepository: FocusLogRepository = {
  listLogs(): FocusSessionLog[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(FOCUS_LOGS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as FocusSessionLog[]) : [];
    } catch {
      return [];
    }
  },
  appendLog(log: FocusSessionLog): void {
    if (typeof window === 'undefined') return;
    try {
      const existing = localStorageFocusLogRepository.listLogs();
      const next = [log, ...existing].slice(0, 500);
      window.localStorage.setItem(FOCUS_LOGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors cleanly
    }
  },
};

export function createInitialFocusTimerState(
  todayDateKey: string,
  focusMinutes = 25
): FocusTimerState {
  const safeMin = Math.max(1, Math.min(240, Math.round(focusMinutes)));
  return {
    mode: 'focus',
    status: 'idle',
    totalDurationMs: safeMin * 60_000,
    remainingMsOnPause: safeMin * 60_000,
    targetEndMs: null,
    linkedBlock: null,
    completedPomodorosToday: 0,
    completedDateKey: todayDateKey,
    focusMinutesPreset: safeMin,
  };
}

export function normalizeFocusTimerForDay(
  state: FocusTimerState,
  todayDateKey: string
): FocusTimerState {
  if (state.completedDateKey === todayDateKey) return state;
  return {
    ...state,
    completedPomodorosToday: 0,
    completedDateKey: todayDateKey,
  };
}

/**
 * Computes drift-free remaining milliseconds from wall-clock targetEndMs.
 */
export function getRemainingMs(state: FocusTimerState, nowMs: number): number {
  if (state.status === 'running' && state.targetEndMs !== null) {
    return Math.max(0, state.targetEndMs - nowMs);
  }
  if (state.status === 'paused') {
    return Math.max(0, state.remainingMsOnPause);
  }
  if (state.status === 'completed') {
    return 0;
  }
  return Math.max(0, state.totalDurationMs);
}

/**
 * Clamped [0, 1] progress ratio for SVG circular ring strokes.
 */
export function getProgressRatio(state: FocusTimerState, nowMs: number): number {
  if (state.totalDurationMs <= 0) return 0;
  const remaining = getRemainingMs(state, nowMs);
  const ratio = (state.totalDurationMs - remaining) / state.totalDurationMs;
  return Math.min(1, Math.max(0, ratio));
}

export function formatTimer(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function startTimer(
  state: FocusTimerState,
  nowMs: number,
  linkedBlock?: LinkedFocusBlock | null,
  customMinutes?: number
): FocusTimerState {
  const baseMinutes =
    customMinutes ??
    (state.mode === 'focus'
      ? state.focusMinutesPreset
      : state.mode === 'short_break'
        ? 5
        : 15);
  const totalMs = Math.max(1, Math.round(baseMinutes)) * 60_000;
  return {
    ...state,
    status: 'running',
    totalDurationMs: totalMs,
    remainingMsOnPause: totalMs,
    targetEndMs: nowMs + totalMs,
    linkedBlock: linkedBlock !== undefined ? linkedBlock : state.linkedBlock,
    focusMinutesPreset:
      state.mode === 'focus' && customMinutes ? customMinutes : state.focusMinutesPreset,
  };
}

export function pauseTimer(state: FocusTimerState, nowMs: number): FocusTimerState {
  if (state.status !== 'running') return state;
  const remaining = getRemainingMs(state, nowMs);
  return {
    ...state,
    status: 'paused',
    remainingMsOnPause: remaining,
    targetEndMs: null,
  };
}

export function resumeTimer(state: FocusTimerState, nowMs: number): FocusTimerState {
  if (state.status !== 'paused') return state;
  const remaining = Math.max(0, state.remainingMsOnPause);
  if (remaining === 0) {
    return {
      ...state,
      status: 'completed',
      remainingMsOnPause: 0,
      targetEndMs: null,
    };
  }
  return {
    ...state,
    status: 'running',
    targetEndMs: nowMs + remaining,
  };
}

export function resetTimer(state: FocusTimerState): FocusTimerState {
  return {
    ...state,
    status: 'idle',
    remainingMsOnPause: state.totalDurationMs,
    targetEndMs: null,
  };
}

export function switchMode(
  state: FocusTimerState,
  mode: FocusMode,
  presetMinutes?: number
): FocusTimerState {
  const minutes =
    presetMinutes ??
    (mode === 'focus'
      ? state.focusMinutesPreset
      : mode === 'short_break'
        ? 5
        : 15);
  const safeMin = Math.max(1, Math.min(240, Math.round(minutes)));
  const totalMs = safeMin * 60_000;

  return {
    ...state,
    mode,
    status: 'idle',
    totalDurationMs: totalMs,
    remainingMsOnPause: totalMs,
    targetEndMs: null,
    focusMinutesPreset: mode === 'focus' ? safeMin : state.focusMinutesPreset,
  };
}

export function completeTimer(
  state: FocusTimerState,
  todayDateKey: string
): FocusTimerState {
  const normalized = normalizeFocusTimerForDay(state, todayDateKey);
  const bumpCount = normalized.mode === 'focus' ? 1 : 0;
  return {
    ...normalized,
    status: 'completed',
    remainingMsOnPause: 0,
    targetEndMs: null,
    completedPomodorosToday: normalized.completedPomodorosToday + bumpCount,
  };
}

export function syncTimerTick(
  state: FocusTimerState,
  nowMs: number,
  todayDateKey: string
): { nextState: FocusTimerState; justCompleted: boolean } {
  if (state.status !== 'running' || state.targetEndMs === null) {
    return { nextState: state, justCompleted: false };
  }
  if (nowMs >= state.targetEndMs) {
    return {
      nextState: completeTimer(state, todayDateKey),
      justCompleted: true,
    };
  }
  return { nextState: state, justCompleted: false };
}
