import {
  Bell,
  CalendarClock,
  Check,
  ChevronDown,
  Flame,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { createElement, useMemo, useRef, useState } from 'react';
import { CATEGORY_META, DURATION_OPTIONS } from '../constants';
import {
  computeHabitStats,
  getTodayDateKeyInTimezone,
} from '../lib/habits/streaks';
import { getIconComponent, resolveColorTokenStyle } from '../lib/schedule';
import type { Habit, TaskCategory } from '../types';
import {
  formatDuration,
  formatMinutes,
  fromTimeInputValue,
  snapMinutes,
  toDateKey,
  toTimeInputValue,
} from '../utils/date';
import { HabitHeatmap } from './habits/HabitHeatmap';

interface HabitsViewProps {
  habits: Habit[];
  timezone?: string;
  onAddHabit: (payload: {
    title: string;
    category: TaskCategory;
    targetTimeMinutes: number | null;
    durationMinutes: number;
    reminderEnabled: boolean;
  }) => void;
  onOpenNewHabitSheet?: () => void;
  onEditHabit: (habit: Habit) => void;
  onToggleHabitDate: (habitId: string, dateKey: string) => void;
  onDeleteHabit: (habitId: string) => void;
}

export function HabitsView({
  habits,
  timezone = 'UTC',
  onAddHabit,
  onOpenNewHabitSheet,
  onEditHabit,
  onToggleHabitDate,
  onDeleteHabit,
}: HabitsViewProps) {
  const todayKey = useMemo(
    () => (timezone ? getTodayDateKeyInTimezone(timezone) : toDateKey()),
    [timezone]
  );
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TaskCategory>('health');
  const [scheduleTimeEnabled, setScheduleTimeEnabled] = useState(true);
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [targetTimeMinutes, setTargetTimeMinutes] = useState<number>(8 * 60);
  const [durationMinutes, setDurationMinutes] = useState<number>(30);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const summaries = useMemo(() => {
    return habits.map((habit) => ({
      habit,
      stats: computeHabitStats(
        { weekdays: habit.weekdays, rrule: habit.rrule },
        habit.completedDates,
        todayKey,
        84
      ),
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

        <div className="chip-row" style={{ justifyContent: 'space-between' }}>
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

          {onOpenNewHabitSheet && (
            <button
              type="button"
              className="settings-text-btn"
              onClick={onOpenNewHabitSheet}
              style={{ fontSize: 12.5, padding: '4px 6px' }}
            >
              Custom schedule
            </button>
          )}
        </div>

        <div className="chip-row" style={{ justifyContent: 'space-between' }}>
          <div className="chip-row">
            <button
              type="button"
              className={`chip-btn ${scheduleTimeEnabled ? 'active' : ''}`}
              onClick={() => setScheduleTimeEnabled((s) => !s)}
            >
              <CalendarClock size={12} strokeWidth={1.75} />
              {scheduleTimeEnabled ? 'Timeline Time On' : 'Anytime'}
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
          {summaries.map(({ habit, stats }) => {
            const style = resolveColorTokenStyle(habit.colorToken, habit.category);
            const isExpanded = expandedId === habit.id;

            return (
              <div key={habit.id} className="habit-row">
                <div className="habit-row-top">
                  <button
                    type="button"
                    className="habit-row-trigger"
                    aria-expanded={isExpanded}
                    onClick={() =>
                      setExpandedId((prev) => (prev === habit.id ? null : habit.id))
                    }
                  >
                    <span
                      className="habit-icon-circle"
                      style={{
                        backgroundColor: style.wash,
                        color: style.solid,
                      }}
                    >
                      {createElement(getIconComponent(habit.iconKey, habit.category), {
                        size: 16,
                        strokeWidth: 1.75,
                      })}
                    </span>

                    <div className="habit-main-col">
                      <div className="habit-title-line">
                        <span className="habit-title-text">{habit.title}</span>
                        <ChevronDown
                          size={14}
                          strokeWidth={1.75}
                          style={{
                            color: 'var(--ink-muted)',
                            transform: isExpanded ? 'rotate(180deg)' : 'none',
                            transition: 'transform 160ms ease-out',
                            flexShrink: 0,
                          }}
                        />
                      </div>

                      <div className="habit-meta-line tnum">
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
                          {stats.currentStreak}d
                        </span>
                        <span>Best {stats.bestStreak}d</span>
                        <span>{stats.adherence30d}% 30d</span>
                        {habit.targetTimeMinutes !== null && (
                          <span>{formatMinutes(habit.targetTimeMinutes)}</span>
                        )}
                      </div>

                      <div className="habit-7d-strip" aria-label="Last 7 days">
                        {stats.recent7Days.map((cell) => {
                          const isDone = cell.status === 'completed';
                          const isPendingToday = cell.status === 'today_pending';
                          return (
                            <span
                              key={cell.dateKey}
                              className="habit-7d-cell"
                              title={`${cell.dateKey}: ${cell.status}`}
                            >
                              <span
                                className="habit-7d-dot"
                                style={{
                                  backgroundColor: isDone ? style.solid : '#E8F4FC',
                                  border: isPendingToday
                                    ? `1.5px solid ${style.solid}`
                                    : '1px solid transparent',
                                }}
                              />
                              <span className="habit-7d-label">{cell.label}</span>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    className="vtl-check-hitbox"
                    onClick={() => onToggleHabitDate(habit.id, todayKey)}
                    aria-label={`Check in ${habit.title} for today`}
                  >
                    <span
                      className={`check-ring ${stats.completedToday ? 'checked' : ''}`}
                      style={{
                        borderColor: style.solid,
                        backgroundColor: stats.completedToday
                          ? style.solid
                          : 'transparent',
                      }}
                    >
                      {stats.completedToday && <Check size={12} strokeWidth={2.25} />}
                    </span>
                  </button>
                </div>

                {isExpanded && (
                  <div className="habit-detail-drawer">
                    <div className="habit-stats-bar tnum">
                      <span>7d: {stats.adherence7d}%</span>
                      <span>30d: {stats.adherence30d}%</span>
                      <span>12w: {stats.adherenceWindow}%</span>
                      <span>{stats.totalCompletions} check-ins</span>
                    </div>

                    <HabitHeatmap
                      cells={stats.heatmapCells}
                      accentColor={style.solid}
                      onToggleDate={(dateKey) => onToggleHabitDate(habit.id, dateKey)}
                    />

                    <div className="habit-drawer-actions">
                      <button
                        type="button"
                        className="subtle-pill-btn"
                        onClick={() => onEditHabit(habit)}
                      >
                        <Pencil size={13} strokeWidth={1.75} />
                        <span>Edit habit</span>
                      </button>
                      <button
                        type="button"
                        className="settings-text-btn danger"
                        onClick={() => onDeleteHabit(habit.id)}
                        aria-label={`Delete habit ${habit.title}`}
                      >
                        <Trash2 size={13} strokeWidth={1.75} />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
