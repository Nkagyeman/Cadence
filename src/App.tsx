import {
  Bell,
  CalendarDays,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Flame,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertsView } from './components/AlertsView';
import { FocusBanner } from './components/FocusBanner';
import { HabitSheet } from './components/HabitSheet';
import { HabitsView } from './components/HabitsView';
import { ReminderToast } from './components/ReminderToast';
import { TaskSheet } from './components/TaskSheet';
import { TasksView } from './components/TasksView';
import { DateJumpDrawer } from './components/timeline/DateJumpDrawer';
import { EnergyAndAllDayStrip } from './components/timeline/EnergyAndAllDayStrip';
import { VerticalTimeline } from './components/timeline/VerticalTimeline';
import { UndoToast } from './components/UndoToast';
import { DEFAULT_SETTINGS } from './constants';
import { createSeedData } from './data/seed';
import { usePersistentState } from './hooks/usePersistentState';
import {
  buildRecurringExceptionPayload,
  calculateDailyEnergy,
  expandOccurrences,
  formatDurationEditorial,
  getDayBoundsUtc,
  minutesFromDayStart,
  minutesToHHMM,
  resolveColorTokenStyle,
  toScheduledItemsFromState,
  type ExpandedOccurrence,
} from './lib/schedule';
import type {
  ActiveFocusSession,
  AppSettings,
  AppTab,
  CreateRequestPayload,
  DueReminder,
  EnergySettingsState,
  Habit,
  Task,
  TaskCategory,
  TaskPriority,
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

export function App() {
  const initialSeed = useMemo(() => createSeedData(), []);
  const [tasks, setTasks] = usePersistentState<Task[]>(
    'cadence.tasks.v1',
    initialSeed.tasks
  );
  const [habits, setHabits] = usePersistentState<Habit[]>(
    'cadence.habits.v1',
    initialSeed.habits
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

  const [activeTab, setActiveTab] = useState<AppTab>('today');
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => toDateKey());
  const [sheetTask, setSheetTask] = useState<Partial<Task> | null>(null);
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [isDateJumpOpen, setIsDateJumpOpen] = useState(false);
  const [focusSession, setFocusSession] = useState<ActiveFocusSession | null>(null);
  const [activeReminders, setActiveReminders] = useState<DueReminder[]>([]);
  const [undoToast, setUndoToast] = useState<UndoToastItem | null>(null);
  const [lastScheduledEndByDate, setLastScheduledEndByDate] = useState<
    Record<string, number>
  >({});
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

  const isFocusRunning = Boolean(focusSession?.running);

  // Focus countdown timer
  useEffect(() => {
    if (!isFocusRunning) return;
    const timer = window.setInterval(() => {
      setFocusSession((prev) => {
        if (!prev || !prev.running) return prev;
        if (prev.remainingSeconds <= 1) {
          if (settings.soundEnabled) playGentleChime();
          return { ...prev, remainingSeconds: 0, running: false };
        }
        return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isFocusRunning, settings.soundEnabled]);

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

  const todayKey = toDateKey();
  const monthYear = useMemo(
    () => formatMonthYear(selectedDateKey),
    [selectedDateKey]
  );
  const weekDays = useMemo(() => getWeekDays(selectedDateKey), [selectedDateKey]);

  // Turn 2 pure scheduling & recurrence model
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

  // 7-day week strip dots powered by expandOccurrences (recurring + standalone)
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

  const rolloverTasks = useMemo(() => {
    return tasks.filter(
      (t) =>
        !t.completed &&
        !t.rrule &&
        !t.isCancelled &&
        t.scheduledDate !== null &&
        t.scheduledDate < todayKey
    );
  }, [tasks, todayKey]);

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

  // Standardized creation contract across FAB, Free Gaps, and All-Day strip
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

  const handleSaveTask = (
    data: Omit<Task, 'id' | 'createdAt'> & { id?: string }
  ) => {
    if (data.id) {
      setTasks((prev) =>
        prev.map((t) => (t.id === data.id ? { ...t, ...data } : t))
      );
    } else {
      const created: Task = {
        ...data,
        id: makeId('task'),
        createdAt: new Date().toISOString(),
      };
      setTasks((prev) => [created, ...prev]);
    }
    recordChainedEnd(
      data.scheduledDate,
      data.startMinutes,
      data.durationMinutes,
      data.isAllDay
    );
    setSheetTask(null);
  };

  const handleDeleteTask = (taskId: string) => {
    const prevSnapshot = tasks;
    const target = tasks.find((t) => t.id === taskId);
    if (target?.seriesId && target?.occurrenceKey) {
      // Mark recurring exception row as cancelled instead of losing cancellation guard
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, isCancelled: true } : t))
      );
    } else {
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
    }
    if (focusSession?.taskId === taskId) setFocusSession(null);
    setSheetTask(null);
    if (target) {
      showUndoToast(`Deleted "${target.title}"`, () => setTasks(prevSnapshot));
    }
  };

  // Upsert or update a recurring exception safely without mutating master rule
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
            id: undefined,
            rrule: null,
            seriesId,
            occurrenceKey: occ.occurrenceKey,
            isException: true,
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

  const handleQuickAddTask = (payload: {
    title: string;
    category: TaskCategory;
    priority: TaskPriority;
    durationMinutes: number;
    scheduleToday: boolean;
  }) => {
    const minStart = settings.dayStartHour * 60;
    const maxEnd = settings.dayEndHour * 60;
    const todayBlocks = tasks.filter(
      (t) => t.scheduledDate === todayKey && t.startMinutes !== null
    );
    const preferred =
      lastScheduledEndByDate[todayKey] ??
      Math.max(minStart, getMinutesSinceMidnight() + 15);
    const slot = payload.scheduleToday
      ? findNextOpenSlot(
          todayBlocks,
          preferred,
          payload.durationMinutes,
          minStart,
          maxEnd,
          habits
        )
      : null;

    const created: Task = {
      id: makeId('task'),
      title: payload.title,
      completed: false,
      priority: payload.priority,
      category: payload.category,
      scheduledDate: payload.scheduleToday ? todayKey : null,
      startMinutes: slot,
      durationMinutes: payload.durationMinutes,
      reminderMinutesBefore: payload.scheduleToday ? 15 : null,
      createdAt: new Date().toISOString(),
    };
    setTasks((prev) => [created, ...prev]);
    if (payload.scheduleToday && slot !== null) {
      recordChainedEnd(todayKey, slot, payload.durationMinutes);
    }
  };

  const handleRolloverTasks = () => {
    setTasks((prev) =>
      prev.map((t) =>
        !t.completed &&
        !t.rrule &&
        t.scheduledDate !== null &&
        t.scheduledDate < todayKey
          ? { ...t, scheduledDate: todayKey }
          : t
      )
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

  const handleSaveHabit = (updated: Habit) => {
    setHabits((prev) => prev.map((h) => (h.id === updated.id ? updated : h)));
    setEditingHabit(null);
  };

  const handleToggleHabitDate = (habitId: string, dateKey: string) => {
    setHabits((prev) =>
      prev.map((h) =>
        h.id === habitId
          ? { ...h, completedDates: toggleHabitDate(h.completedDates, dateKey) }
          : h
      )
    );
  };

  const handleDeleteHabit = (habitId: string) => {
    setHabits((prev) => prev.filter((h) => h.id !== habitId));
    setEditingHabit(null);
  };

  // Focus handlers
  const handleStartFocus = (task: Task) => {
    const secs = Math.max(15, task.durationMinutes) * 60;
    setFocusSession({
      taskId: task.id,
      taskTitle: task.title,
      totalSeconds: secs,
      remainingSeconds: secs,
      running: true,
    });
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
    const payload = JSON.stringify({ tasks, habits, settings }, null, 2);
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
        settings?: AppSettings;
      };
      if (Array.isArray(parsed.tasks)) setTasks(parsed.tasks);
      if (Array.isArray(parsed.habits)) setHabits(parsed.habits);
      if (parsed.settings) {
        setSettings({ ...DEFAULT_SETTINGS, ...parsed.settings, theme: 'light' });
      }
    } catch {
      // Ignore malformed JSON file
    }
  };

  const secondaryHeaderLabel =
    activeTab === 'tasks'
      ? 'Tasks'
      : activeTab === 'habits'
        ? 'Habits'
        : activeTab === 'alerts'
          ? 'Alerts'
          : null;

  return (
    <div className="app-shell">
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
                    setActiveTab('today');
                  }}
                >
                  Today
                </button>
              )}
              {activeTab !== 'alerts' && (
                <button
                  type="button"
                  className="header-icon-btn"
                  aria-label="Open alerts and settings"
                  onClick={() => setActiveTab('alerts')}
                >
                  <SlidersHorizontal size={17} strokeWidth={1.75} />
                </button>
              )}
            </div>
          </div>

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

        {focusSession && (
          <div style={{ padding: '12px 16px 0' }}>
            <FocusBanner
              session={focusSession}
              onTogglePause={() =>
                setFocusSession((prev) =>
                  prev ? { ...prev, running: !prev.running } : null
                )
              }
              onAddFiveMinutes={() =>
                setFocusSession((prev) =>
                  prev
                    ? {
                        ...prev,
                        totalSeconds: prev.totalSeconds + 300,
                        remainingSeconds: prev.remainingSeconds + 300,
                      }
                    : null
                )
              }
              onCompleteTask={() => {
                handleToggleTask(focusSession.taskId);
                setFocusSession(null);
              }}
              onStop={() => setFocusSession(null)}
            />
          </div>
        )}

        {activeTab === 'today' && (
          <>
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
              rolloverCount={rolloverTasks.length}
              onToggleComplete={handleToggleOccurrenceComplete}
              onOpenOccurrence={handleOpenOccurrence}
              onMoveOccurrence={handleMoveOccurrence}
              onResizeOccurrence={handleResizeOccurrence}
              onEditUnscheduledTask={(task) => setSheetTask(task)}
              onAutoScheduleTask={handleAutoScheduleTask}
              onRolloverTasks={handleRolloverTasks}
              onRequestCreate={handleRequestCreate}
            />
          </>
        )}

        {activeTab === 'tasks' && (
          <TasksView
            tasks={tasks}
            onQuickAdd={handleQuickAddTask}
            onToggleTask={handleToggleTask}
            onEditTask={(task) => setSheetTask(task)}
            onAutoScheduleTask={handleAutoScheduleTask}
          />
        )}

        {activeTab === 'habits' && (
          <HabitsView
            habits={habits}
            onAddHabit={handleAddHabit}
            onEditHabit={(habit) => setEditingHabit(habit)}
            onToggleHabitDate={handleToggleHabitDate}
            onDeleteHabit={handleDeleteHabit}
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
          />
        )}
      </main>

      <UndoToast toast={undoToast} onDismiss={() => setUndoToast(null)} />

      {/* Floating Frosted Pill Bottom Navigation + Detached Sky FAB */}
      <div className="bottom-dock">
        <div className="bottom-dock-inner">
          <nav className="nav-pill" aria-label="Main navigation">
            <button
              type="button"
              className={`nav-tab ${activeTab === 'today' ? 'active' : ''}`}
              onClick={() => setActiveTab('today')}
            >
              <CalendarDays size={19} strokeWidth={1.75} />
              <span>Today</span>
            </button>

            <button
              type="button"
              className={`nav-tab ${activeTab === 'tasks' ? 'active' : ''}`}
              onClick={() => setActiveTab('tasks')}
            >
              <CheckSquare size={19} strokeWidth={1.75} />
              <span>Tasks</span>
            </button>

            <button
              type="button"
              className={`nav-tab ${activeTab === 'habits' ? 'active' : ''}`}
              onClick={() => setActiveTab('habits')}
            >
              <Flame size={19} strokeWidth={1.75} />
              <span>Habits</span>
              {habitsRemainingToday > 0 && <span className="nav-tab-dot" />}
            </button>

            <button
              type="button"
              className={`nav-tab ${activeTab === 'alerts' ? 'active' : ''}`}
              onClick={() => setActiveTab('alerts')}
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

      {sheetTask && (
        <TaskSheet
          initialTask={sheetTask}
          defaultDateKey={selectedDateKey}
          defaultStartMinutes={chainedStartMinutes}
          onClose={() => setSheetTask(null)}
          onSave={handleSaveTask}
          onDelete={handleDeleteTask}
          onStartFocus={handleStartFocus}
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
