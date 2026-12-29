import { Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { CATEGORY_META, DURATION_OPTIONS } from '../constants';
import type { Habit, TaskCategory } from '../types';
import {
  formatDuration,
  fromTimeInputValue,
  snapMinutes,
  toTimeInputValue,
} from '../utils/date';

interface HabitSheetProps {
  habit: Habit;
  onClose: () => void;
  onSave: (updated: Habit) => void;
  onDelete: (habitId: string) => void;
}

export function HabitSheet({ habit, onClose, onSave, onDelete }: HabitSheetProps) {
  const [title, setTitle] = useState(habit.title);
  const [category, setCategory] = useState<TaskCategory>(habit.category);
  const [hasTime, setHasTime] = useState(habit.targetTimeMinutes !== null);
  const [targetTimeMinutes, setTargetTimeMinutes] = useState<number>(
    habit.targetTimeMinutes ?? 8 * 60
  );
  const [durationMinutes, setDurationMinutes] = useState<number>(
    habit.durationMinutes ?? 30
  );
  const [reminderEnabled, setReminderEnabled] = useState(habit.reminderEnabled);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    onSave({
      ...habit,
      title: trimmed,
      category,
      targetTimeMinutes: hasTime ? targetTimeMinutes : null,
      durationMinutes,
      reminderEnabled: hasTime ? reminderEnabled : false,
    });
  };

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Edit Habit"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="sheet-panel" onSubmit={handleSubmit}>
        <div className="sheet-header">
          <h2 className="sheet-title">Edit Daily Habit</h2>
          <button
            type="button"
            className="header-icon-btn"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="habit-edit-title">
            Habit Name
          </label>
          <input
            id="habit-edit-title"
            className="text-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </div>

        <div className="field-group">
          <span className="field-label">Category</span>
          <div className="chip-row">
            {(['health', 'deep', 'personal', 'work'] as TaskCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                className={`chip-btn ${category === cat ? 'active' : ''}`}
                style={{ background: category === cat ? undefined : 'var(--bg-subtle)' }}
                onClick={() => setCategory(cat)}
              >
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: CATEGORY_META[cat].color,
                  }}
                />
                {CATEGORY_META[cat].label}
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

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingTop: 10,
            borderTop: '1px solid var(--border-hairline)',
          }}
        >
          <button
            type="button"
            className="ghost-btn"
            style={{ color: 'var(--cat-coral)' }}
            onClick={() => onDelete(habit.id)}
            aria-label="Delete habit"
          >
            <Trash2 size={15} strokeWidth={1.75} />
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="ghost-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="sky-btn">
              Save Habit
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
