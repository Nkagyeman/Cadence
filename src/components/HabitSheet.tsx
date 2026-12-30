import { Trash2, X } from 'lucide-react';
import { createElement, useEffect, useState } from 'react';
import { DURATION_OPTIONS } from '../constants';
import {
  COLOR_TOKEN_STYLES,
  getIconComponent,
  ICON_REGISTRY,
  type CategoryColorToken,
  type EnergyLevel,
} from '../lib/schedule';
import type { Habit, TaskCategory } from '../types';
import {
  formatDuration,
  fromTimeInputValue,
  snapMinutes,
  toTimeInputValue,
} from '../utils/date';

interface HabitSheetProps {
  habit: Partial<Habit>;
  onClose: () => void;
  onSave: (saved: Habit) => void;
  onDelete?: (habitId: string) => void;
}

type FrequencyPreset = 'daily' | 'weekdays' | 'custom';

const WEEKDAY_BUTTONS: Array<{ value: number; label: string }> = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 0, label: 'Sun' },
];

const ENERGY_OPTIONS: Array<{ level: EnergyLevel; label: string }> = [
  { level: 2, label: '+2' },
  { level: 1, label: '+1' },
  { level: 0, label: '0' },
  { level: -1, label: '-1' },
  { level: -2, label: '-2' },
  { level: -3, label: '-3' },
];

function inferPreset(weekdays?: number[] | null): FrequencyPreset {
  if (!weekdays || weekdays.length === 0 || weekdays.length === 7) return 'daily';
  const sorted = [...weekdays].sort().join(',');
  if (sorted === '1,2,3,4,5') return 'weekdays';
  return 'custom';
}

export function HabitSheet({ habit, onClose, onSave, onDelete }: HabitSheetProps) {
  const isEditing = Boolean(habit.id);
  const [title, setTitle] = useState(habit.title ?? '');
  const [colorToken, setColorToken] = useState<CategoryColorToken>(
    habit.colorToken ?? 'mint'
  );
  const [iconKey, setIconKey] = useState<string>(habit.iconKey ?? 'droplet');
  const [showIconPicker, setShowIconPicker] = useState(false);

  const [preset, setPreset] = useState<FrequencyPreset>(() =>
    inferPreset(habit.weekdays)
  );
  const [customDays, setCustomDays] = useState<number[]>(
    habit.weekdays && habit.weekdays.length > 0
      ? habit.weekdays
      : [1, 2, 3, 4, 5, 6, 0]
  );

  const [hasTime, setHasTime] = useState(
    habit.targetTimeMinutes !== undefined ? habit.targetTimeMinutes !== null : true
  );
  const [targetTimeMinutes, setTargetTimeMinutes] = useState<number>(
    habit.targetTimeMinutes ?? 8 * 60
  );
  const [durationMinutes, setDurationMinutes] = useState<number>(
    habit.durationMinutes ?? 30
  );
  const [energyLevel, setEnergyLevel] = useState<EnergyLevel>(
    habit.energyLevel ?? 1
  );
  const [reminderEnabled, setReminderEnabled] = useState(
    habit.reminderEnabled ?? true
  );
  const [keyboardInset, setKeyboardInset] = useState(0);

  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const sync = () => {
      setKeyboardInset(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    };
    sync();
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    return () => {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
    };
  }, []);

  const toggleCustomDay = (day: number) => {
    setCustomDays((prev) => {
      if (prev.includes(day)) {
        return prev.length > 1 ? prev.filter((d) => d !== day) : prev;
      }
      return [...prev, day];
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;

    const weekdays: number[] | null =
      preset === 'daily'
        ? null
        : preset === 'weekdays'
          ? [1, 2, 3, 4, 5]
          : customDays;

    const generatedId =
      habit.id ||
      `habit-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now()}`;

    const legacyCategoryMap: Record<CategoryColorToken, TaskCategory> = {
      sky: 'work',
      indigo: 'deep',
      mint: 'health',
      amber: 'errands',
      lavender: 'personal',
      coral: 'work',
    };

    onSave({
      id: generatedId,
      title: trimmed,
      category: legacyCategoryMap[colorToken] ?? 'health',
      targetTimeMinutes: hasTime ? targetTimeMinutes : null,
      durationMinutes,
      reminderEnabled: hasTime ? reminderEnabled : false,
      completedDates: habit.completedDates ?? [],
      createdAt: habit.createdAt ?? new Date().toISOString(),
      weekdays,
      energyLevel,
      colorToken,
      iconKey,
    });
  };

  const tokenStyle = COLOR_TOKEN_STYLES[colorToken];

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? 'Edit Habit' : 'New Habit'}
      style={{ paddingBottom: keyboardInset }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="sheet-panel" onSubmit={handleSubmit}>
        <div className="sheet-grab" aria-hidden="true" />
        <div className="sheet-header">
          <h2 className="sheet-title">{isEditing ? 'Edit Habit' : 'New Habit'}</h2>
          <button
            type="button"
            className="header-icon-btn"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="sheet-icon-btn"
            style={{ backgroundColor: tokenStyle.wash, color: tokenStyle.solid }}
            onClick={() => setShowIconPicker((s) => !s)}
            aria-label="Choose habit icon and color"
          >
            {createElement(getIconComponent(iconKey), { size: 20, strokeWidth: 1.75 })}
          </button>
          <input
            className="text-input"
            aria-label="Habit Name"
            placeholder="e.g., Morning Hydration"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </div>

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
              {Object.entries(ICON_REGISTRY)
                .slice(0, 18)
                .map(([key, IconComp]) => (
                  <button
                    key={key}
                    type="button"
                    className={`icon-grid-btn ${iconKey === key ? 'active' : ''}`}
                    style={
                      iconKey === key
                        ? { backgroundColor: tokenStyle.wash, color: tokenStyle.deep }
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

        <div className="field-group">
          <span className="field-label">Frequency</span>
          <div className="segmented">
            <button
              type="button"
              className={`seg-btn ${preset === 'daily' ? 'active' : ''}`}
              onClick={() => setPreset('daily')}
            >
              Daily
            </button>
            <button
              type="button"
              className={`seg-btn ${preset === 'weekdays' ? 'active' : ''}`}
              onClick={() => setPreset('weekdays')}
            >
              Weekdays
            </button>
            <button
              type="button"
              className={`seg-btn ${preset === 'custom' ? 'active' : ''}`}
              onClick={() => setPreset('custom')}
            >
              Custom
            </button>
          </div>
          {preset === 'custom' && (
            <div className="chip-row" style={{ marginTop: 6 }}>
              {WEEKDAY_BUTTONS.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  className={`chip-btn ${customDays.includes(d.value) ? 'active' : ''}`}
                  onClick={() => toggleCustomDay(d.value)}
                >
                  {d.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="field-group">
          <span className="field-label">Energy Impact (per 30m)</span>
          <div className="chip-row">
            {ENERGY_OPTIONS.map((opt) => (
              <button
                key={opt.level}
                type="button"
                className={`chip-btn tnum ${energyLevel === opt.level ? 'active' : ''}`}
                onClick={() => setEnergyLevel(opt.level)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field-group">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="field-label">Show on Daily Timeline</span>
            <div className="segmented">
              <button
                type="button"
                className={`seg-btn ${!hasTime ? 'active' : ''}`}
                onClick={() => setHasTime(false)}
              >
                Anytime
              </button>
              <button
                type="button"
                className={`seg-btn ${hasTime ? 'active' : ''}`}
                onClick={() => setHasTime(true)}
              >
                Scheduled Time
              </button>
            </div>
          </div>
        </div>

        {hasTime && (
          <>
            <div className="form-grid-2">
              <div className="field-group">
                <label className="field-label" htmlFor="habit-edit-time">
                  Daily Time
                </label>
                <input
                  id="habit-edit-time"
                  type="time"
                  step={900}
                  className="text-input tnum"
                  value={toTimeInputValue(targetTimeMinutes)}
                  onChange={(e) => {
                    const parsed = fromTimeInputValue(e.target.value);
                    if (parsed !== null) setTargetTimeMinutes(snapMinutes(parsed, 15));
                  }}
                />
              </div>

              <div className="field-group">
                <span className="field-label">Reminder Alert</span>
                <button
                  type="button"
                  className={`chip-btn ${reminderEnabled ? 'active' : ''}`}
                  style={{
                    minHeight: 42,
                    justifyContent: 'center',
                    background: reminderEnabled ? undefined : 'var(--bg-subtle)',
                  }}
                  onClick={() => setReminderEnabled((r) => !r)}
                >
                  {reminderEnabled ? 'Alert Enabled' : 'Alert Off'}
                </button>
              </div>
            </div>

            <div className="field-group">
              <span className="field-label">Block Duration</span>
              <div className="chip-row">
                {DURATION_OPTIONS.slice(0, 4).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`chip-btn tnum ${durationMinutes === d ? 'active' : ''}`}
                    style={{
                      background: durationMinutes === d ? undefined : 'var(--bg-subtle)',
                    }}
                    onClick={() => setDurationMinutes(d)}
                  >
                    {formatDuration(d)}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        <div className="sheet-sticky-footer">
          <div>
            {isEditing && habit.id && onDelete && (
              <button
                type="button"
                className="ghost-btn"
                onClick={() => onDelete(habit.id!)}
                style={{ color: 'var(--cat-coral)' }}
                aria-label="Delete habit"
              >
                <Trash2 size={15} strokeWidth={1.75} />
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="ghost-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="sky-btn">
              {isEditing ? 'Save Changes' : 'Save Habit'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
