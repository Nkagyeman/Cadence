import {
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Flame,
  MoreHorizontal,
  Play,
  Plus,
  Repeat2,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildRRuleString,
  calculateDailyEnergy,
  COLOR_TOKEN_STYLES,
  describeRRule,
  getIconComponent,
  ICON_REGISTRY,
  minutesToHHMM,
  parseQuickAdd,
  suggestFromHistory,
  type CategoryColorToken,
  type EnergyLevel,
  type QuickAddHistoryItem,
  type ScheduledItem,
  type SubtaskItem,
  type WeekdayToken,
} from '../../lib/schedule';
import type { SplitSeriesMode } from '../../lib/schedule/recurrence';
import type {
  EnergySettingsState,
  Task,
  TaskCategory,
  TaskPriority,
} from '../../types';
import {
  addDays,
  fromTimeInputValue,
  parseDateKey,
  snapMinutes,
  toDateKey,
  toTimeInputValue,
} from '../../utils/date';

export interface TaskSheetSavePayload {
  taskData: Omit<Task, 'id' | 'createdAt'> & { id?: string };
  scope?: SplitSeriesMode;
}

export interface TaskSheetDeletePayload {
  taskId: string;
  seriesId?: string | null;
  occurrenceKey?: string | null;
  scope: SplitSeriesMode;
}

interface TaskSheetProps {
  initialTask: Partial<Task> | null;
  defaultDateKey: string;
  defaultStartMinutes: number;
  timezone: string;
  energySettings: EnergySettingsState;
  dayScheduledItems: ScheduledItem[];
  recentHistory: QuickAddHistoryItem[];
  onClose: () => void;
  onSave: (payload: TaskSheetSavePayload) => void;
  onDelete?: (payload: TaskSheetDeletePayload) => void;
  onStartFocus?: (task: Task) => void;
  onOpenAIIntake?: () => void;
}

type ScheduleMode = 'scheduled' | 'all_day' | 'inbox';
type RecurrencePreset = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';

const DURATION_PILLS: Array<{ value: number; label: string }> = [
  { value: 15, label: '15' },
  { value: 30, label: '30m' },
  { value: 45, label: '45' },
  { value: 60, label: '1h' },
  { value: 90, label: '1.5h' },
  { value: 120, label: '2h' },
];

const ALERT_OFFSET_CHIPS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'At start' },
  { value: 5, label: '5m' },
  { value: 10, label: '10m' },
  { value: 15, label: '15m' },
  { value: 30, label: '30m' },
  { value: 60, label: '1h' },
];

const ENERGY_OPTIONS: Array<{ value: EnergyLevel; label: string }> = [
  { value: -3, label: '-3 Heavy' },
  { value: -2, label: '-2 Med' },
  { value: -1, label: '-1 Light' },
  { value: 0, label: '0 Neutral' },
  { value: 1, label: '+1 Relax' },
  { value: 2, label: '+2 Recharge' },
];

const WEEKDAY_BUTTONS: Array<{ token: WeekdayToken; label: string }> = [
  { token: 'MO', label: 'M' },
  { token: 'TU', label: 'T' },
  { token: 'WE', label: 'W' },
  { token: 'TH', label: 'T' },
  { token: 'FR', label: 'F' },
  { token: 'SA', label: 'S' },
  { token: 'SU', label: 'S' },
];

const COLOR_TOKEN_TO_CATEGORY: Record<CategoryColorToken, TaskCategory> = {
  sky: 'work',
  indigo: 'deep',
  mint: 'health',
  amber: 'errands',
  lavender: 'personal',
  coral: 'work',
};

const WHEEL_SLOTS = Array.from({ length: 96 }, (_, i) => i * 15);
const WHEEL_ITEM_HEIGHT = 34;

function inferInitialRecurrence(rrule?: string | null): {
  preset: RecurrencePreset;
  byDay: WeekdayToken[];
  untilDate: string;
  countStr: string;
} {
  if (!rrule) {
    return { preset: 'none', byDay: ['MO', 'WE', 'FR'], untilDate: '', countStr: '' };
  }
  const upper = rrule.toUpperCase();
  const byDayMatch = /BYDAY=([A-Z,]+)/.exec(upper);
  const byDay = byDayMatch
    ? (byDayMatch[1].split(',') as WeekdayToken[])
    : (['MO', 'WE', 'FR'] as WeekdayToken[]);

  let untilDate = '';
  const untilMatch = /UNTIL=(\d{4})(\d{2})(\d{2})/.exec(upper);
  if (untilMatch) {
    untilDate = `${untilMatch[1]}-${untilMatch[2]}-${untilMatch[3]}`;
  }
  const countMatch = /COUNT=(\d+)/.exec(upper);
  const countStr = countMatch ? countMatch[1] : '';

  if (upper.includes('FREQ=DAILY')) {
    return { preset: 'daily', byDay, untilDate, countStr };
  }
  if (upper.includes('FREQ=MONTHLY')) {
    return { preset: 'monthly', byDay, untilDate, countStr };
  }
  if (upper.includes('FREQ=WEEKLY')) {
    if (byDay.join(',') === 'MO,TU,WE,TH,FR') {
      return { preset: 'weekdays', byDay, untilDate, countStr };
    }
    return { preset: 'weekly', byDay, untilDate, countStr };
  }
  return { preset: 'none', byDay: ['MO', 'WE', 'FR'], untilDate, countStr };
}

function formatEditorialDate(dateKey: string): string {
  try {
    const d = parseDateKey(dateKey);
    return d.toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return dateKey;
  }
}

export function TaskSheet({
  initialTask,
  defaultDateKey,
  defaultStartMinutes,
  timezone,
  energySettings,
  dayScheduledItems,
  recentHistory,
  onClose,
  onSave,
  onDelete,
  onStartFocus,
  onOpenAIIntake,
}: TaskSheetProps) {
  const isEditing = Boolean(initialTask?.id || initialTask?.isException);
  const isRecurringTarget = Boolean(initialTask?.rrule || initialTask?.seriesId);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const userScrollActiveRef = useRef(false);
  const userScrollIdleTimerRef = useRef<number | null>(null);

  const initialMode: ScheduleMode = initialTask?.isAllDay
    ? 'all_day'
    : initialTask?.startMinutes !== null && initialTask?.startMinutes !== undefined
      ? 'scheduled'
      : 'inbox';

  const initRec = useMemo(
    () => inferInitialRecurrence(initialTask?.rrule),
    [initialTask?.rrule]
  );

  const [title, setTitle] = useState(initialTask?.title ?? '');
  const [notes, setNotes] = useState(initialTask?.notes ?? '');
  const [priority, setPriority] = useState<TaskPriority>(initialTask?.priority ?? 'normal');
  const [colorToken, setColorToken] = useState<CategoryColorToken>(
    initialTask?.colorToken ?? 'sky'
  );
  const [iconKey, setIconKey] = useState<string>(initialTask?.iconKey ?? 'check-square');

  const [showIconPicker, setShowIconPicker] = useState(false);
  const [showDateControls, setShowDateControls] = useState(false);
  const [showExactTime, setShowExactTime] = useState(false);
  const [showCustomDuration, setShowCustomDuration] = useState(false);
  const [showMoreOptions, setShowMoreOptions] = useState(
    Boolean(
      initialTask?.notes ||
        initialTask?.rrule ||
        (initialTask?.subtasks && initialTask.subtasks.length > 0) ||
        Boolean(initialTask?.energyLevel)
    )
  );

  const [mode, setMode] = useState<ScheduleMode>(initialMode);
  const [scheduledDate, setScheduledDate] = useState(
    initialTask?.scheduledDate ?? defaultDateKey ?? toDateKey()
  );
  const [startMinutes, setStartMinutes] = useState<number>(
    initialTask?.startMinutes ?? defaultStartMinutes
  );
  const [durationMinutes, setDurationMinutes] = useState<number>(
    initialTask?.durationMinutes ?? 30
  );
  const [energyLevel, setEnergyLevel] = useState<EnergyLevel>(
    initialTask?.energyLevel ?? 0
  );
  const [notificationOffsets, setNotificationOffsets] = useState<number[]>(() => {
    if (initialTask?.notificationOffsets?.length) {
      return initialTask.notificationOffsets;
    }
    if (
      initialTask?.reminderMinutesBefore !== null &&
      initialTask?.reminderMinutesBefore !== undefined
    ) {
      return [initialTask.reminderMinutesBefore];
    }
    return mode === 'scheduled' ? [15] : [];
  });

  const [recPreset, setRecPreset] = useState<RecurrencePreset>(initRec.preset);
  const [recByDay, setRecByDay] = useState<WeekdayToken[]>(initRec.byDay);
  const [recUntilDate, setRecUntilDate] = useState<string>(initRec.untilDate);
  const [recCountStr, setRecCountStr] = useState<string>(initRec.countStr);

  const [subtasks, setSubtasks] = useState<SubtaskItem[]>(initialTask?.subtasks ?? []);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');

  const [pendingScopeAction, setPendingScopeAction] = useState<'save' | 'delete' | null>(
    null
  );
  const [keyboardInset, setKeyboardInset] = useState(0);

  // Sync wheel scroll position on mount and when startMinutes changes externally
  // without letting browser initial layout / scroll-snap overwrite startMinutes.
  useEffect(() => {
    const scroller = wheelRef.current;
    if (!scroller || mode !== 'scheduled' || userScrollActiveRef.current) return;
    const targetIdx = Math.max(0, Math.min(95, Math.round(startMinutes / 15)));
    const targetTop = targetIdx * WHEEL_ITEM_HEIGHT;

    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (wheelRef.current && !userScrollActiveRef.current) {
          wheelRef.current.scrollTop = targetTop;
        }
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [startMinutes, mode]);

  useEffect(() => {
    return () => {
      if (userScrollIdleTimerRef.current !== null) {
        window.clearTimeout(userScrollIdleTimerRef.current);
      }
    };
  }, []);

  const markUserWheelInteraction = () => {
    userScrollActiveRef.current = true;
    if (userScrollIdleTimerRef.current !== null) {
      window.clearTimeout(userScrollIdleTimerRef.current);
    }
    userScrollIdleTimerRef.current = window.setTimeout(() => {
      userScrollActiveRef.current = false;
    }, 450);
  };

  // iOS Safari / standalone PWA visualViewport keyboard tracking
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const updateInset = () => {
      const diff = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardInset(diff);
    };
    updateInset();
    vv.addEventListener('resize', updateInset);
    vv.addEventListener('scroll', updateInset);
    return () => {
      vv.removeEventListener('resize', updateInset);
      vv.removeEventListener('scroll', updateInset);
    };
  }, []);

  const parsedInline = useMemo(() => {
    if (isEditing || !title.trim()) return null;
    const p = parseQuickAdd(title, {
      baseDate: defaultDateKey,
      timezone,
      recentItems: recentHistory,
    });
    return p.matchedTokens.length > 0 ? p : null;
  }, [isEditing, title, defaultDateKey, timezone, recentHistory]);

  const historySuggestions = useMemo(() => {
    if (isEditing || !title.trim() || title.trim().length < 2) return [];
    return suggestFromHistory(title, recentHistory, 3);
  }, [isEditing, title, recentHistory]);

  const applyParsedInline = () => {
    if (!parsedInline) return;
    if (parsedInline.cleanTitle) setTitle(parsedInline.cleanTitle);
    if (parsedInline.isAllDay) setMode('all_day');
    else if (parsedInline.startTime !== null) {
      setMode('scheduled');
      setStartMinutes(parsedInline.startTime);
    }
    if (parsedInline.date) setScheduledDate(parsedInline.date);
    if (parsedInline.durationMinutes !== null) {
      setDurationMinutes(parsedInline.durationMinutes);
    }
    if (parsedInline.energyLevel !== null) setEnergyLevel(parsedInline.energyLevel);
    if (parsedInline.notificationOffsets.length > 0) {
      setNotificationOffsets(parsedInline.notificationOffsets);
    }
    setColorToken(parsedInline.colorToken);
    setIconKey(parsedInline.iconKey);
    if (parsedInline.rrule) {
      const rec = inferInitialRecurrence(parsedInline.rrule);
      setRecPreset(rec.preset);
      setRecByDay(rec.byDay);
    }
  };

  const applyHistorySuggestion = (item: QuickAddHistoryItem) => {
    setTitle(item.title);
    if (item.iconKey) setIconKey(item.iconKey);
    if (item.colorToken) setColorToken(item.colorToken);
    if (item.durationMinutes) setDurationMinutes(item.durationMinutes);
    if (item.energyLevel !== undefined) setEnergyLevel(item.energyLevel);
    if (item.notificationOffsets) setNotificationOffsets(item.notificationOffsets);
  };

  const computedRRule = useMemo(() => {
    if (recPreset === 'none') return null;
    const countNum = Number(recCountStr);
    const count =
      Number.isFinite(countNum) && countNum > 0 ? Math.floor(countNum) : undefined;
    const untilIso = recUntilDate ? `${recUntilDate}T23:59:59Z` : undefined;

    if (recPreset === 'daily') {
      return buildRRuleString({ freq: 'DAILY', count, untilIso });
    }
    if (recPreset === 'weekdays') {
      return buildRRuleString({ freq: 'WEEKLY', weekdaysOnly: true, count, untilIso });
    }
    if (recPreset === 'weekly') {
      return buildRRuleString({
        freq: 'WEEKLY',
        byDay: recByDay.length > 0 ? recByDay : ['MO'],
        count,
        untilIso,
      });
    }
    return buildRRuleString({ freq: 'MONTHLY', count, untilIso });
  }, [recPreset, recByDay, recCountStr, recUntilDate]);

  const energyPreview = useMemo(() => {
    if (!energySettings.enabled || mode !== 'scheduled') return null;
    const weekday = parseDateKey(scheduledDate).getDay();

    const baseItems = dayScheduledItems
      .filter((i) => !i.isAllDay && i.id !== initialTask?.id)
      .map((i) => ({
        id: i.id,
        startAt: `${scheduledDate}T${i.dtstartLocal?.slice(11, 16) ?? '09:00'}:00Z`,
        durationMinutes: i.durationMinutes ?? 60,
        energyLevel: i.energyLevel ?? 0,
        energyPointsOverride: i.energyPointsOverride ?? null,
      }));

    const before = calculateDailyEnergy(baseItems, energySettings, weekday);
    const after = calculateDailyEnergy(
      [
        ...baseItems,
        {
          id: initialTask?.id ?? 'draft-preview',
          startAt: `${scheduledDate}T${minutesToHHMM(startMinutes)}:00Z`,
          durationMinutes,
          energyLevel,
        },
      ],
      energySettings,
      weekday
    );
    return { before, after };
  }, [
    energySettings,
    mode,
    scheduledDate,
    dayScheduledItems,
    initialTask?.id,
    startMinutes,
    durationMinutes,
    energyLevel,
  ]);

  const buildPayloadData = (): Omit<Task, 'id' | 'createdAt'> & { id?: string } => {
    const isAllDay = mode === 'all_day';
    const isScheduled = mode === 'scheduled';
    const finalTitle = title.trim();
    const category = COLOR_TOKEN_TO_CATEGORY[colorToken] ?? 'work';
    const sortedOffsets = Array.from(new Set(notificationOffsets)).sort((a, b) => a - b);
    const primaryOffset =
      sortedOffsets.length > 0 &&
      (sortedOffsets[0] === 0 ||
        sortedOffsets[0] === 5 ||
        sortedOffsets[0] === 15 ||
        sortedOffsets[0] === 30)
        ? sortedOffsets[0]
        : null;

    return {
      id: initialTask?.id,
      title: finalTitle,
      notes: notes.trim() || undefined,
      completed: initialTask?.completed ?? false,
      completedAt: initialTask?.completedAt,
      priority: colorToken === 'coral' ? 'high' : priority,
      category,
      scheduledDate: isAllDay || isScheduled ? scheduledDate : null,
      startMinutes: isAllDay ? 0 : isScheduled ? startMinutes : null,
      durationMinutes: isAllDay ? 60 : durationMinutes,
      reminderMinutesBefore: isScheduled ? primaryOffset : null,
      isAllDay,
      rrule: isScheduled || isAllDay ? computedRRule : null,
      dtstartLocal:
        isAllDay || isScheduled
          ? `${scheduledDate}T${isAllDay ? '00:00' : minutesToHHMM(startMinutes)}:00`
          : null,
      timezone,
      seriesId: initialTask?.seriesId ?? null,
      occurrenceKey: initialTask?.occurrenceKey ?? null,
      isException: initialTask?.isException ?? false,
      energyLevel,
      iconKey,
      colorToken,
      notificationOffsets: isScheduled ? sortedOffsets : [],
      subtasks,
    };
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      titleInputRef.current?.focus();
      return;
    }
    if (isEditing && isRecurringTarget) {
      setPendingScopeAction('save');
      return;
    }
    onSave({ taskData: buildPayloadData() });
  };

  const handleConfirmScope = (scope: SplitSeriesMode) => {
    if (pendingScopeAction === 'save') {
      onSave({ taskData: buildPayloadData(), scope });
    } else if (pendingScopeAction === 'delete' && onDelete && initialTask?.id) {
      onDelete({
        taskId: initialTask.id,
        seriesId: initialTask.seriesId,
        occurrenceKey: initialTask.occurrenceKey,
        scope,
      });
    }
    setPendingScopeAction(null);
  };

  const toggleOffset = (val: number) => {
    setNotificationOffsets((prev) =>
      prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]
    );
  };

  const toggleRecDay = (day: WeekdayToken) => {
    setRecByDay((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const addSubtask = () => {
    const trimmed = newSubtaskTitle.trim();
    if (!trimmed) return;
    setSubtasks((prev) => [
      ...prev,
      { id: `st-${Date.now()}-${prev.length + 1}`, title: trimmed, completed: false },
    ]);
    setNewSubtaskTitle('');
  };

  const colorStyle = COLOR_TOKEN_STYLES[colorToken];
  const endMinutes = (startMinutes + durationMinutes) % 1440;
  const timeRangeHeroLabel =
    mode === 'scheduled'
      ? `${minutesToHHMM(startMinutes)}–${minutesToHHMM(endMinutes)} (${durationMinutes} min)`
      : mode === 'all_day'
        ? 'All-Day Block'
        : 'Inbox (Unscheduled)';

  const todayDateStr = toDateKey();
  const tomorrowDateStr = addDays(todayDateStr, 1);
  const relativeDateLabel =
    mode === 'inbox'
      ? 'Inbox'
      : scheduledDate === todayDateStr
        ? 'Today'
        : scheduledDate === tomorrowDateStr
          ? 'Tomorrow'
          : 'Change';

  const activeDurationIdx = DURATION_PILLS.findIndex((p) => p.value === durationMinutes);
  const durationFillPct =
    activeDurationIdx >= 0
      ? ((activeDurationIdx + 1) / DURATION_PILLS.length) * 100
      : 0;

  const snappedStart = snapMinutes(startMinutes, 15);

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? 'Edit Task' : 'New Task'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        className="sheet-panel ts-sheet-panel"
        style={{
          maxHeight: keyboardInset > 0 ? `calc(100dvh - ${keyboardInset + 16}px)` : undefined,
        }}
        onSubmit={handleSubmit}
      >
        {/* Top Full-Bleed Category Hero Banner (Structured iPhone proportion) */}
        <div
          className="ts-hero-band"
          style={{ backgroundColor: colorStyle.solid }}
        >
          <div className="ts-hero-top-bar">
            <button
              type="button"
              className="ts-hero-icon-btn"
              onClick={onClose}
              aria-label="Close modal"
            >
              <X size={18} strokeWidth={2} />
            </button>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {!isEditing && onOpenAIIntake && (
                <button
                  type="button"
                  className="ts-hero-pill-btn"
                  onClick={onOpenAIIntake}
                >
                  <Sparkles size={13} strokeWidth={1.75} />
                  <span>AI</span>
                </button>
              )}
              {isEditing &&
                initialTask?.id &&
                mode === 'scheduled' &&
                !initialTask.completed &&
                onStartFocus && (
                  <button
                    type="button"
                    className="ts-hero-pill-btn"
                    onClick={() => {
                      onStartFocus(initialTask as Task);
                      onClose();
                    }}
                  >
                    <Play size={12} strokeWidth={2} />
                    <span>Focus</span>
                  </button>
                )}
              {isEditing && initialTask?.id && onDelete && (
                <button
                  type="button"
                  className="ts-hero-icon-btn"
                  onClick={() => {
                    if (isRecurringTarget) {
                      setPendingScopeAction('delete');
                    } else {
                      onDelete({ taskId: initialTask.id!, scope: 'all' });
                    }
                  }}
                  aria-label="Delete task"
                >
                  <Trash2 size={16} strokeWidth={1.75} />
                </button>
              )}
            </div>
          </div>

          <div className="ts-hero-main">
            <button
              type="button"
              className="ts-hero-avatar"
              onClick={() => setShowIconPicker((v) => !v)}
              aria-label="Choose icon and color"
              aria-expanded={showIconPicker}
            >
              {createElement(getIconComponent(iconKey), { size: 24, strokeWidth: 1.75 })}
            </button>

            <div className="ts-hero-title-col">
              <div className="ts-hero-time-meta tnum">{timeRangeHeroLabel}</div>
              <label className="sr-only" htmlFor="task-title-input">
                Title
              </label>
              <input
                ref={titleInputRef}
                id="task-title-input"
                className="ts-hero-title-input"
                placeholder="New task..."
                aria-label="Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            <button
              type="button"
              className="ts-hero-ring-btn"
              title={mode === 'inbox' ? 'Switch to Scheduled' : 'Send to Inbox'}
              aria-label={mode === 'inbox' ? 'Schedule on timeline' : 'Move to Inbox'}
              onClick={() =>
                setMode((prev) => (prev === 'inbox' ? 'scheduled' : 'inbox'))
              }
            >
              {mode === 'inbox' && <Check size={12} strokeWidth={2.5} />}
            </button>
          </div>

          {/* Optional inline smart-parse hint or history chip row */}
          {(parsedInline || historySuggestions.length > 0) && (
            <div className="ts-hero-chips">
              {parsedInline && (
                <button
                  type="button"
                  className="ts-hero-chip tnum"
                  onClick={applyParsedInline}
                >
                  <Sparkles size={11} strokeWidth={2} />
                  <span>
                    Apply:{' '}
                    {parsedInline.matchedTokens.map((t) => t.label).join(' · ')}
                  </span>
                </button>
              )}
              {historySuggestions.map((h) => (
                <button
                  key={h.title}
                  type="button"
                  className="ts-hero-chip"
                  onClick={() => applyHistorySuggestion(h)}
                >
                  <span>{h.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Scrollable Sheet Body */}
        <div className="ts-body">
          {/* Expandable Icon & Color Swatches */}
          {showIconPicker && (
            <div className="icon-color-picker">
              <div className="chip-row" style={{ gap: 10 }}>
                {(Object.keys(COLOR_TOKEN_STYLES) as CategoryColorToken[]).map((tok) => {
                  const st = COLOR_TOKEN_STYLES[tok];
                  return (
                    <button
                      key={tok}
                      type="button"
                      className={`color-swatch-btn ${colorToken === tok ? 'active' : ''}`}
                      style={{ backgroundColor: st.solid }}
                      aria-label={`Color ${st.label}`}
                      onClick={() => setColorToken(tok)}
                    />
                  );
                })}
              </div>

              <div className="icon-grid">
                {Object.entries(ICON_REGISTRY).map(([key, IconComp]) => (
                  <button
                    key={key}
                    type="button"
                    className={`icon-grid-btn ${iconKey === key ? 'active' : ''}`}
                    style={
                      iconKey === key
                        ? { backgroundColor: colorStyle.wash, color: colorStyle.deep }
                        : undefined
                    }
                    aria-label={`Icon ${key}`}
                    onClick={() => {
                      setIconKey(key);
                      setShowIconPicker(false);
                    }}
                  >
                    <IconComp size={16} strokeWidth={1.75} />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Date Selector Pill Row */}
          <button
            type="button"
            className="ts-date-pill"
            aria-expanded={showDateControls}
            onClick={() => setShowDateControls((s) => !s)}
          >
            <span className="ts-date-left">
              <CalendarDays
                size={16}
                strokeWidth={1.75}
                style={{ color: colorStyle.solid }}
              />
              <span className="tnum">
                {mode === 'inbox'
                  ? 'Inbox · No scheduled date'
                  : formatEditorialDate(scheduledDate)}
              </span>
            </span>
            <span className="ts-date-right">
              <span>{relativeDateLabel}</span>
              <ChevronRight size={14} strokeWidth={1.75} />
            </span>
          </button>

          {showDateControls && (
            <div className="ts-expand-well">
              <div className="segmented" role="tablist" aria-label="Schedule mode">
                {(
                  [
                    { id: 'scheduled', label: 'Scheduled' },
                    { id: 'all_day', label: 'All-Day' },
                    { id: 'inbox', label: 'Inbox' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={mode === item.id}
                    className={`seg-btn ${mode === item.id ? 'active' : ''}`}
                    onClick={() => setMode(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {mode !== 'inbox' && (
                <div className="ts-date-quick-row">
                  <button
                    type="button"
                    className={`chip-btn ${scheduledDate === todayDateStr ? 'active' : ''}`}
                    onClick={() => setScheduledDate(todayDateStr)}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    className={`chip-btn ${scheduledDate === tomorrowDateStr ? 'active' : ''}`}
                    onClick={() => setScheduledDate(tomorrowDateStr)}
                  >
                    Tomorrow
                  </button>
                  <input
                    id="task-date-input"
                    type="date"
                    aria-label="Date"
                    className="text-input tnum"
                    style={{ flex: 1, minHeight: 38, padding: '6px 10px' }}
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                  />
                </div>
              )}
            </div>
          )}

          {/* Scrollable Touch Time Wheel + Duration Track (when Scheduled) */}
          {mode === 'scheduled' && (
            <>
              <div className="ts-section-block">
                <div className="ts-section-header">
                  <span className="ts-section-title">Time</span>
                  <button
                    type="button"
                    className="ts-more-circle-btn"
                    aria-label="Enter exact time"
                    aria-expanded={showExactTime}
                    onClick={() => setShowExactTime((v) => !v)}
                  >
                    <MoreHorizontal size={16} strokeWidth={1.75} />
                  </button>
                </div>

                {/* Accessible exact Start Time input (sr-only until "..." tapped) */}
                <div className={showExactTime ? 'ts-exact-time-row' : 'sr-only'}>
                  <label className="field-label" htmlFor="task-time-input">
                    Start Time
                  </label>
                  <input
                    id="task-time-input"
                    type="time"
                    step={900}
                    className="text-input tnum"
                    aria-label="Start Time"
                    value={toTimeInputValue(startMinutes)}
                    onChange={(e) => {
                      const parsed = fromTimeInputValue(e.target.value);
                      if (parsed !== null) setStartMinutes(snapMinutes(parsed, 15));
                    }}
                  />
                </div>

                <div className="ts-wheel-frame">
                  <div
                    className="ts-wheel-center-pill tnum"
                    style={{ backgroundColor: colorStyle.solid }}
                    aria-hidden="true"
                  >
                    {minutesToHHMM(startMinutes)}–{minutesToHHMM(endMinutes)}
                  </div>

                  <div
                    ref={wheelRef}
                    className="ts-wheel-scroller"
                    role="listbox"
                    aria-label="Select start time"
                    onTouchStart={markUserWheelInteraction}
                    onPointerDown={markUserWheelInteraction}
                    onWheel={markUserWheelInteraction}
                    onKeyDown={markUserWheelInteraction}
                    onScroll={(e) => {
                      if (!userScrollActiveRef.current) return;
                      markUserWheelInteraction();
                      const top = e.currentTarget.scrollTop;
                      const idx = Math.max(
                        0,
                        Math.min(95, Math.round(top / WHEEL_ITEM_HEIGHT))
                      );
                      const nextMin = idx * 15;
                      if (nextMin !== snappedStart) {
                        setStartMinutes(nextMin);
                      }
                    }}
                  >
                    {WHEEL_SLOTS.map((m) => {
                      const dist = Math.abs(m - snappedStart) / 15;
                      const isActive = m === snappedStart;
                      const opacity =
                        dist === 0
                          ? 0
                          : dist === 1
                            ? 0.92
                            : dist === 2
                              ? 0.56
                              : 0.3;

                      return (
                        <button
                          key={m}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          className="ts-wheel-item tnum"
                          style={{ opacity }}
                          onClick={() => {
                            userScrollActiveRef.current = false;
                            setStartMinutes(m);
                            if (typeof wheelRef.current?.scrollTo === 'function') {
                              wheelRef.current.scrollTo({
                                top: (m / 15) * WHEEL_ITEM_HEIGHT,
                                behavior: 'smooth',
                              });
                            }
                          }}
                        >
                          {minutesToHHMM(m)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Duration Segmented Pill Track */}
              <div className="ts-section-block">
                <div className="ts-section-header">
                  <span className="ts-section-title">Duration</span>
                  <button
                    type="button"
                    className="ts-more-circle-btn"
                    aria-label="Custom duration"
                    aria-expanded={showCustomDuration}
                    onClick={() => setShowCustomDuration((v) => !v)}
                  >
                    <MoreHorizontal size={16} strokeWidth={1.75} />
                  </button>
                </div>

                <div className="ts-duration-track">
                  {durationFillPct > 0 && (
                    <div
                      className="ts-duration-wash"
                      style={{
                        width: `${durationFillPct}%`,
                        backgroundColor: colorStyle.wash,
                      }}
                    />
                  )}
                  {DURATION_PILLS.map((opt) => {
                    const active = durationMinutes === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        className={`ts-duration-pill tnum ${active ? 'active' : ''}`}
                        style={
                          active ? { backgroundColor: colorStyle.solid } : undefined
                        }
                        onClick={() => setDurationMinutes(opt.value)}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {showCustomDuration && (
                  <div className="ts-exact-time-row" style={{ marginTop: 8 }}>
                    <label className="field-label" htmlFor="custom-duration-input">
                      Minutes
                    </label>
                    <input
                      id="custom-duration-input"
                      type="number"
                      min={5}
                      max={720}
                      step={5}
                      className="text-input tnum"
                      value={durationMinutes}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val) && val > 0) {
                          setDurationMinutes(Math.min(720, Math.max(5, Math.round(val))));
                        }
                      }}
                    />
                  </div>
                )}
              </div>
            </>
          )}

          {/* Collapsible Pro Options (Repeat, Energy, Alerts, Subtasks, Notes) */}
          <div className="ts-more-wrap">
            <button
              type="button"
              className="collapse-inline-btn"
              onClick={() => setShowMoreOptions((v) => !v)}
            >
              <ChevronDown
                size={14}
                strokeWidth={1.75}
                style={{
                  transform: showMoreOptions ? 'rotate(180deg)' : 'none',
                  transition: 'transform 160ms ease-out',
                }}
              />
              <span>
                Repeat, Energy, Alerts &amp; Subtasks
                {computedRRule ? ` · ${describeRRule(computedRRule)}` : ''}
              </span>
            </button>

            {showMoreOptions && (
              <div className="ts-more-body">
                {mode === 'scheduled' && (
                  <>
                    <div className="field-group">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Zap size={13} strokeWidth={1.75} />
                          Energy Impact
                        </span>
                        {energyPreview && (
                          <span
                            className="tnum"
                            style={{
                              fontSize: 12,
                              fontWeight: 600,
                              color:
                                energyPreview.after.status === 'over'
                                  ? '#DF6E6E'
                                  : energyPreview.after.status === 'warning'
                                    ? '#D6952A'
                                    : 'var(--ink-secondary)',
                            }}
                          >
                            {energyPreview.before.usedPoints} →{' '}
                            {energyPreview.after.usedPoints} / {energyPreview.after.dailyLimit}
                          </span>
                        )}
                      </div>
                      <div className="chip-row">
                        {ENERGY_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            className={`chip-btn tnum ${energyLevel === opt.value ? 'active' : ''}`}
                            style={{
                              background:
                                energyLevel === opt.value ? undefined : 'var(--bg-subtle)',
                            }}
                            onClick={() => setEnergyLevel(opt.value)}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="field-group">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Repeat2 size={13} strokeWidth={1.75} />
                          Repeat
                        </span>
                        {computedRRule && (
                          <span style={{ fontSize: 12, color: 'var(--sky-deep)', fontWeight: 600 }}>
                            {describeRRule(computedRRule)}
                          </span>
                        )}
                      </div>
                      <div className="chip-row">
                        {(
                          [
                            { id: 'none', label: 'None' },
                            { id: 'daily', label: 'Daily' },
                            { id: 'weekdays', label: 'Weekdays' },
                            { id: 'weekly', label: 'Weekly' },
                            { id: 'monthly', label: 'Monthly' },
                          ] as const
                        ).map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            className={`chip-btn ${recPreset === p.id ? 'active' : ''}`}
                            style={{
                              background:
                                recPreset === p.id ? undefined : 'var(--bg-subtle)',
                            }}
                            onClick={() => setRecPreset(p.id)}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>

                      {recPreset === 'weekly' && (
                        <div className="chip-row" style={{ marginTop: 4 }}>
                          {WEEKDAY_BUTTONS.map((d) => (
                            <button
                              key={d.token}
                              type="button"
                              className={`chip-btn ${recByDay.includes(d.token) ? 'active' : ''}`}
                              style={{
                                minWidth: 34,
                                justifyContent: 'center',
                                background: recByDay.includes(d.token)
                                  ? undefined
                                  : 'var(--bg-subtle)',
                              }}
                              onClick={() => toggleRecDay(d.token)}
                            >
                              {d.label}
                            </button>
                          ))}
                        </div>
                      )}

                      {recPreset !== 'none' && (
                        <div className="form-grid-2" style={{ marginTop: 6 }}>
                          <div className="field-group">
                            <label className="field-label" htmlFor="rec-until-input">
                              Ends on
                            </label>
                            <input
                              id="rec-until-input"
                              type="date"
                              className="text-input tnum"
                              value={recUntilDate}
                              onChange={(e) => {
                                setRecUntilDate(e.target.value);
                                if (e.target.value) setRecCountStr('');
                              }}
                            />
                          </div>
                          <div className="field-group">
                            <label className="field-label" htmlFor="rec-count-input">
                              Repeat count
                            </label>
                            <input
                              id="rec-count-input"
                              type="number"
                              min={1}
                              max={365}
                              placeholder="e.g. 10"
                              className="text-input tnum"
                              value={recCountStr}
                              onChange={(e) => {
                                setRecCountStr(e.target.value);
                                if (e.target.value) setRecUntilDate('');
                              }}
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="field-group">
                      <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Bell size={13} strokeWidth={1.75} />
                        Alerts
                      </span>
                      <div className="chip-row">
                        {ALERT_OFFSET_CHIPS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            className={`chip-btn tnum ${notificationOffsets.includes(opt.value) ? 'active' : ''}`}
                            style={{
                              background: notificationOffsets.includes(opt.value)
                                ? undefined
                                : 'var(--bg-subtle)',
                            }}
                            onClick={() => toggleOffset(opt.value)}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                <div className="field-group">
                  <span className="field-label">Priority</span>
                  <div className="chip-row">
                    {(['high', 'normal', 'low'] as TaskPriority[]).map((p) => (
                      <button
                        key={p}
                        type="button"
                        className={`chip-btn ${priority === p ? 'active' : ''}`}
                        style={{
                          background: priority === p ? undefined : 'var(--bg-subtle)',
                        }}
                        onClick={() => {
                          setPriority(p);
                          if (p === 'high') setColorToken('coral');
                        }}
                      >
                        {p === 'high' && (
                          <Flame size={12} strokeWidth={1.75} style={{ color: '#DF6E6E' }} />
                        )}
                        {p === 'high' ? 'Urgent' : p === 'normal' ? 'Normal' : 'Low'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field-group">
                  <label className="field-label" htmlFor="task-notes-input">
                    Notes
                  </label>
                  <textarea
                    id="task-notes-input"
                    className="text-input"
                    rows={2}
                    placeholder="Context, links, or details..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    style={{ resize: 'vertical' }}
                  />
                </div>

                <div className="field-group">
                  <span className="field-label">Subtasks</span>
                  {subtasks.length > 0 && (
                    <div className="subtask-list">
                      {subtasks.map((st) => (
                        <div key={st.id} className="subtask-row">
                          <button
                            type="button"
                            className={`check-ring ${st.completed ? 'checked' : ''}`}
                            style={{ width: 18, height: 18, minWidth: 18 }}
                            aria-label={`Toggle subtask ${st.title}`}
                            onClick={() =>
                              setSubtasks((prev) =>
                                prev.map((x) =>
                                  x.id === st.id
                                    ? { ...x, completed: !x.completed }
                                    : x
                                )
                              )
                            }
                          />
                          <span
                            style={{
                              flex: 1,
                              fontSize: 14,
                              textDecoration: st.completed ? 'line-through' : 'none',
                              color: st.completed
                                ? 'var(--ink-muted)'
                                : 'var(--ink-primary)',
                            }}
                          >
                            {st.title}
                          </span>
                          <button
                            type="button"
                            className="header-icon-btn"
                            style={{ width: 26, height: 26 }}
                            aria-label={`Remove subtask ${st.title}`}
                            onClick={() =>
                              setSubtasks((prev) => prev.filter((x) => x.id !== st.id))
                            }
                          >
                            <X size={13} strokeWidth={1.75} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="input-row">
                    <input
                      className="text-input"
                      placeholder="Add subtask and press Enter..."
                      value={newSubtaskTitle}
                      onChange={(e) => setNewSubtaskTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addSubtask();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={addSubtask}
                      aria-label="Add subtask"
                    >
                      <Plus size={15} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Recurring Scope Prompt Overlay */}
        {pendingScopeAction && (
          <div className="scope-prompt-bar" style={{ margin: '0 18px' }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-primary)' }}>
              {pendingScopeAction === 'delete'
                ? 'Delete recurring block:'
                : 'Apply changes to:'}
            </span>
            <div className="chip-row">
              <button
                type="button"
                className="subtle-pill-btn"
                onClick={() => handleConfirmScope('this_only')}
              >
                This occurrence only
              </button>
              <button
                type="button"
                className="subtle-pill-btn"
                onClick={() => handleConfirmScope('this_and_future')}
              >
                This and future
              </button>
              <button
                type="button"
                className="subtle-pill-btn"
                onClick={() => handleConfirmScope('all')}
              >
                All occurrences
              </button>
              <button
                type="button"
                className="ghost-btn"
                style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
                onClick={() => setPendingScopeAction(null)}
              >
                Back
              </button>
            </div>
          </div>
        )}

        {/* Full-Width Continue / Add Task Pill Footer */}
        <div className="ts-footer">
          <button
            type="submit"
            className="ts-submit-pill"
            style={{ backgroundColor: colorStyle.solid }}
          >
            {isEditing ? 'Save Changes' : 'Add Task'}
          </button>
        </div>
      </form>
    </div>
  );
}
