import {
  Bell,
  ChevronDown,
  ChevronUp,
  Flame,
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
  formatDuration,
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

const DURATION_CHIPS = [15, 30, 45, 60, 90, 120];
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

  const initialMode: ScheduleMode = initialTask?.isAllDay
    ? 'all_day'
    : initialTask?.startMinutes !== null && initialTask?.startMinutes !== undefined
      ? 'scheduled'
      : 'inbox';

  const initRec = useMemo(
    () => inferInitialRecurrence(initialTask?.rrule),
    [initialTask?.rrule]
  );

  const [quickInput, setQuickInput] = useState('');
  const [title, setTitle] = useState(initialTask?.title ?? '');
  const [notes, setNotes] = useState(initialTask?.notes ?? '');
  const [showNotes, setShowNotes] = useState(Boolean(initialTask?.notes));
  const [priority, setPriority] = useState<TaskPriority>(initialTask?.priority ?? 'normal');
  const [colorToken, setColorToken] = useState<CategoryColorToken>(
    initialTask?.colorToken ?? 'sky'
  );
  const [iconKey, setIconKey] = useState<string>(initialTask?.iconKey ?? 'check-square');
  const [showIconPicker, setShowIconPicker] = useState(false);

  const [mode, setMode] = useState<ScheduleMode>(initialMode);
  const [scheduledDate, setScheduledDate] = useState(
    initialTask?.scheduledDate ?? defaultDateKey ?? toDateKey()
  );
  const [startMinutes, setStartMinutes] = useState<number>(
    initialTask?.startMinutes ?? defaultStartMinutes
  );
  const [durationMinutes, setDurationMinutes] = useState<number>(
    initialTask?.durationMinutes ?? 60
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

  const parsedQuick = useMemo(() => {
    if (!quickInput.trim()) return null;
    return parseQuickAdd(quickInput, {
      baseDate: defaultDateKey,
      timezone,
      recentItems: recentHistory,
    });
  }, [quickInput, defaultDateKey, timezone, recentHistory]);

  const historySuggestions = useMemo(() => {
    if (isEditing || !quickInput.trim()) return [];
    return suggestFromHistory(quickInput, recentHistory, 4);
  }, [isEditing, quickInput, recentHistory]);

  const handleQuickInputChange = (val: string) => {
    setQuickInput(val);
    if (!val.trim()) return;
    const parsed = parseQuickAdd(val, {
      baseDate: defaultDateKey,
      timezone,
      recentItems: recentHistory,
    });
    if (parsed.cleanTitle) {
      setTitle(parsed.cleanTitle);
    }
    if (parsed.isAllDay) {
      setMode('all_day');
    } else if (parsed.startTime !== null) {
      setMode('scheduled');
      setStartMinutes(parsed.startTime);
    }
    if (parsed.date) {
      setScheduledDate(parsed.date);
    }
    if (parsed.durationMinutes !== null) {
      setDurationMinutes(parsed.durationMinutes);
    }
    if (parsed.energyLevel !== null) {
      setEnergyLevel(parsed.energyLevel);
    }
    if (parsed.notificationOffsets.length > 0) {
      setNotificationOffsets(parsed.notificationOffsets);
    }
    setColorToken(parsed.colorToken);
    setIconKey(parsed.iconKey);
    if (parsed.rrule) {
      const rec = inferInitialRecurrence(parsed.rrule);
      setRecPreset(rec.preset);
      setRecByDay(rec.byDay);
    }
  };

  const applyHistorySuggestion = (item: QuickAddHistoryItem) => {
    setTitle(item.title);
    setQuickInput(item.title);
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

  // Live Energy impact preview (via Turn 2 energy.ts)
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
        className="sheet-panel sheet-panel-sticky"
        style={{
          maxHeight: keyboardInset > 0 ? `calc(100dvh - ${keyboardInset + 16}px)` : undefined,
        }}
        onSubmit={handleSubmit}
      >
        <div className="sheet-grab-handle" aria-hidden="true" />

        <div className="sheet-header">
          <h2 className="sheet-title">{isEditing ? 'Edit Block' : 'New Block'}</h2>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {!isEditing && onOpenAIIntake && (
              <button
                type="button"
                className="subtle-pill-btn"
                style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
                onClick={onOpenAIIntake}
              >
                <Sparkles size={13} strokeWidth={1.75} />
                <span>AI Intake</span>
              </button>
            )}
            <button
              type="button"
              className="header-icon-btn"
              onClick={onClose}
              aria-label="Close modal"
            >
              <X size={18} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className="sheet-scroll-body">
          {/* Smart Quick-Add Bar in Create mode */}
          {!isEditing && (
            <div className="quick-parse-box">
              <input
                className="text-input"
                placeholder="Quick add: e.g. German study 18:00 45m weekdays -2"
                value={quickInput}
                onChange={(e) => handleQuickInputChange(e.target.value)}
                aria-label="Smart quick add"
                autoFocus
              />

              {parsedQuick && parsedQuick.matchedTokens.length > 0 && (
                <div className="chip-row" style={{ marginTop: 6 }}>
                  {parsedQuick.matchedTokens.map((tok, i) => (
                    <span key={`${tok.kind}-${i}`} className="parsed-token-pill tnum">
                      {tok.label}
                    </span>
                  ))}
                </div>
              )}

              {historySuggestions.length > 0 && (
                <div className="history-suggest-strip">
                  {historySuggestions.map((h) => {
                    const HistIcon = getIconComponent(h.iconKey);
                    const hColor = COLOR_TOKEN_STYLES[h.colorToken ?? 'sky'];
                    return (
                      <button
                        key={h.title}
                        type="button"
                        className="history-suggest-btn"
                        onClick={() => applyHistorySuggestion(h)}
                      >
                        <HistIcon size={12} strokeWidth={1.75} style={{ color: hColor.deep }} />
                        <span>{h.title}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Live Icon Circle + Title Input */}
          <div className="title-icon-row">
            <button
              type="button"
              className="sheet-icon-trigger"
              style={{ backgroundColor: colorStyle.wash, color: colorStyle.deep }}
              onClick={() => setShowIconPicker((v) => !v)}
              aria-label="Choose icon and color"
              aria-expanded={showIconPicker}
            >
              {createElement(getIconComponent(iconKey), { size: 20, strokeWidth: 1.75 })}
            </button>

            <div style={{ flex: 1, minWidth: 0 }}>
              <label className="sr-only" htmlFor="task-title-input">
                Title
              </label>
              <input
                ref={titleInputRef}
                id="task-title-input"
                className="text-input"
                placeholder="Task or block title"
                aria-label="Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
          </div>

          {/* Curated Color & Icon Picker */}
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
                    onClick={() => setIconKey(key)}
                  >
                    <IconComp size={16} strokeWidth={1.75} />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Collapsible Notes */}
          <div>
            <button
              type="button"
              className="collapse-inline-btn"
              onClick={() => setShowNotes((v) => !v)}
            >
              {showNotes ? (
                <ChevronUp size={14} strokeWidth={1.75} />
              ) : (
                <ChevronDown size={14} strokeWidth={1.75} />
              )}
              <span>{notes ? 'Notes' : 'Add notes'}</span>
            </button>
            {showNotes && (
              <textarea
                id="task-notes-input"
                className="text-input"
                rows={2}
                placeholder="Context, links, or details..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                style={{ marginTop: 6, resize: 'vertical' }}
              />
            )}
          </div>

          {/* Schedule Mode Switch */}
          <div className="field-group">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="field-label">Schedule</span>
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
            </div>
          </div>

          {(mode === 'scheduled' || mode === 'all_day') && (
            <div className="form-grid-2">
              <div className="field-group">
                <label className="field-label" htmlFor="task-date-input">
                  Date
                </label>
                <input
                  id="task-date-input"
                  type="date"
                  className="text-input tnum"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                />
              </div>

              {mode === 'scheduled' && (
                <div className="field-group">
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
              )}
            </div>
          )}

          {mode === 'scheduled' && (
            <>
              <div className="form-grid-2">
                <div className="field-group">
                  <label className="field-label" htmlFor="task-end-time-input">
                    End Time
                  </label>
                  <input
                    id="task-end-time-input"
                    type="time"
                    step={900}
                    className="text-input tnum"
                    value={toTimeInputValue(endMinutes)}
                    onChange={(e) => {
                      const parsed = fromTimeInputValue(e.target.value);
                      if (parsed !== null && parsed > startMinutes) {
                        setDurationMinutes(
                          Math.min(720, Math.max(15, snapMinutes(parsed - startMinutes, 15)))
                        );
                      }
                    }}
                  />
                </div>

                <div className="field-group">
                  <span className="field-label">Duration</span>
                  <div className="chip-row">
                    {DURATION_CHIPS.map((dur) => (
                      <button
                        key={dur}
                        type="button"
                        className={`chip-btn tnum ${durationMinutes === dur ? 'active' : ''}`}
                        style={{
                          background: durationMinutes === dur ? undefined : 'var(--bg-subtle)',
                        }}
                        onClick={() => setDurationMinutes(dur)}
                      >
                        {formatDuration(dur)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Energy Selector + Live Impact Preview */}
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
                      Today&apos;s load: {energyPreview.before.usedPoints} →{' '}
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
                        background: energyLevel === opt.value ? undefined : 'var(--bg-subtle)',
                      }}
                      onClick={() => setEnergyLevel(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Recurrence Picker */}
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
                      style={{ background: recPreset === p.id ? undefined : 'var(--bg-subtle)' }}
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
                          background: recByDay.includes(d.token) ? undefined : 'var(--bg-subtle)',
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
                        Ends on (optional)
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
                        Or repeat count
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

              {/* Alert Offsets */}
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

          {/* Priority quick toggle */}
          <div className="field-group">
            <span className="field-label">Priority</span>
            <div className="chip-row">
              {(['high', 'normal', 'low'] as TaskPriority[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`chip-btn ${priority === p ? 'active' : ''}`}
                  style={{ background: priority === p ? undefined : 'var(--bg-subtle)' }}
                  onClick={() => {
                    setPriority(p);
                    if (p === 'high') setColorToken('coral');
                  }}
                >
                  {p === 'high' && <Flame size={12} strokeWidth={1.75} style={{ color: '#DF6E6E' }} />}
                  {p === 'high' ? 'Urgent' : p === 'normal' ? 'Normal' : 'Low'}
                </button>
              ))}
            </div>
          </div>

          {/* Inline Subtasks */}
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
                            x.id === st.id ? { ...x, completed: !x.completed } : x
                          )
                        )
                      }
                    />
                    <span
                      style={{
                        flex: 1,
                        fontSize: 14,
                        textDecoration: st.completed ? 'line-through' : 'none',
                        color: st.completed ? 'var(--ink-muted)' : 'var(--ink-primary)',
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

        {/* Recurring Scope Prompt Overlay */}
        {pendingScopeAction && (
          <div className="scope-prompt-bar">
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

        {/* Sticky Footer Save Bar (stays above iOS keyboard) */}
        <div className="sheet-sticky-footer">
          <div style={{ display: 'flex', gap: 8 }}>
            {isEditing && initialTask?.id && onDelete && (
              <button
                type="button"
                className="ghost-btn"
                onClick={() => {
                  if (isRecurringTarget) {
                    setPendingScopeAction('delete');
                  } else {
                    onDelete({ taskId: initialTask.id!, scope: 'all' });
                  }
                }}
                style={{ color: 'var(--cat-coral)' }}
                aria-label="Delete task"
              >
                <Trash2 size={15} strokeWidth={1.75} />
              </button>
            )}
            {isEditing &&
              initialTask?.id &&
              mode === 'scheduled' &&
              !initialTask.completed &&
              onStartFocus && (
                <button
                  type="button"
                  className="subtle-pill-btn"
                  onClick={() => {
                    onStartFocus(initialTask as Task);
                    onClose();
                  }}
                >
                  <Play size={14} strokeWidth={1.75} />
                  <span>Focus</span>
                </button>
              )}
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="ghost-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="sky-btn">
              {isEditing ? 'Save Changes' : 'Add Task'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
