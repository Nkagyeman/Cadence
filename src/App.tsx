import {
  BarChart2,
  Bell,
  CalendarDays,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Flame,
  Layers,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Timer,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertsView } from './components/AlertsView';
import { FocusView } from './components/focus/FocusView';
import { MiniTimerBar } from './components/focus/MiniTimerBar';
import { HabitSheet } from './components/HabitSheet';
import { HabitsView } from './components/HabitsView';
import { ReminderToast } from './components/ReminderToast';
import { WeeklyReviewView } from './components/review/WeeklyReviewView';
import { AIIntakeSheet } from './components/sheets/AIIntakeSheet';
import { BlueprintSheet } from './components/sheets/BlueprintSheet';
import { ReplanSheet } from './components/sheets/ReplanSheet';
import {
  TaskSheet,
  type TaskSheetDeletePayload,
  type TaskSheetSavePayload,
} from './components/sheets/TaskSheet';
import { TasksView } from './components/TasksView';
import { DateJumpDrawer } from './components/timeline/DateJumpDrawer';
import { DesktopInboxRail } from './components/timeline/DesktopInboxRail';
import { EnergyAndAllDayStrip } from './components/timeline/EnergyAndAllDayStrip';
import { VerticalTimeline } from './components/timeline/VerticalTimeline';
import { UndoToast } from './components/UndoToast';
import { DEFAULT_SETTINGS } from './constants';
import { usePersistentState } from './hooks/usePersistentState';
import type { SanitizedIntakeDraft } from './lib/ai/sanitize';
import {
  completeTimer,
  createInitialFocusTimerState,
  FOCUS_TIMER_STORAGE_KEY,
  localStorageFocusLogRepository,
  pauseTimer,
  resetTimer,
  resumeTimer,
  startTimer,
  switchMode,
  syncTimerTick,
  type FocusMode,
  type FocusSessionLog,
  type FocusTimerState,
  type LinkedFocusBlock,
} from './lib/focus/timer';
import { getTodayDateKeyInTimezone } from './lib/habits/streaks';
import {
  buildRecurringExceptionPayload,
  calculateDailyEnergy,
  expandOccurrences,
  findOverdueItems,
  formatDurationEditorial,
  getDayBoundsUtc,
  minutesFromDayStart,
  minutesToHHMM,
  resolveColorTokenStyle,
  splitSeriesHelper,
  toScheduledItemsFromState,
  type ExpandedOccurrence,
  type OverdueOccurrenceItem,
  type ParsedQuickAdd,
  type QuickAddHistoryItem,
} from './lib/schedule';
import type {
  AppSettings,
  AppTab,
  BlueprintItemSnapshot,
  CreateRequestPayload,
  DayBlueprint,
  DueReminder,
  EnergySettingsState,
  Habit,
  Task,
  TaskCategory,
  UndoToastItem,
} from './types';
import {
  addDays,
  clampTimeSlot,
  formatMonthYear,
  getMinutesSinceMidnight,
  getWeekDays,
  parseDateKey,
  toDateKey,
} from './utils/date';
import { findDueReminders, playGentleChime } from './utils/reminders';
import { findNextOpenSlot, getChainedNextStartMinutes } from './utils/schedule';
import { toggleHabitDate } from './utils/streaks';

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const DEFAULT_ENERGY_SETTINGS: EnergySettingsState = {
  enabled: true,
  dailyLimit: 20,
  warningRatio: 0.85,
  weekdayOverrides: {},
};

const COLOR_TO_LEGACY_CATEGORY: Record<string, TaskCategory> = {
  sky: 'work',
  indigo: 'deep',
  mint: 'health',
  amber: 'errands',
  lavender: 'personal',
  coral: 'work',
};

const TAB_TO_PATH: Record<AppTab, string> = {
  today: '/',
  tasks: '/inbox',
  habits: '/habits',
  focus: '/focus',
  review: '/review',
  alerts: '/settings',
};

function resolveTabFromPathname(pathname: string): AppTab {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/inbox' || clean === '/tasks') return 'tasks';
  if (clean === '/habits') return 'habits';
  if (clean === '/focus') return 'focus';
  if (clean === '/review') return 'review';
  if (clean === '/settings' || clean === '/alerts') return 'alerts';
  return 'today';
}

const SEED_PURGE_FLAG = 'cadence.seed_purged.v1';

function purgeLegacySeedStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.localStorage.getItem(SEED_PURGE_FLAG) === '1') return;

    const rawTasks = window.localStorage.getItem('cadence.tasks.v1');
    if (rawTasks !== null) {
      const parsed = JSON.parse(rawTasks);
      if (Array.isArray(parsed)) {
        const cleaned = parsed.filter(
          (item) => !(item && typeof item.id === 'string' && item.id.startsWith('seed-task-'))
        );
        window.localStorage.setItem('cadence.tasks.v1', JSON.stringify(cleaned));
      }
    }

    const rawHabits = window.localStorage.getItem('cadence.habits.v1');
    if (rawHabits !== null) {
      const parsed = JSON.parse(rawHabits);
      if (Array.isArray(parsed)) {
        const cleaned = parsed.filter(
          (item) => !(item && typeof item.id === 'string' && item.id.startsWith('seed-habit-'))
        );
        window.localStorage.setItem('cadence.habits.v1', JSON.stringify(cleaned));
      }
    }

    window.localStorage.setItem(SEED_PURGE_FLAG, '1');
  } catch {
    // Ignore storage read/write restrictions
  }
}

export function App() {
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => {
    purgeLegacySeedStorage();
    return toDateKey();
  });
  const [tasks, setTasks] = usePersistentState<Task[]>('cadence.tasks.v1', []);
  const [habits, setHabits] = usePersistentState<Habit[]>('cadence.habits.v1', []);
  const [blueprints, setBlueprints] = usePersistentState<DayBlueprint[]>(
    'cadence.blueprints.v1',
    []
  );
  const [rawSettings, setRawSettings] = usePersistentState<AppSettings>(
    'cadence.settings.v1',
    DEFAULT_SETTINGS
  );
  const [rawEnergySettings, setRawEnergySettings] =
    usePersistentState<EnergySettingsState>(
      'cadence.energy.v1',
      DEFAULT_ENERGY_SETTINGS
    );

  const settings: AppSettings = useMemo(
    () => ({ ...DEFAULT_SETTINGS, ...rawSettings, theme: 'light' }),
    [rawSettings]
  );

  const energySettings: EnergySettingsState = useMemo(
    () => ({ ...DEFAULT_ENERGY_SETTINGS, ...rawEnergySettings }),
    [rawEnergySettings]
  );

  const timezone = useMemo(() => {
    if (settings.timezone) return settings.timezone;
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  }, [settings.timezone]);

  const setSettings = (
    updater: AppSettings | ((prev: AppSettings) => AppSettings)
  ) => {
    setRawSettings((prev) => {
      const merged = { ...DEFAULT_SETTINGS, ...prev, theme: 'light' as const };
      return typeof updater === 'function' ? updater(merged) : updater;
    });
  };

  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    if (typeof window === 'undefined') return 'today';
    return resolveTabFromPathname(window.location.pathname);
  });
  const [googleNotice, setGoogleNotice] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const status = new URLSearchParams(window.location.search).get('google');
    if (status === 'connected') return 'Google Calendar connected.';
    if (status === 'not_configured') {
      return 'Google OAuth environment keys are not configured yet.';
    }
    if (status === 'error') return 'Google Calendar authorization did not complete.';
    return null;
  });
  const [sheetTask, setSheetTask] = useState<Partial<Task> | null>(null);
  const [editingHabit, setEditingHabit] = useState<Partial<Habit> | null>(null);
  const [isDateJumpOpen, setIsDateJumpOpen] = useState(false);
  const [isBlueprintOpen, setIsBlueprintOpen] = useState(false);
  const [isReplanOpen, setIsReplanOpen] = useState(false);
  const [isAIIntakeOpen, setIsAIIntakeOpen] = useState(false);
  const [focusTimer, setFocusTimer] = usePersistentState<FocusTimerState>(
    FOCUS_TIMER_STORAGE_KEY,
    createInitialFocusTimerState(toDateKey(), 25)
  );
  const [focusLogs, setFocusLogs] = useState<FocusSessionLog[]>(() =>
    localStorageFocusLogRepository.listLogs()
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [activeReminders, setActiveReminders] = useState<DueReminder[]>([]);
  const [undoToast, setUndoToast] = useState<UndoToastItem | null>(null);
  const [lastScheduledEndByDate, setLastScheduledEndByDate] =
    usePersistentState<Record<string, number>>('cadence.lastEnd.v1', {});
  const [isScrolled, setIsScrolled] = useState(false);
  const dismissedKeysRef = useRef<Set<string>>(new Set());
  const undoTimerRef = useRef<number | null>(null);
  const weekTouchStartX = useRef<number | null>(null);

  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return Notification.permission;
  });

  const isStandalonePwa = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const nav = window.navigator as Navigator & { standalone?: boolean };
    return (
      window.matchMedia?.('(display-mode: standalone)').matches === true ||
      nav.standalone === true
    );
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'light');
  }, []);

  useEffect(() => {
    const onScroll = () => {
      setIsScrolled(window.scrollY > 4);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const showUndoToast = useCallback((message: string, onUndo: () => void) => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
    }
    const id = makeId('undo');
    setUndoToast({ id, message, onUndo });
    undoTimerRef.current = window.setTimeout(() => {
      setUndoToast((curr) => (curr?.id === id ? null : curr));
    }, 5000);
  }, []);

  const navigateTab = useCallback((nextTab: AppTab) => {
    setActiveTab(nextTab);
    if (typeof window !== 'undefined') {
      const targetPath = TAB_TO_PATH[nextTab] || '/';
      if (window.location.pathname !== targetPath) {
        window.history.pushState(null, '', targetPath);
      }
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setActiveTab(resolveTabFromPathname(window.location.pathname));
    };
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('popstate', onPopState);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const todayKey = useMemo(
    () => (timezone ? getTodayDateKeyInTimezone(timezone) : toDateKey()),
    [timezone]
  );

  const isFocusRunning = focusTimer.status === 'running';

  const appendCompletedFocusLog = useCallback(
    (snapshot: FocusTimerState) => {
      const mins = Math.max(1, Math.round(snapshot.totalDurationMs / 60_000));
      const log: FocusSessionLog = {
        id: makeId('focus'),
        blockId: snapshot.linkedBlock?.id ?? null,
        blockTitle: snapshot.linkedBlock?.title ?? null,
        mode: snapshot.mode,
        durationMinutes: mins,
        completedAt: new Date().toISOString(),
        dateKey: todayKey,
      };
      localStorageFocusLogRepository.appendLog(log);
      setFocusLogs(localStorageFocusLogRepository.listLogs());
    },
    [todayKey]
  );

  // Drift-resistant wall-clock focus completion watcher (with visibilitychange catch-up)
  useEffect(() => {
    if (!isFocusRunning) return;
    const checkCompletion = () => {
      setFocusTimer((prev) => {
        const { nextState, justCompleted } = syncTimerTick(
          prev,
          Date.now(),
          todayKey
        );
        if (justCompleted) {
          if (settings.soundEnabled) playGentleChime();
          queueMicrotask(() => appendCompletedFocusLog(nextState));
        }
        return justCompleted ? nextState : prev;
      });
    };

    checkCompletion();
    const interval = window.setInterval(checkCompletion, 500);
    const onVis = () => {
      if (document.visibilityState === 'visible') checkCompletion();
    };
    window.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('visibilitychange', onVis);
    };
  }, [
    isFocusRunning,
    todayKey,
    settings.soundEnabled,
    setFocusTimer,
    appendCompletedFocusLog,
  ]);

  // Background reminder checker
  useEffect(() => {
    const checkReminders = () => {
      const due = findDueReminders(
        tasks,
        habits,
        new Date(),
        dismissedKeysRef.current
      );
      if (due.length === 0) return;

      for (const item of due) {
        dismissedKeysRef.current.add(item.key);
        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          try {
            new Notification(item.title, {
              body: item.body,
              icon: '/icons/icon-192.png',
              tag: item.key,
            });
          } catch {
            // Fallback to in-app toast
          }
        }
      }

      if (settings.soundEnabled) playGentleChime();
      setActiveReminders((prev) => {
        const seen = new Set(prev.map((r) => r.key));
        return [...prev, ...due.filter((d) => !seen.has(d.key))];
      });
    };

    checkReminders();
    const interval = window.setInterval(checkReminders, 15000);
    return () => window.clearInterval(interval);
  }, [tasks, habits, settings.soundEnabled]);

  const monthYear = useMemo(
    () => formatMonthYear(selectedDateKey),
    [selectedDateKey]
  );
  const weekDays = useMemo(() => getWeekDays(selectedDateKey), [selectedDateKey]);

  const scheduledItems = useMemo(
    () => toScheduledItemsFromState(tasks, habits, timezone),
    [tasks, habits, timezone]
  );

  const selectedDayBounds = useMemo(
    () => getDayBoundsUtc(selectedDateKey, timezone),
    [selectedDateKey, timezone]
  );

  const dayOccurrences = useMemo(() => {
    return expandOccurrences(
      scheduledItems,
      selectedDayBounds.startAt,
      selectedDayBounds.endAt,
      timezone
    );
  }, [scheduledItems, selectedDayBounds, timezone]);

  const dayScheduledItems = useMemo(
    () =>
      dayOccurrences.map((o) => ({
        id: o.sourceId,
        title: o.title,
        completed: o.completed,
        dtstartLocal: o.localStart.slice(0, 19),
        timezone: o.timezone,
        durationMinutes: o.durationMinutes,
        isAllDay: o.isAllDay,
        energyLevel: o.energyLevel,
        energyPointsOverride: o.energyPointsOverride,
      })),
    [dayOccurrences]
  );

  const allDayOccurrences = useMemo(
    () => dayOccurrences.filter((o) => o.isAllDay),
    [dayOccurrences]
  );

  const anytimeHabits = useMemo(
    () => habits.filter((h) => h.targetTimeMinutes === null),
    [habits]
  );

  const energySummary = useMemo(() => {
    const weekday = parseDateKey(selectedDateKey).getDay();
    return calculateDailyEnergy(
      dayOccurrences.map((o) => ({
        id: o.instanceId,
        title: o.title,
        startAt: o.startAt,
        endAt: o.endAt,
        durationMinutes: o.durationMinutes,
        isAllDay: o.isAllDay,
        energyLevel: o.energyLevel,
        energyPointsOverride: o.energyPointsOverride,
      })),
      energySettings,
      weekday
    );
  }, [dayOccurrences, energySettings, selectedDateKey]);

  const categoryDotsByDate = useMemo(() => {
    const first = weekDays[0]?.dateKey ?? selectedDateKey;
    const last = weekDays[weekDays.length - 1]?.dateKey ?? selectedDateKey;
    const startBounds = getDayBoundsUtc(first, timezone);
    const endBounds = getDayBoundsUtc(last, timezone);
    const expanded = expandOccurrences(
      scheduledItems,
      startBounds.startAt,
      endBounds.endAt,
      timezone
    );

    const map: Record<string, string[]> = {};
    for (const occ of expanded) {
      if (occ.completed) continue;
      const dateKey = occ.localStart.slice(0, 10);
      const color = resolveColorTokenStyle(occ.colorToken).solid;
      const existing = map[dateKey] ?? [];
      if (existing.length < 3 && !existing.includes(color)) {
        map[dateKey] = [...existing, color];
      }
    }
    return map;
  }, [weekDays, selectedDateKey, scheduledItems, timezone]);

  const dayTasks = useMemo(() => {
    return tasks.filter(
      (t) =>
        t.scheduledDate === selectedDateKey &&
        t.startMinutes !== null &&
        !t.isAllDay &&
        !t.isCancelled
    );
  }, [tasks, selectedDateKey]);

  const unscheduledTasks = useMemo(() => {
    return tasks.filter(
      (t) => !t.completed && t.startMinutes === null && !t.isAllDay && !t.isCancelled
    );
  }, [tasks]);

  const overdueItems = useMemo(
    () => findOverdueItems(tasks, todayKey, timezone, 14),
    [tasks, todayKey, timezone]
  );

  const todayBusyBlocks = useMemo(() => {
    const bounds = getDayBoundsUtc(todayKey, timezone);
    return expandOccurrences(
      scheduledItems,
      bounds.startAt,
      bounds.endAt,
      timezone
    )
      .filter((o) => !o.isAllDay)
      .map((o) => ({
        id: o.instanceId,
        startAt: o.startAt,
        endAt: o.endAt,
      }));
  }, [scheduledItems, todayKey, timezone]);

  const recentHistory = useMemo<QuickAddHistoryItem[]>(() => {
    const seen = new Set<string>();
    const list: QuickAddHistoryItem[] = [];
    for (const t of tasks) {
      const k = t.title.trim().toLowerCase();
      if (!k || seen.has(k)) continue;
      seen.add(k);
      list.push({
        title: t.title,
        iconKey: t.iconKey,
        colorToken: t.colorToken,
        durationMinutes: t.durationMinutes,
        energyLevel: t.energyLevel,
        notificationOffsets: t.notificationOffsets,
      });
    }
    return list;
  }, [tasks]);

  const habitsRemainingToday = useMemo(() => {
    return habits.filter((h) => !h.completedDates.includes(todayKey)).length;
  }, [habits, todayKey]);

  const chainedStartMinutes = useMemo(() => {
    return getChainedNextStartMinutes(
      dayTasks,
      lastScheduledEndByDate[selectedDateKey],
      60,
      settings.dayStartHour * 60,
      settings.dayEndHour * 60
    );
  }, [
    dayTasks,
    lastScheduledEndByDate,
    selectedDateKey,
    settings.dayStartHour,
    settings.dayEndHour,
  ]);

  const recordChainedEnd = (
    dateKey: string | null,
    startMinutes: number | null,
    durationMinutes: number,
    isAllDay?: boolean
  ) => {
    if (!dateKey || startMinutes === null || isAllDay) return;
    setLastScheduledEndByDate((prev) => ({
      ...prev,
      [dateKey]: startMinutes + durationMinutes,
    }));
  };

  const handleRequestCreate = useCallback(
    (payload: CreateRequestPayload) => {
      setSheetTask({
        scheduledDate: payload.date,
        startMinutes: payload.isAllDay ? 0 : payload.startTime,
        durationMinutes: payload.durationMinutes,
        isAllDay: Boolean(payload.isAllDay),
        reminderMinutesBefore: payload.isAllDay ? null : 15,
      });
    },
    []
  );

  // Task handlers
  const handleToggleTask = useCallback(
    (taskId: string) => {
      const prevSnapshot = tasks;
      const target = tasks.find((t) => t.id === taskId);
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId
            ? {
                ...t,
                completed: !t.completed,
                completedAt: !t.completed ? new Date().toISOString() : undefined,
              }
            : t
        )
      );
      if (target) {
        showUndoToast(
          !target.completed ? `Completed "${target.title}"` : `Reopened "${target.title}"`,
          () => setTasks(prevSnapshot)
        );
      }
    },
    [tasks, setTasks, showUndoToast]
  );

  const upsertRecurringException = useCallback(
    (occ: ExpandedOccurrence, patch: Partial<Task>) => {
      const seriesId = occ.seriesId ?? occ.sourceId;
      const occurrenceKey = occ.occurrenceKey;
      if (!seriesId || !occurrenceKey) return;

      const master = tasks.find((t) => t.id === seriesId);
      if (!master) return;

      const existingIdx = tasks.findIndex(
        (t) =>
          t.isException &&
          t.seriesId === seriesId &&
          t.occurrenceKey === occurrenceKey
      );

      if (existingIdx >= 0) {
        setTasks((prev) =>
          prev.map((t, idx) => {
            if (idx !== existingIdx) return t;
            const nextStart =
              patch.startMinutes !== undefined ? patch.startMinutes : t.startMinutes;
            return {
              ...t,
              ...patch,
              dtstartLocal:
                nextStart !== null
                  ? `${selectedDateKey}T${minutesToHHMM(nextStart)}:00`
                  : t.dtstartLocal,
            };
          })
        );
      } else {
        const occStartMin = Math.round(
          minutesFromDayStart(occ.startAt, selectedDayBounds.startAt)
        );
        const payload = buildRecurringExceptionPayload({
          sourceTask: {
            ...master,
            startMinutes: occStartMin,
            durationMinutes: occ.durationMinutes,
            completed: occ.completed,
          },
          occurrenceKey,
          targetDateKey: selectedDateKey,
          patch,
        });
        const exceptionRow: Task = {
          ...payload,
          id: makeId('exc'),
          createdAt: new Date().toISOString(),
        };
        setTasks((prev) => [...prev, exceptionRow]);
      }
    },
    [tasks, selectedDateKey, selectedDayBounds.startAt, setTasks]
  );

  const handleSaveTaskSheet = ({ taskData, scope }: TaskSheetSavePayload) => {
    const prevSnapshot = tasks;

    // Editing a recurring occurrence with explicit split scope
    if (scope && (taskData.seriesId || taskData.rrule)) {
      const seriesId = taskData.seriesId ?? taskData.id;
      const master = tasks.find((t) => t.id === seriesId);

      if (master && scope === 'this_only' && taskData.occurrenceKey) {
        const existingExc = tasks.find(
          (t) =>
            t.isException &&
            t.seriesId === master.id &&
            t.occurrenceKey === taskData.occurrenceKey
        );
        if (existingExc) {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === existingExc.id ? { ...t, ...taskData, rrule: null } : t
            )
          );
        } else {
          const createdExc: Task = {
            ...taskData,
            id: makeId('exc'),
            rrule: null,
            seriesId: master.id,
            isException: true,
            createdAt: new Date().toISOString(),
          };
          setTasks((prev) => [...prev, createdExc]);
        }
        showUndoToast(`Updated "${taskData.title}"`, () => setTasks(prevSnapshot));
        setSheetTask(null);
        return;
      }

      if (master && scope === 'this_and_future') {
        const dateStr = taskData.scheduledDate ?? selectedDateKey;
        const startMin = taskData.startMinutes ?? 540;
        const splitResult = splitSeriesHelper({
          master: {
            id: master.id,
            title: master.title,
            completed: master.completed,
            rrule: master.rrule ?? null,
            timezone: master.timezone ?? timezone,
            dtstartLocal: master.dtstartLocal ?? null,
            durationMinutes: master.durationMinutes,
          },
          occurrenceKey: taskData.occurrenceKey ?? `${dateStr}T${minutesToHHMM(startMin)}`,
          occurrenceStartAt: `${dateStr}T${minutesToHHMM(startMin)}:00Z`,
          patch: {
            title: taskData.title,
            durationMinutes: taskData.durationMinutes,
            rrule: taskData.rrule ?? master.rrule,
          },
          mode: 'this_and_future',
        });

        if (splitResult.mode === 'this_and_future') {
          const newMaster: Task = {
            ...taskData,
            id: makeId('task'),
            seriesId: null,
            occurrenceKey: null,
            isException: false,
            rrule: taskData.rrule ?? master.rrule ?? null,
            createdAt: new Date().toISOString(),
          };
          setTasks((prev) => [
            ...prev.map((t) =>
              t.id === master.id ? { ...t, rrule: splitResult.masterUpdate.rrule } : t
            ),
            newMaster,
          ]);
          showUndoToast(`Updated future occurrences`, () => setTasks(prevSnapshot));
          setSheetTask(null);
          return;
        }
      }

      if (master && scope === 'all') {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === master.id
              ? {
                  ...t,
                  ...taskData,
                  id: master.id,
                  seriesId: null,
                  occurrenceKey: null,
                  isException: false,
                  rrule: taskData.rrule ?? master.rrule,
                }
              : t
          )
        );
        showUndoToast(`Updated all occurrences`, () => setTasks(prevSnapshot));
        setSheetTask(null);
        return;
      }
    }

    if (taskData.id) {
      setTasks((prev) =>
        prev.map((t) => (t.id === taskData.id ? { ...t, ...taskData } : t))
      );
    } else {
      const created: Task = {
        ...taskData,
        id: makeId('task'),
        createdAt: new Date().toISOString(),
      };
      setTasks((prev) => [created, ...prev]);
    }
    recordChainedEnd(
      taskData.scheduledDate,
      taskData.startMinutes,
      taskData.durationMinutes,
      taskData.isAllDay
    );
    setSheetTask(null);
  };

  const handleDeleteTaskSheet = ({
    taskId,
    seriesId,
    occurrenceKey,
    scope,
  }: TaskSheetDeletePayload) => {
    const prevSnapshot = tasks;
    const masterId = seriesId ?? taskId;

    if (scope === 'this_only' && seriesId && occurrenceKey) {
      const existingExc = tasks.find(
        (t) =>
          t.isException &&
          t.seriesId === seriesId &&
          t.occurrenceKey === occurrenceKey
      );
      if (existingExc) {
        setTasks((prev) =>
          prev.map((t) => (t.id === existingExc.id ? { ...t, isCancelled: true } : t))
        );
      } else {
        const master = tasks.find((t) => t.id === seriesId);
        if (master) {
          const cancelledExc: Task = {
            ...master,
            id: makeId('exc'),
            rrule: null,
            seriesId,
            occurrenceKey,
            isException: true,
            isCancelled: true,
            createdAt: new Date().toISOString(),
          };
          setTasks((prev) => [...prev, cancelledExc]);
        }
      }
      showUndoToast('Skipped occurrence', () => setTasks(prevSnapshot));
    } else if (scope === 'this_and_future' && seriesId) {
      const master = tasks.find((t) => t.id === seriesId);
      if (master?.rrule) {
        const datePart = occurrenceKey?.slice(0, 10) ?? selectedDateKey;
        const split = splitSeriesHelper({
          master: {
            id: master.id,
            title: master.title,
            completed: master.completed,
            rrule: master.rrule,
          },
          occurrenceKey: occurrenceKey ?? datePart,
          occurrenceStartAt: `${datePart}T00:00:00Z`,
          patch: {},
          mode: 'this_and_future',
        });
        if (split.mode === 'this_and_future') {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === master.id ? { ...t, rrule: split.masterUpdate.rrule } : t
            )
          );
        }
      }
      showUndoToast('Removed future occurrences', () => setTasks(prevSnapshot));
    } else {
      setTasks((prev) =>
        prev.filter((t) => t.id !== masterId && t.seriesId !== masterId)
      );
      showUndoToast('Deleted block', () => setTasks(prevSnapshot));
    }

    if (focusTimer.linkedBlock?.id === taskId) {
      setFocusTimer((prev) => ({ ...prev, linkedBlock: null }));
    }
    setSheetTask(null);
  };

  const handleToggleOccurrenceComplete = useCallback(
    (occ: ExpandedOccurrence) => {
      if (occ.sourceId.startsWith('habit:')) {
        const habitId = occ.sourceId.replace(/^habit:/, '').split(':')[0];
        const prevHabits = habits;
        setHabits((prev) =>
          prev.map((h) =>
            h.id === habitId
              ? { ...h, completedDates: toggleHabitDate(h.completedDates, selectedDateKey) }
              : h
          )
        );
        showUndoToast(
          !occ.completed ? `Completed "${occ.title}"` : `Reopened "${occ.title}"`,
          () => setHabits(prevHabits)
        );
        return;
      }

      if (occ.isRecurring) {
        const prevTasks = tasks;
        upsertRecurringException(occ, {
          completed: !occ.completed,
          completedAt: !occ.completed ? new Date().toISOString() : undefined,
        });
        showUndoToast(
          !occ.completed ? `Completed "${occ.title}"` : `Reopened "${occ.title}"`,
          () => setTasks(prevTasks)
        );
        return;
      }

      handleToggleTask(occ.sourceId);
    },
    [
      habits,
      tasks,
      selectedDateKey,
      setHabits,
      setTasks,
      upsertRecurringException,
      showUndoToast,
      handleToggleTask,
    ]
  );

  const handleMoveOccurrence = useCallback(
    (occ: ExpandedOccurrence, newStartMinutes: number) => {
      if (occ.sourceId.startsWith('habit:')) {
        const habitId = occ.sourceId.replace(/^habit:/, '').split(':')[0];
        const prevHabits = habits;
        setHabits((prev) =>
          prev.map((h) =>
            h.id === habitId ? { ...h, targetTimeMinutes: newStartMinutes } : h
          )
        );
        showUndoToast(
          `Moved to ${minutesToHHMM(newStartMinutes)}`,
          () => setHabits(prevHabits)
        );
        return;
      }

      const prevTasks = tasks;
      if (occ.isRecurring) {
        upsertRecurringException(occ, { startMinutes: newStartMinutes });
      } else {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === occ.sourceId
              ? {
                  ...t,
                  startMinutes: newStartMinutes,
                  dtstartLocal: `${selectedDateKey}T${minutesToHHMM(newStartMinutes)}:00`,
                }
              : t
          )
        );
      }
      showUndoToast(
        `Moved to ${minutesToHHMM(newStartMinutes)}`,
        () => setTasks(prevTasks)
      );
    },
    [habits, tasks, selectedDateKey, setHabits, setTasks, upsertRecurringException, showUndoToast]
  );

  const handleResizeOccurrence = useCallback(
    (occ: ExpandedOccurrence, newDurationMinutes: number) => {
      if (occ.sourceId.startsWith('habit:')) {
        const habitId = occ.sourceId.replace(/^habit:/, '').split(':')[0];
        const prevHabits = habits;
        setHabits((prev) =>
          prev.map((h) =>
            h.id === habitId ? { ...h, durationMinutes: newDurationMinutes } : h
          )
        );
        showUndoToast(
          `Resized to ${formatDurationEditorial(newDurationMinutes)}`,
          () => setHabits(prevHabits)
        );
        return;
      }

      const prevTasks = tasks;
      if (occ.isRecurring) {
        upsertRecurringException(occ, { durationMinutes: newDurationMinutes });
      } else {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === occ.sourceId ? { ...t, durationMinutes: newDurationMinutes } : t
          )
        );
      }
      showUndoToast(
        `Resized to ${formatDurationEditorial(newDurationMinutes)}`,
        () => setTasks(prevTasks)
      );
    },
    [habits, tasks, setHabits, setTasks, upsertRecurringException, showUndoToast]
  );

  const handleOpenOccurrence = useCallback(
    (occ: ExpandedOccurrence) => {
      if (occ.sourceId.startsWith('habit:')) {
        const habitId = occ.sourceId.replace(/^habit:/, '').split(':')[0];
        const habit = habits.find((h) => h.id === habitId);
        if (habit) setEditingHabit(habit);
        return;
      }

      if (occ.isRecurring) {
        const seriesId = occ.seriesId ?? occ.sourceId;
        const existingExc = tasks.find(
          (t) =>
            t.isException &&
            t.seriesId === seriesId &&
            t.occurrenceKey === occ.occurrenceKey
        );
        if (existingExc) {
          setSheetTask(existingExc);
          return;
        }
        const master = tasks.find((t) => t.id === seriesId);
        if (master) {
          const occStartMin = Math.round(
            minutesFromDayStart(occ.startAt, selectedDayBounds.startAt)
          );
          setSheetTask({
            ...master,
            id: master.id,
            seriesId,
            occurrenceKey: occ.occurrenceKey,
            scheduledDate: selectedDateKey,
            startMinutes: occStartMin,
            durationMinutes: occ.durationMinutes,
            completed: occ.completed,
          });
        }
        return;
      }

      const task = tasks.find((t) => t.id === occ.sourceId);
      if (task) setSheetTask(task);
    },
    [habits, tasks, selectedDateKey, selectedDayBounds.startAt]
  );

  const handleScheduleTaskAt = (taskId: string, startMinutes: number) => {
    const target = tasks.find((t) => t.id === taskId);
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? {
              ...t,
              scheduledDate: selectedDateKey,
              startMinutes,
              dtstartLocal: `${selectedDateKey}T${minutesToHHMM(startMinutes)}:00`,
              reminderMinutesBefore: t.reminderMinutesBefore ?? 15,
            }
          : t
      )
    );
    if (target) {
      recordChainedEnd(selectedDateKey, startMinutes, target.durationMinutes);
    }
  };

  const handleAutoScheduleTask = (taskId: string) => {
    const target = tasks.find((t) => t.id === taskId);
    if (!target) return;
    const minStart = settings.dayStartHour * 60;
    const maxEnd = settings.dayEndHour * 60;
    const preferred =
      lastScheduledEndByDate[selectedDateKey] ??
      (selectedDateKey === todayKey
        ? Math.max(minStart, getMinutesSinceMidnight() + 15)
        : 9 * 60);

    const slot = findNextOpenSlot(
      dayTasks,
      preferred,
      target.durationMinutes,
      minStart,
      maxEnd,
      habits
    );
    handleScheduleTaskAt(taskId, slot);
    setActiveTab('today');
  };

  const handleQuickAddParsed = (
    parsed: ParsedQuickAdd,
    scheduleDirectly: boolean
  ) => {
    const targetDate = parsed.date ?? todayKey;
    const isAllDay = scheduleDirectly && parsed.isAllDay;
    const isTimed = scheduleDirectly && !parsed.isAllDay;

    let slot = parsed.startTime;
    if (isTimed && slot === null) {
      const minStart = settings.dayStartHour * 60;
      const maxEnd = settings.dayEndHour * 60;
      const dateBlocks = tasks.filter(
        (t) => t.scheduledDate === targetDate && t.startMinutes !== null
      );
      slot = findNextOpenSlot(
        dateBlocks,
        targetDate === todayKey
          ? Math.max(minStart, getMinutesSinceMidnight() + 15)
          : minStart,
        parsed.durationMinutes ?? 30,
        minStart,
        maxEnd,
        habits
      );
    }

    const dur = parsed.durationMinutes ?? 30;
    const created: Task = {
      id: makeId('task'),
      title: parsed.cleanTitle,
      completed: false,
      priority: parsed.colorToken === 'coral' ? 'high' : 'normal',
      category: COLOR_TO_LEGACY_CATEGORY[parsed.colorToken] ?? 'work',
      scheduledDate: isAllDay || isTimed ? targetDate : null,
      startMinutes: isAllDay ? 0 : isTimed ? slot : null,
      durationMinutes: dur,
      reminderMinutesBefore:
        isTimed && parsed.notificationOffsets.length > 0
          ? ((parsed.notificationOffsets[0] === 0 ||
            parsed.notificationOffsets[0] === 5 ||
            parsed.notificationOffsets[0] === 15 ||
            parsed.notificationOffsets[0] === 30
              ? parsed.notificationOffsets[0]
              : 15) as Task['reminderMinutesBefore'])
          : isTimed
            ? 15
            : null,
      isAllDay,
      rrule: parsed.rrule,
      dtstartLocal:
        isAllDay || isTimed
          ? `${targetDate}T${isAllDay ? '00:00' : minutesToHHMM(slot ?? 540)}:00`
          : null,
      timezone,
      energyLevel: parsed.energyLevel ?? 0,
      iconKey: parsed.iconKey,
      colorToken: parsed.colorToken,
      notificationOffsets: parsed.notificationOffsets,
      createdAt: new Date().toISOString(),
    };
    setTasks((prev) => [created, ...prev]);
    if (isTimed && slot !== null) {
      recordChainedEnd(targetDate, slot, dur);
    }
  };

  // Blueprints & Duplicate Day handlers
  const handleSaveBlueprint = (name: string, items: BlueprintItemSnapshot[]) => {
    const bp: DayBlueprint = {
      id: makeId('bp'),
      name,
      items,
      createdAt: new Date().toISOString(),
    };
    setBlueprints((prev) => [bp, ...prev]);
    showUndoToast(`Saved blueprint "${name}"`, () =>
      setBlueprints((prev) => prev.filter((b) => b.id !== bp.id))
    );
  };

  const handleApplyBlueprintItems = (
    items: BlueprintItemSnapshot[],
    sourceLabel: string
  ) => {
    const prevSnapshot = tasks;
    const created: Task[] = items.map((item) => ({
      id: makeId('task'),
      title: item.title,
      notes: item.notes,
      completed: false,
      priority: item.priority,
      category: item.category,
      scheduledDate: selectedDateKey,
      startMinutes: item.isAllDay ? 0 : item.startMinutes,
      durationMinutes: item.durationMinutes,
      reminderMinutesBefore: item.isAllDay ? null : 15,
      isAllDay: item.isAllDay,
      dtstartLocal: `${selectedDateKey}T${item.isAllDay ? '00:00' : minutesToHHMM(item.startMinutes ?? 540)}:00`,
      timezone,
      energyLevel: item.energyLevel ?? 0,
      iconKey: item.iconKey,
      colorToken: item.colorToken,
      notificationOffsets: item.notificationOffsets ?? [],
      subtasks: item.subtasks ?? [],
      createdAt: new Date().toISOString(),
    }));
    setTasks((prev) => [...created, ...prev]);
    for (const c of created) {
      if (!c.isAllDay && c.scheduledDate && c.startMinutes !== null) {
        recordChainedEnd(c.scheduledDate, c.startMinutes, c.durationMinutes, false);
      }
    }
    showUndoToast(
      `Applied ${created.length} blocks from ${sourceLabel}`,
      () => setTasks(prevSnapshot)
    );
  };

  // Replan Triage handlers
  const applyReplanToDate = (
    item: OverdueOccurrenceItem,
    targetDate: string,
    targetStartMin: number | null
  ) => {
    const prevSnapshot = tasks;
    if (item.task.rrule && item.occurrence?.occurrenceKey) {
      // Skip the overdue instance and create a clean block on targetDate if scheduled
      const cancelledExc: Task = {
        ...item.task,
        id: makeId('exc'),
        rrule: null,
        seriesId: item.task.id,
        occurrenceKey: item.occurrence.occurrenceKey,
        isException: true,
        isCancelled: true,
        createdAt: new Date().toISOString(),
      };
      if (targetStartMin !== null) {
        const rescheduled: Task = {
          ...item.task,
          id: makeId('task'),
          rrule: null,
          seriesId: null,
          occurrenceKey: null,
          isException: false,
          scheduledDate: targetDate,
          startMinutes: targetStartMin,
          dtstartLocal: `${targetDate}T${minutesToHHMM(targetStartMin)}:00`,
          createdAt: new Date().toISOString(),
        };
        setTasks((prev) => [...prev, cancelledExc, rescheduled]);
      } else {
        setTasks((prev) => [...prev, cancelledExc]);
      }
    } else {
      setTasks((prev) =>
        prev.map((t) =>
          t.id === item.task.id
            ? {
                ...t,
                scheduledDate: targetStartMin !== null ? targetDate : null,
                startMinutes: targetStartMin,
                dtstartLocal:
                  targetStartMin !== null
                    ? `${targetDate}T${minutesToHHMM(targetStartMin)}:00`
                    : null,
              }
            : t
        )
      );
    }
    showUndoToast(`Replanned "${item.task.title}"`, () => setTasks(prevSnapshot));
  };

  const handleAutoFitAllOverdue = (
    assignments: Array<{ item: OverdueOccurrenceItem; startMinutes: number }>
  ) => {
    const prevSnapshot = tasks;
    let nextTasks = tasks.slice();

    for (const { item, startMinutes } of assignments) {
      if (item.task.rrule && item.occurrence?.occurrenceKey) {
        nextTasks.push(
          {
            ...item.task,
            id: makeId('exc'),
            rrule: null,
            seriesId: item.task.id,
            occurrenceKey: item.occurrence.occurrenceKey,
            isException: true,
            isCancelled: true,
            createdAt: new Date().toISOString(),
          },
          {
            ...item.task,
            id: makeId('task'),
            rrule: null,
            seriesId: null,
            occurrenceKey: null,
            isException: false,
            scheduledDate: todayKey,
            startMinutes,
            dtstartLocal: `${todayKey}T${minutesToHHMM(startMinutes)}:00`,
            createdAt: new Date().toISOString(),
          }
        );
      } else {
        nextTasks = nextTasks.map((t) =>
          t.id === item.task.id
            ? {
                ...t,
                scheduledDate: todayKey,
                startMinutes,
                dtstartLocal: `${todayKey}T${minutesToHHMM(startMinutes)}:00`,
              }
            : t
        );
      }
    }

    setTasks(nextTasks);
    showUndoToast(`Auto-fit ${assignments.length} tasks today`, () =>
      setTasks(prevSnapshot)
    );
  };

  const handleSaveAIDrafts = (drafts: SanitizedIntakeDraft[]) => {
    const prevSnapshot = tasks;
    const created: Task[] = drafts.map((d) => ({
      id: makeId('task'),
      title: d.title,
      notes: d.notes ?? undefined,
      completed: false,
      priority: d.colorToken === 'coral' ? 'high' : 'normal',
      category: COLOR_TO_LEGACY_CATEGORY[d.colorToken] ?? 'work',
      scheduledDate: d.date,
      startMinutes: d.isAllDay ? 0 : d.startTime,
      durationMinutes: d.durationMinutes,
      reminderMinutesBefore:
        !d.isAllDay && d.startTime !== null
          ? ((d.notificationOffsets[0] === 0 ||
            d.notificationOffsets[0] === 5 ||
            d.notificationOffsets[0] === 15 ||
            d.notificationOffsets[0] === 30
              ? d.notificationOffsets[0]
              : 15) as Task['reminderMinutesBefore'])
          : null,
      isAllDay: d.isAllDay,
      rrule: d.rrule,
      dtstartLocal: d.date
        ? `${d.date}T${d.isAllDay ? '00:00' : minutesToHHMM(d.startTime ?? 540)}:00`
        : null,
      timezone,
      energyLevel: d.energyLevel,
      iconKey: d.iconKey,
      colorToken: d.colorToken,
      notificationOffsets: d.notificationOffsets,
      subtasks: d.subtasks,
      createdAt: new Date().toISOString(),
    }));

    setTasks((prev) => [...created, ...prev]);
    for (const c of created) {
      if (!c.isAllDay && c.scheduledDate && c.startMinutes !== null) {
        recordChainedEnd(c.scheduledDate, c.startMinutes, c.durationMinutes, false);
      }
    }
    const scheduledDates = Array.from(
      new Set(created.map((c) => c.scheduledDate).filter((d): d is string => Boolean(d)))
    ).sort();
    const prevDate = selectedDateKey;
    if (scheduledDates.length === 1 && scheduledDates[0] !== selectedDateKey) {
      setSelectedDateKey(scheduledDates[0]);
    } else if (scheduledDates.length > 1 && !scheduledDates.includes(selectedDateKey)) {
      setSelectedDateKey(scheduledDates[0]);
    }
    if (scheduledDates.length > 0 && activeTab !== 'today') {
      navigateTab('today');
    }

    const formattedTarget =
      scheduledDates.length === 1 && scheduledDates[0] !== prevDate
        ? parseDateKey(scheduledDates[0]).toLocaleDateString('en-GB', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            ...(scheduledDates[0].slice(0, 4) !== prevDate.slice(0, 4)
              ? { year: 'numeric' }
              : {}),
          })
        : null;

    showUndoToast(
      formattedTarget
        ? `Added ${created.length} ${created.length === 1 ? 'task' : 'tasks'} · ${formattedTarget}`
        : `Added ${created.length} ${created.length === 1 ? 'task' : 'tasks'}`,
      () => {
        setTasks(prevSnapshot);
        setSelectedDateKey(prevDate);
      }
    );
  };

  // Habit handlers
  const handleAddHabit = (payload: {
    title: string;
    category: TaskCategory;
    targetTimeMinutes: number | null;
    durationMinutes: number;
    reminderEnabled: boolean;
  }) => {
    const created: Habit = {
      id: makeId('habit'),
      title: payload.title,
      category: payload.category,
      targetTimeMinutes: payload.targetTimeMinutes,
      durationMinutes: payload.durationMinutes,
      reminderEnabled: payload.reminderEnabled,
      completedDates: [],
      createdAt: new Date().toISOString(),
    };
    setHabits((prev) => [...prev, created]);
  };

  const handleSaveHabit = (saved: Habit) => {
    setHabits((prev) => {
      const exists = prev.some((h) => h.id === saved.id);
      if (exists) {
        return prev.map((h) => (h.id === saved.id ? saved : h));
      }
      return [...prev, saved];
    });
    setEditingHabit(null);
  };

  const handleToggleHabitDate = (habitId: string, dateKey: string) => {
    const prevSnapshot = habits;
    const target = habits.find((h) => h.id === habitId);
    const wasDone = target?.completedDates.includes(dateKey) ?? false;
    setHabits((prev) =>
      prev.map((h) =>
        h.id === habitId
          ? { ...h, completedDates: toggleHabitDate(h.completedDates, dateKey) }
          : h
      )
    );
    if (target) {
      showUndoToast(
        wasDone ? `Unchecked "${target.title}"` : `Checked in "${target.title}"`,
        () => setHabits(prevSnapshot)
      );
    }
  };

  const handleDeleteHabit = (habitId: string) => {
    setHabits((prev) => prev.filter((h) => h.id !== habitId));
    setEditingHabit(null);
  };

  // Focus handlers
  const handleStartFocus = (task: Task) => {
    const preset = Math.max(15, Math.min(90, Math.round(task.durationMinutes || 25)));
    setFocusTimer((prev) =>
      startTimer(
        switchMode(prev, 'focus', preset),
        Date.now(),
        {
          id: task.id,
          title: task.title,
          iconKey: task.iconKey,
          colorToken: task.colorToken,
          durationMinutes: task.durationMinutes,
        },
        preset
      )
    );
    navigateTab('focus');
  };

  const handleStartFocusOccurrence = useCallback(
    (occ: ExpandedOccurrence) => {
      const preset = Math.max(15, Math.min(90, Math.round(occ.durationMinutes || 25)));
      setFocusTimer((prev) =>
        startTimer(
          switchMode(prev, 'focus', preset),
          Date.now(),
          {
            id: occ.sourceId,
            title: occ.title,
            iconKey: occ.iconKey,
            colorToken: occ.colorToken,
            durationMinutes: occ.durationMinutes,
          },
          preset
        )
      );
      navigateTab('focus');
    },
    [setFocusTimer, navigateTab]
  );

  const handleFocusStartOrResume = () => {
    setFocusTimer((prev) =>
      prev.status === 'paused'
        ? resumeTimer(prev, Date.now())
        : startTimer(prev, Date.now())
    );
  };

  const handleFocusPause = () => {
    setFocusTimer((prev) => pauseTimer(prev, Date.now()));
  };

  const handleFocusReset = () => {
    setFocusTimer((prev) => resetTimer(prev));
  };

  const handleFocusCompleteOrSkip = () => {
    setFocusTimer((prev) => {
      const completed = completeTimer(prev, todayKey);
      queueMicrotask(() => appendCompletedFocusLog(completed));
      return completed;
    });
  };

  const handleFocusSwitchMode = (mode: FocusMode, minutes?: number) => {
    setFocusTimer((prev) => switchMode(prev, mode, minutes));
  };

  const handleSelectFocusBlock = (block: LinkedFocusBlock | null) => {
    setFocusTimer((prev) => ({ ...prev, linkedBlock: block }));
  };

  // Notification & Reminder handlers
  const handleRequestNotifications = async () => {
    if (!('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setNotificationPermission(result);
      setSettings((prev) => ({
        ...prev,
        notificationsEnabled: result === 'granted',
      }));
    } catch {
      // Ignore Safari permission rejection errors
    }
  };

  const handleReminderComplete = (reminder: DueReminder) => {
    if (reminder.kind === 'task') {
      handleToggleTask(reminder.targetId);
    } else {
      handleToggleHabitDate(reminder.targetId, todayKey);
    }
    setActiveReminders((prev) => prev.filter((r) => r.key !== reminder.key));
  };

  const handleReminderSnooze = (reminder: DueReminder, minutes: number) => {
    if (reminder.kind === 'task') {
      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== reminder.targetId || t.startMinutes === null) return t;
          const nextStart = clampTimeSlot(
            t.startMinutes + minutes,
            t.durationMinutes,
            settings.dayStartHour * 60,
            settings.dayEndHour * 60
          );
          return { ...t, startMinutes: nextStart };
        })
      );
    }
    setActiveReminders((prev) => prev.filter((r) => r.key !== reminder.key));
  };

  const handleTestReminder = () => {
    const testKey = `test:${Date.now()}`;
    const sample: DueReminder = {
      key: testKey,
      kind: 'task',
      targetId: 'test',
      title: 'Test Reminder',
      body: 'Scheduled alerts and chimes are working.',
      scheduledLabel: 'Now',
      triggerMinutes: getMinutesSinceMidnight(),
    };
    setActiveReminders((prev) => [...prev, sample]);

    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(sample.title, {
          body: sample.body,
          icon: '/icons/icon-192.png',
        });
      } catch {
        // Handled by in-app toast
      }
    }
  };

  const handleExportBackup = () => {
    const payload = JSON.stringify({ tasks, habits, blueprints, settings }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cadence-backup-${todayKey}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        tasks?: Task[];
        habits?: Habit[];
        blueprints?: DayBlueprint[];
        settings?: AppSettings;
      };
      if (Array.isArray(parsed.tasks)) setTasks(parsed.tasks);
      if (Array.isArray(parsed.habits)) setHabits(parsed.habits);
      if (Array.isArray(parsed.blueprints)) setBlueprints(parsed.blueprints);
      if (parsed.settings) {
        setSettings({ ...DEFAULT_SETTINGS, ...parsed.settings, theme: 'light' });
      }
    } catch {
      // Ignore malformed JSON file
    }
  };

  const secondaryHeaderLabel =
    activeTab === 'tasks'
      ? 'Inbox'
      : activeTab === 'habits'
        ? 'Habits'
        : activeTab === 'focus'
          ? 'Focus'
          : activeTab === 'review'
            ? 'Review'
            : activeTab === 'alerts'
              ? 'Settings'
              : null;

  const hasMiniTimer =
    activeTab !== 'focus' &&
    (focusTimer.status === 'running' || focusTimer.status === 'paused');

  return (
    <div
      className={`app-shell ${activeTab === 'today' ? 'desktop-split-enabled' : ''} ${
        hasMiniTimer ? 'has-mini-timer' : ''
      }`}
    >
      <ReminderToast
        reminders={activeReminders}
        onComplete={handleReminderComplete}
        onSnooze={handleReminderSnooze}
        onDismiss={(rem) =>
          setActiveReminders((prev) => prev.filter((r) => r.key !== rem.key))
        }
      />

      <main className="main-area">
        <header className={`top-header ${isScrolled ? 'scrolled' : ''}`}>
          <div className="header-bar">
            <button
              type="button"
              className="month-year-btn"
              onClick={() => setIsDateJumpOpen(true)}
              aria-label={`Open calendar for ${monthYear.month} ${monthYear.year}`}
            >
              <span className="header-month">{monthYear.month}</span>
              <span className="header-year tnum">{monthYear.year}</span>
            </button>

            <div className="header-actions">
              {secondaryHeaderLabel && (
                <span className="header-view-label">{secondaryHeaderLabel}</span>
              )}
              {selectedDateKey !== todayKey && (
                <button
                  type="button"
                  className="today-pill-btn"
                  onClick={() => {
                    setSelectedDateKey(todayKey);
                    navigateTab('today');
                  }}
                >
                  Today
                </button>
              )}
              <button
                type="button"
                className="ai-header-pill"
                aria-label="Open AI Intake"
                onClick={() => setIsAIIntakeOpen(true)}
              >
                <Sparkles size={13} strokeWidth={1.75} />
                <span>AI</span>
              </button>
              <button
                type="button"
                className={`header-icon-btn ${activeTab === 'focus' ? 'active' : ''}`}
                aria-label="Open Focus Timer"
                onClick={() => navigateTab('focus')}
              >
                <Timer size={17} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className={`header-icon-btn ${activeTab === 'review' ? 'active' : ''}`}
                aria-label="Open Weekly Review"
                onClick={() => navigateTab('review')}
              >
                <BarChart2 size={17} strokeWidth={1.75} />
              </button>
              {activeTab === 'today' && (
                <button
                  type="button"
                  className="header-icon-btn"
                  aria-label="Open Blueprints and Duplicate Day"
                  onClick={() => setIsBlueprintOpen(true)}
                >
                  <Layers size={17} strokeWidth={1.75} />
                </button>
              )}
              {activeTab !== 'alerts' && (
                <button
                  type="button"
                  className="header-icon-btn"
                  aria-label="Open alerts and settings"
                  onClick={() => navigateTab('alerts')}
                >
                  <SlidersHorizontal size={17} strokeWidth={1.75} />
                </button>
              )}
            </div>
          </div>

          {!isOnline && (
            <div className="offline-banner" role="status">
              Offline — viewing cached view
            </div>
          )}

          {activeTab === 'today' && (
            <div
              className="week-strip-wrap"
              onTouchStart={(e) => {
                weekTouchStartX.current = e.touches[0]?.clientX ?? null;
              }}
              onTouchEnd={(e) => {
                if (weekTouchStartX.current === null) return;
                const endX = e.changedTouches[0]?.clientX ?? weekTouchStartX.current;
                const delta = endX - weekTouchStartX.current;
                weekTouchStartX.current = null;
                if (Math.abs(delta) > 48) {
                  setSelectedDateKey((d) => addDays(d, delta < 0 ? 7 : -7));
                }
              }}
            >
              <button
                type="button"
                className="week-nav-btn"
                aria-label="Previous week"
                onClick={() => setSelectedDateKey((d) => addDays(d, -7))}
              >
                <ChevronLeft size={16} strokeWidth={1.75} />
              </button>

              <div className="week-days-grid" role="tablist" aria-label="Select day">
                {weekDays.map((day) => {
                  const isSelected = day.dateKey === selectedDateKey;
                  const isTodayDay = day.dateKey === todayKey;
                  const dots = categoryDotsByDate[day.dateKey] ?? [];
                  return (
                    <button
                      key={day.dateKey}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      aria-label={day.dateKey}
                      className={`week-day-btn ${isSelected ? 'selected' : ''} ${
                        isTodayDay ? 'today' : ''
                      }`}
                      onClick={() => setSelectedDateKey(day.dateKey)}
                    >
                      <span className="week-day-name">{day.shortLabel}</span>
                      <span className="week-day-num tnum">{day.dayNumber}</span>
                      <span className="week-day-dots" aria-hidden="true">
                        {dots.map((color) => (
                          <span
                            key={color}
                            className="week-day-dot"
                            style={{ backgroundColor: color }}
                          />
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                className="week-nav-btn"
                aria-label="Next week"
                onClick={() => setSelectedDateKey((d) => addDays(d, 7))}
              >
                <ChevronRight size={16} strokeWidth={1.75} />
              </button>
            </div>
          )}
        </header>

        {activeTab === 'today' && (
          <div className="desktop-split-layout">
            <div className="desktop-split-main">
              <EnergyAndAllDayStrip
                selectedDateKey={selectedDateKey}
                energySummary={energySummary}
                energySettings={energySettings}
                allDayOccurrences={allDayOccurrences}
                anytimeHabits={anytimeHabits}
                onUpdateEnergySettings={(patch) =>
                  setRawEnergySettings((prev) => ({
                    ...DEFAULT_ENERGY_SETTINGS,
                    ...prev,
                    ...patch,
                  }))
                }
                onToggleOccurrenceComplete={handleToggleOccurrenceComplete}
                onOpenOccurrence={handleOpenOccurrence}
                onToggleAnytimeHabit={handleToggleHabitDate}
                onEditAnytimeHabit={(habit) => setEditingHabit(habit)}
                onRequestCreate={handleRequestCreate}
              />

              <VerticalTimeline
                selectedDateKey={selectedDateKey}
                todayKey={todayKey}
                timezone={timezone}
                dayStartHour={settings.dayStartHour}
                dayEndHour={settings.dayEndHour}
                occurrences={dayOccurrences}
                unscheduledTasks={unscheduledTasks}
                overdueCount={overdueItems.length}
                lastScheduledEndMinutes={lastScheduledEndByDate[selectedDateKey] ?? null}
                onToggleComplete={handleToggleOccurrenceComplete}
                onOpenOccurrence={handleOpenOccurrence}
                onMoveOccurrence={handleMoveOccurrence}
                onResizeOccurrence={handleResizeOccurrence}
                onEditUnscheduledTask={(task) => setSheetTask(task)}
                onAutoScheduleTask={handleAutoScheduleTask}
                onOpenReplan={() => setIsReplanOpen(true)}
                onRequestCreate={handleRequestCreate}
                onStartFocus={handleStartFocusOccurrence}
                onOpenScheduleHours={() => navigateTab('alerts')}
              />
            </div>

            <DesktopInboxRail
              tasks={unscheduledTasks}
              todayKey={todayKey}
              timezone={timezone}
              onQuickAddParsed={handleQuickAddParsed}
              onToggleTask={handleToggleTask}
              onEditTask={(task) => setSheetTask(task)}
              onAutoScheduleTask={handleAutoScheduleTask}
            />
          </div>
        )}

        {activeTab === 'tasks' && (
          <TasksView
            tasks={tasks}
            timezone={timezone}
            onQuickAddParsed={handleQuickAddParsed}
            onToggleTask={handleToggleTask}
            onEditTask={(task) => setSheetTask(task)}
            onAutoScheduleTask={handleAutoScheduleTask}
            onOpenAIIntake={() => setIsAIIntakeOpen(true)}
          />
        )}

        {activeTab === 'habits' && (
          <HabitsView
            habits={habits}
            timezone={timezone}
            onAddHabit={handleAddHabit}
            onOpenNewHabitSheet={() => setEditingHabit({})}
            onEditHabit={(habit) => setEditingHabit(habit)}
            onToggleHabitDate={handleToggleHabitDate}
            onDeleteHabit={handleDeleteHabit}
          />
        )}

        {activeTab === 'focus' && (
          <FocusView
            timerState={focusTimer}
            todayTasks={dayTasks}
            soundEnabled={settings.soundEnabled}
            onStartOrResume={handleFocusStartOrResume}
            onPause={handleFocusPause}
            onReset={handleFocusReset}
            onCompleteOrSkip={handleFocusCompleteOrSkip}
            onSwitchMode={handleFocusSwitchMode}
            onSelectBlock={handleSelectFocusBlock}
            onMarkBlockDone={(taskId) => {
              handleToggleTask(taskId);
              setFocusTimer((prev) => ({ ...prev, linkedBlock: null }));
            }}
            onToggleSound={() =>
              setSettings((prev) => ({ ...prev, soundEnabled: !prev.soundEnabled }))
            }
          />
        )}

        {activeTab === 'review' && (
          <WeeklyReviewView
            selectedDateKey={selectedDateKey}
            todayKey={todayKey}
            timezone={timezone}
            scheduledItems={scheduledItems}
            habits={habits}
            focusLogs={focusLogs}
            energySettings={energySettings}
            onOpenReplan={() => setIsReplanOpen(true)}
            onOpenHabits={() => navigateTab('habits')}
          />
        )}

        {activeTab === 'alerts' && (
          <AlertsView
            tasks={tasks}
            habits={habits}
            settings={settings}
            notificationPermission={notificationPermission}
            isStandalonePwa={isStandalonePwa}
            onRequestNotificationPermission={handleRequestNotifications}
            onUpdateSettings={(patch) =>
              setSettings((prev) => ({ ...prev, ...patch }))
            }
            onTestReminder={handleTestReminder}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
            energySettings={energySettings}
            onUpdateEnergySettings={(patch) =>
              setRawEnergySettings((prev) => ({
                ...DEFAULT_ENERGY_SETTINGS,
                ...prev,
                ...patch,
              }))
            }
            timezone={timezone}
            googleNotice={googleNotice}
            onDismissGoogleNotice={() => setGoogleNotice(null)}
          />
        )}
      </main>

      <UndoToast toast={undoToast} onDismiss={() => setUndoToast(null)} />

      {activeTab !== 'focus' && (
        <MiniTimerBar
          timerState={focusTimer}
          onOpenFocus={() => navigateTab('focus')}
          onTogglePauseResume={() =>
            focusTimer.status === 'running'
              ? handleFocusPause()
              : handleFocusStartOrResume()
          }
        />
      )}

      {/* Floating Frosted Pill Bottom Navigation + Detached Sky FAB */}
      <div className="bottom-dock">
        <div className="bottom-dock-inner">
          <nav className="nav-pill" aria-label="Main navigation">
            <button
              type="button"
              className={`nav-tab ${activeTab === 'today' ? 'active' : ''}`}
              onClick={() => navigateTab('today')}
            >
              <CalendarDays size={19} strokeWidth={1.75} />
              <span>Today</span>
            </button>

            <button
              type="button"
              className={`nav-tab ${activeTab === 'tasks' ? 'active' : ''}`}
              onClick={() => navigateTab('tasks')}
            >
              <CheckSquare size={19} strokeWidth={1.75} />
              <span>Tasks</span>
            </button>

            <button
              type="button"
              className={`nav-tab ${activeTab === 'habits' ? 'active' : ''}`}
              onClick={() => navigateTab('habits')}
            >
              <Flame size={19} strokeWidth={1.75} />
              <span>Habits</span>
              {habitsRemainingToday > 0 && <span className="nav-tab-dot" />}
            </button>

            <button
              type="button"
              className={`nav-tab ${activeTab === 'alerts' ? 'active' : ''}`}
              onClick={() => navigateTab('alerts')}
            >
              <Bell size={19} strokeWidth={1.75} />
              <span>Alerts</span>
            </button>
          </nav>

          <button
            type="button"
            className="fab-btn"
            aria-label="New task or time block"
            onClick={() =>
              handleRequestCreate({
                date: selectedDateKey,
                startTime: activeTab === 'today' ? chainedStartMinutes : null,
                durationMinutes: 60,
              })
            }
          >
            <Plus size={24} strokeWidth={2} />
          </button>
        </div>
      </div>

      <DateJumpDrawer
        isOpen={isDateJumpOpen}
        selectedDateKey={selectedDateKey}
        todayKey={todayKey}
        timezone={timezone}
        scheduledItems={scheduledItems}
        onSelectDate={(dateKey) => {
          setSelectedDateKey(dateKey);
          setActiveTab('today');
        }}
        onClose={() => setIsDateJumpOpen(false)}
      />

      <BlueprintSheet
        isOpen={isBlueprintOpen}
        selectedDateKey={selectedDateKey}
        todayKey={todayKey}
        blueprints={blueprints}
        existingDayOccurrences={dayOccurrences}
        allTasks={tasks}
        onClose={() => setIsBlueprintOpen(false)}
        onSaveBlueprint={handleSaveBlueprint}
        onDeleteBlueprint={(bpId) =>
          setBlueprints((prev) => prev.filter((b) => b.id !== bpId))
        }
        onApplyItems={handleApplyBlueprintItems}
      />

      <ReplanSheet
        isOpen={isReplanOpen}
        todayKey={todayKey}
        timezone={timezone}
        overdueItems={overdueItems}
        todayBusyBlocks={todayBusyBlocks}
        dayStartHour={settings.dayStartHour}
        dayEndHour={settings.dayEndHour}
        onClose={() => setIsReplanOpen(false)}
        onAutoFitSingle={(item, startMin) =>
          applyReplanToDate(item, todayKey, startMin)
        }
        onAutoFitAll={handleAutoFitAllOverdue}
        onPickTime={(item) => {
          setIsReplanOpen(false);
          setSheetTask({
            ...item.task,
            scheduledDate: todayKey,
            startMinutes: chainedStartMinutes,
          });
        }}
        onMoveTomorrow={(item) =>
          applyReplanToDate(item, addDays(todayKey, 1), item.startMinutes)
        }
        onMoveToInbox={(item) => applyReplanToDate(item, todayKey, null)}
        onDoneOrSkip={(item) => {
          if (item.task.rrule && item.occurrence) {
            applyReplanToDate(item, todayKey, null);
          } else {
            handleToggleTask(item.task.id);
          }
        }}
      />

      <AIIntakeSheet
        isOpen={isAIIntakeOpen}
        selectedDateKey={selectedDateKey}
        todayKey={todayKey}
        timezone={timezone}
        existingDayOccurrences={dayOccurrences}
        allScheduledItems={scheduledItems}
        onClose={() => setIsAIIntakeOpen(false)}
        onSaveDrafts={handleSaveAIDrafts}
      />

      {sheetTask && (
        <TaskSheet
          initialTask={sheetTask}
          defaultDateKey={selectedDateKey}
          defaultStartMinutes={chainedStartMinutes}
          timezone={timezone}
          energySettings={energySettings}
          dayScheduledItems={dayScheduledItems}
          recentHistory={recentHistory}
          onClose={() => setSheetTask(null)}
          onSave={handleSaveTaskSheet}
          onDelete={handleDeleteTaskSheet}
          onStartFocus={handleStartFocus}
          onOpenAIIntake={() => {
            setSheetTask(null);
            setIsAIIntakeOpen(true);
          }}
        />
      )}

      {editingHabit && (
        <HabitSheet
          habit={editingHabit}
          onClose={() => setEditingHabit(null)}
          onSave={handleSaveHabit}
          onDelete={handleDeleteHabit}
        />
      )}
    </div>
  );
}

export default App;
