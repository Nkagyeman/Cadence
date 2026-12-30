import { Play, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import {
  CATEGORY_META,
  DURATION_OPTIONS,
  PRIORITY_META,
  REMINDER_OPTIONS,
} from '../constants';
import type {
  ReminderOffsetMinutes,
  Task,
  TaskCategory,
  TaskPriority,
} from '../types';
import {
  formatDuration,
  fromTimeInputValue,
  snapMinutes,
  toDateKey,
  toTimeInputValue,
} from '../utils/date';

interface TaskSheetProps {
  initialTask: Partial<Task> | null;
  defaultDateKey: string;
  defaultStartMinutes: number;
  onClose: () => void;
  onSave: (taskData: Omit<Task, 'id' | 'createdAt'> & { id?: string }) => void;
  onDelete?: (taskId: string) => void;
  onStartFocus?: (task: Task) => void;
}

export function TaskSheet({
  initialTask,
  defaultDateKey,
  defaultStartMinutes,
  onClose,
  onSave,
  onDelete,
  onStartFocus,
}: TaskSheetProps) {
  const isEditing = Boolean(initialTask?.id);
  const [title, setTitle] = useState(initialTask?.title ?? '');
  const [notes, setNotes] = useState(initialTask?.notes ?? '');
  const [priority, setPriority] = useState<TaskPriority>(initialTask?.priority ?? 'normal');
  const [category, setCategory] = useState<TaskCategory>(initialTask?.category ?? 'work');
  const [isAllDay, setIsAllDay] = useState(Boolean(initialTask?.isAllDay));
  const [isScheduled, setIsScheduled] = useState(
    !initialTask?.isAllDay &&
      initialTask?.startMinutes !== null &&
      initialTask?.startMinutes !== undefined
  );
  const [scheduledDate, setScheduledDate] = useState(
    initialTask?.scheduledDate ?? defaultDateKey ?? toDateKey()
  );
  const [startMinutes, setStartMinutes] = useState<number>(
    initialTask?.startMinutes ?? defaultStartMinutes
  );
  const [durationMinutes, setDurationMinutes] = useState<number>(
    initialTask?.durationMinutes ?? 60
  );
  const [reminderMinutesBefore, setReminderMinutesBefore] =
    useState<ReminderOffsetMinutes>(
      initialTask?.reminderMinutesBefore !== undefined
        ? initialTask.reminderMinutesBefore
        : 15
    );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;

    onSave({
      id: initialTask?.id,
      title: trimmed,
      notes: notes.trim() || undefined,
      completed: initialTask?.completed ?? false,
      completedAt: initialTask?.completedAt,
      priority,
      category,
      scheduledDate: isAllDay || isScheduled ? scheduledDate : null,
      startMinutes: isAllDay ? 0 : isScheduled ? startMinutes : null,
      durationMinutes: isAllDay ? 60 : durationMinutes,
      reminderMinutesBefore: isScheduled && !isAllDay ? reminderMinutesBefore : null,
      isAllDay,
      seriesId: initialTask?.seriesId,
      occurrenceKey: initialTask?.occurrenceKey,
      isException: initialTask?.isException,
      rrule: initialTask?.rrule,
      energyLevel: initialTask?.energyLevel,
      iconKey: initialTask?.iconKey,
      colorToken: initialTask?.colorToken,
      subtasks: initialTask?.subtasks,
    });
  };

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
      <form className="sheet-panel" onSubmit={handleSubmit}>
        <div className="sheet-header">
          <h2 className="sheet-title">{isEditing ? 'Edit Task' : 'New Task'}</h2>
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
          <label className="field-label" htmlFor="task-title-input">
            Title
          </label>
          <input
            id="task-title-input"
            className="text-input"
            placeholder="e.g., Draft quarterly roadmap"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            autoFocus
            required
          />
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="task-notes-input">
            Notes (optional)
          </label>
          <textarea
            id="task-notes-input"
            className="text-input"
            rows={2}
            placeholder="Context, links, or checklist..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            style={{ resize: 'vertical' }}
          />
        </div>

        <div className="field-group">
          <span className="field-label">Category</span>
          <div className="chip-row">
            {(Object.keys(CATEGORY_META) as TaskCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                className={`chip-btn ${category === cat ? 'active' : ''}`}
                style={{ background: category === cat ? undefined : 'var(--bg-subtle)' }}
                onClick={() => setCategory(cat)}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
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
          <span className="field-label">Priority</span>
          <div className="chip-row">
            {(Object.keys(PRIORITY_META) as TaskPriority[]).map((p) => (
              <button
                key={p}
                type="button"
                className={`chip-btn ${priority === p ? 'active' : ''}`}
                style={{ background: priority === p ? undefined : 'var(--bg-subtle)' }}
                onClick={() => setPriority(p)}
              >
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: PRIORITY_META[p].dotColor,
                  }}
                />
                {PRIORITY_META[p].label}
              </button>
            ))}
          </div>
        </div>

        <div className="field-group">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="field-label">Schedule</span>
            <div className="segmented">
              <button
                type="button"
                className={`seg-btn ${!isScheduled && !isAllDay ? 'active' : ''}`}
                onClick={() => {
                  setIsAllDay(false);
                  setIsScheduled(false);
                }}
              >
                Inbox
              </button>
              <button
                type="button"
                className={`seg-btn ${isAllDay ? 'active' : ''}`}
                onClick={() => {
                  setIsAllDay(true);
                  setIsScheduled(false);
                }}
              >
                All-Day
              </button>
              <button
                type="button"
                className={`seg-btn ${isScheduled && !isAllDay ? 'active' : ''}`}
                onClick={() => {
                  setIsAllDay(false);
                  setIsScheduled(true);
                }}
              >
                Time Block
              </button>
            </div>
          </div>
        </div>

        {(isScheduled || isAllDay) && (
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
            {isScheduled && !isAllDay && (
              <div className="field-group">
                <label className="field-label" htmlFor="task-time-input">
                  Start Time
                </label>
                <input
                  id="task-time-input"
                  type="time"
                  step={900}
                  className="text-input tnum"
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

        {isScheduled && !isAllDay && (
          <>

            <div className="field-group">
              <span className="field-label">Duration</span>
              <div className="chip-row">
                {DURATION_OPTIONS.map((dur) => (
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

            <div className="field-group">
              <span className="field-label">Reminder Alert</span>
              <div className="chip-row">
                {REMINDER_OPTIONS.map((opt) => (
                  <button
                    key={String(opt.value)}
                    type="button"
                    className={`chip-btn ${reminderMinutesBefore === opt.value ? 'active' : ''}`}
                    style={{
                      background:
                        reminderMinutesBefore === opt.value ? undefined : 'var(--bg-subtle)',
                    }}
                    onClick={() => setReminderMinutesBefore(opt.value)}
                  >
                    {opt.label}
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
            gap: 10,
            paddingTop: 10,
            borderTop: '1px solid var(--border-hairline)',
          }}
        >
          <div style={{ display: 'flex', gap: 8 }}>
            {isEditing && initialTask?.id && onDelete && (
              <button
                type="button"
                className="ghost-btn"
                onClick={() => onDelete(initialTask.id!)}
                style={{ color: 'var(--cat-coral)' }}
                aria-label="Delete task"
              >
                <Trash2 size={15} strokeWidth={1.75} />
              </button>
            )}
            {isEditing &&
              initialTask?.id &&
              isScheduled &&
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
