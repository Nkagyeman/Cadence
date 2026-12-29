import { Bell, CalendarClock, Check, Flame, Plus, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { CATEGORY_META, DURATION_OPTIONS } from '../constants';
import type { Habit, TaskCategory } from '../types';
import {
  formatDuration,
  formatMinutes,
  fromTimeInputValue,
  snapMinutes,
  toDateKey,
  toTimeInputValue,
} from '../utils/date';
import { computeHabitStreak } from '../utils/streaks';

interface HabitsViewProps {
  habits: Habit[];
  onAddHabit: (payload: {
    title: string;
    category: TaskCategory;
    targetTimeMinutes: number | null;
    durationMinutes: number;
    reminderEnabled: boolean;
  }) => void;
  onEditHabit: (habit: Habit) => void;
  onToggleHabitDate: (habitId: string, dateKey: string) => void;
  onDeleteHabit: (habitId: string) => void;
}

export function HabitsView({
  habits,
  onAddHabit,
  onEditHabit,
  onToggleHabitDate,
  onDeleteHabit,
}: HabitsViewProps) {
  const todayKey = toDateKey();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TaskCategory>('health');
  const [scheduleTimeEnabled, setScheduleTimeEnabled] = useState(true);
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [targetTimeMinutes, setTargetTimeMinutes] = useState<number>(8 * 60);
  const [durationMinutes, setDurationMinutes] = useState<number>(30);

  const summaries = useMemo(() => {
    return habits.map((habit) => ({
      habit,
      summary: computeHabitStreak(habit.completedDates, todayKey),
    }));
  }, [habits, todayKey]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    onAddHabit({
      title: trimmed,
      category,
      targetTimeMinutes: scheduleTimeEnabled ? targetTimeMinutes : null,
      durationMinutes,
      reminderEnabled: scheduleTimeEnabled && reminderEnabled,
    });
    setTitle('');
  };

  return (
    <div className="view-body">
      <form className="composer-well" onSubmit={handleSubmit}>
        <div className="input-row">
          <input
            ref={inputRef}
            className="text-input"
            placeholder="New daily habit..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="New habit title"
          />
          <button type="submit" className="sky-btn">
            <Plus size={16} strokeWidth={2} />
            <span>Add</span>
          </button>
        </div>

        <div className="chip-row">
          {(['health', 'deep', 'personal', 'work'] as TaskCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              className={`chip-btn ${category === cat ? 'active' : ''}`}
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

        <div className="chip-row" style={{ justifyContent: 'space-between' }}>
          <div className="chip-row">
            <button
              type="button"
              className={`chip-btn ${scheduleTimeEnabled ? 'active' : ''}`}
              onClick={() => setScheduleTimeEnabled((s) => !s)}
            >
              <CalendarClock size={12} strokeWidth={1.75} />
              {scheduleTimeEnabled ? 'Timeline Time On' : 'Anytime (No Slot)'}
            </button>

            {scheduleTimeEnabled && (
              <>
                <input
                  type="time"
                  step={900}
                  className="text-input tnum"
                  value={toTimeInputValue(targetTimeMinutes)}
                  onChange={(e) => {
                    const parsed = fromTimeInputValue(e.target.value);
                    if (parsed !== null) setTargetTimeMinutes(snapMinutes(parsed, 15));
                  }}
                  style={{ width: 118, minHeight: 34, padding: '4px 8px' }}
                  aria-label="Habit timeline time"
                />
                {DURATION_OPTIONS.slice(0, 3).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`chip-btn tnum ${durationMinutes === d ? 'active' : ''}`}
                    onClick={() => setDurationMinutes(d)}
                  >
                    {formatDuration(d)}
                  </button>
                ))}
              </>
            )}
          </div>

          {scheduleTimeEnabled && (
            <button
              type="button"
              className={`chip-btn ${reminderEnabled ? 'active' : ''}`}
              onClick={() => setReminderEnabled((r) => !r)}
            >
              <Bell size={12} strokeWidth={1.75} />
              {reminderEnabled ? 'Reminder On' : 'Reminder Off'}
            </button>
          )}
        </div>

        {scheduleTimeEnabled && (
          <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
            Habits with an assigned time appear on your daily timeline automatically.
          </div>
        )}
      </form>

      {summaries.length === 0 ? (
        <div className="empty-state">
          <span>No daily habits yet.</span>
          <button
            type="button"
            className="subtle-pill-btn"
            onClick={() => inputRef.current?.focus()}
          >
            Add a daily habit
          </button>
        </div>
      ) : (
        <div className="flat-list">
          {summaries.map(({ habit, summary }) => {
            const cat = CATEGORY_META[habit.category];
            return (
              <div key={habit.id} className="habit-row">
                <div className="habit-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
                    <button
                      type="button"
                      className={`check-ring ${summary.completedToday ? 'checked' : ''}`}
                      onClick={() => onToggleHabitDate(habit.id, todayKey)}
                      aria-label={`Check in ${habit.title} for today`}
                      style={{
                        width: 26,
                        height: 26,
                        minWidth: 26,
                        borderColor: cat.color,
                        backgroundColor: summary.completedToday ? cat.color : 'transparent',
                      }}
                    >
                      {summary.completedToday && <Check size={14} strokeWidth={2.25} />}
                    </button>
                    <div
                      onClick={() => onEditHabit(habit)}
                      style={{ cursor: 'pointer' }}
                    >
                      <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--ink-primary)' }}>
                        {habit.title}
                      </div>
                      <div
                        className="tnum"
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          gap: 10,
                          marginTop: 2,
                          fontSize: 12,
                          color: 'var(--ink-secondary)',
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <span
                            style={{
                              width: 7,
                              height: 7,
                              borderRadius: '50%',
                              background: cat.color,
                            }}
                          />
                          {cat.label}
                        </span>
                        {habit.targetTimeMinutes !== null && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                            <CalendarClock size={11} strokeWidth={1.75} />
                            {formatMinutes(habit.targetTimeMinutes)} ·{' '}
                            {formatDuration(habit.durationMinutes ?? 30)}
                          </span>
                        )}
                        {habit.reminderEnabled && habit.targetTimeMinutes !== null && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                            <Bell size={11} strokeWidth={1.75} />
                          </span>
                        )}
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                            color: 'var(--sky-deep)',
                            fontWeight: 600,
                          }}
                        >
                          <Flame size={11} strokeWidth={1.75} />
                          {summary.currentStreak}d
                        </span>
                        <span>Best {summary.bestStreak}d</span>
                        <span>{summary.completionRate28d}% 28d</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="header-icon-btn"
                    onClick={() => onDeleteHabit(habit.id)}
                    aria-label={`Delete habit ${habit.title}`}
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    <Trash2 size={15} strokeWidth={1.75} />
                  </button>
                </div>

                <div>
                  <div className="section-heading" style={{ marginBottom: 6 }}>
                    <span>Last 7 Days</span>
                    <span className="tnum">{summary.totalCompletions} total</span>
                  </div>
                  <div className="week-check-strip">
                    {summary.last7Days.map((cell) => (
                      <button
                        key={cell.dateKey}
                        type="button"
                        className={`day-toggle ${cell.done ? 'done' : ''}`}
                        onClick={() => onToggleHabitDate(habit.id, cell.dateKey)}
                        aria-label={`Toggle ${habit.title} for ${cell.dateKey}`}
                      >
                        <span>{cell.label}</span>
                        {cell.done ? (
                          <Check size={13} strokeWidth={2.25} />
                        ) : (
                          <span style={{ opacity: 0.4 }}>·</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="section-heading" style={{ marginBottom: 6 }}>
                    <span>28-Day Consistency</span>
                  </div>
                  <div className="matrix-28" aria-label="28 day consistency grid">
                    {summary.last28Days.map((cell) => (
                      <div
                        key={cell.dateKey}
                        title={`${cell.dateKey}: ${cell.done ? 'Done' : 'Missed'}`}
                        className={`matrix-cell ${cell.done ? 'done' : ''}`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
