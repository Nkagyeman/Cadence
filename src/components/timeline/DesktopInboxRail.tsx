import { CalendarPlus, Check, Clock, Inbox, PanelRightClose, Plus } from 'lucide-react';
import { useState } from 'react';
import {
  getIconComponent,
  parseQuickAdd,
  resolveColorTokenStyle,
  type ParsedQuickAdd,
} from '../../lib/schedule';
import type { Task } from '../../types';
import { formatDuration } from '../../utils/date';

interface DesktopInboxRailProps {
  tasks: Task[];
  todayKey: string;
  timezone: string;
  onQuickAddParsed: (parsed: ParsedQuickAdd, scheduleDirectly: boolean) => void;
  onToggleTask: (taskId: string) => void;
  onEditTask: (task: Task) => void;
  onAutoScheduleTask: (taskId: string) => void;
}

export function DesktopInboxRail({
  tasks,
  todayKey,
  timezone,
  onQuickAddParsed,
  onToggleTask,
  onEditTask,
  onAutoScheduleTask,
}: DesktopInboxRailProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [quickInput, setQuickInput] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickInput.trim();
    if (!trimmed) return;
    const parsed = parseQuickAdd(trimmed, { baseDate: todayKey, timezone });
    onQuickAddParsed(
      { ...parsed, cleanTitle: parsed.cleanTitle || trimmed },
      parsed.startTime !== null || parsed.isAllDay
    );
    setQuickInput('');
  };

  if (collapsed) {
    return (
      <div className="desktop-inbox-collapsed">
        <button
          type="button"
          className="ghost-btn"
          style={{ padding: '0 10px', minHeight: 36 }}
          onClick={() => setCollapsed(false)}
          aria-label="Expand Inbox rail"
        >
          <Inbox size={15} strokeWidth={1.75} />
          <span className="tnum">{tasks.length}</span>
        </button>
      </div>
    );
  }

  return (
    <aside className="desktop-inbox-rail" aria-label="Desktop Inbox Split Rail">
      <div className="desktop-inbox-head">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 14 }}>
          <Inbox size={15} strokeWidth={1.75} style={{ color: 'var(--sky-primary)' }} />
          <span>Inbox</span>
          <span className="tnum" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
            {tasks.length}
          </span>
        </div>
        <button
          type="button"
          className="header-icon-btn"
          style={{ width: 28, height: 28 }}
          onClick={() => setCollapsed(true)}
          aria-label="Collapse Inbox rail"
        >
          <PanelRightClose size={15} strokeWidth={1.75} />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="input-row" style={{ marginBottom: 10 }}>
        <input
          className="text-input"
          style={{ minHeight: 36 }}
          placeholder="Add to inbox..."
          value={quickInput}
          onChange={(e) => setQuickInput(e.target.value)}
          aria-label="Desktop inbox quick add"
        />
        <button
          type="submit"
          className="sky-btn"
          style={{ minHeight: 36, padding: '0 11px' }}
          aria-label="Add inbox item"
        >
          <Plus size={15} strokeWidth={2} />
        </button>
      </form>

      <div className="flat-list">
        {tasks.length === 0 ? (
          <div style={{ padding: '16px 4px', fontSize: 13, color: 'var(--ink-muted)' }}>
            Inbox clear.
          </div>
        ) : (
          tasks.map((task) => {
            const style = resolveColorTokenStyle(task.colorToken, task.category);
            const Icon = getIconComponent(task.iconKey, task.category);
            return (
              <div key={task.id} className="task-row" style={{ padding: '9px 2px', alignItems: 'center' }}>
                <button
                  type="button"
                  className={`check-ring ${task.completed ? 'checked' : ''}`}
                  style={{
                    width: 18,
                    height: 18,
                    minWidth: 18,
                    borderColor: style.solid,
                    backgroundColor: task.completed ? style.solid : 'transparent',
                  }}
                  onClick={() => onToggleTask(task.id)}
                  aria-label={`Complete ${task.title}`}
                >
                  {task.completed && <Check size={10} strokeWidth={2.25} />}
                </button>

                <div
                  className="task-row-body"
                  onClick={() => onEditTask(task)}
                  style={{ minWidth: 0 }}
                >
                  <div
                    className="task-row-title"
                    style={{
                      fontSize: 13.5,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {task.title}
                  </div>
                  <div className="task-row-meta tnum" style={{ marginTop: 2, fontSize: 11 }}>
                    <Icon size={11} strokeWidth={1.75} style={{ color: style.deep }} />
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                      <Clock size={10} strokeWidth={1.75} />
                      {formatDuration(task.durationMinutes)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  className="subtle-pill-btn"
                  style={{ minHeight: 26, padding: '0 8px', fontSize: 11 }}
                  onClick={() => onAutoScheduleTask(task.id)}
                  title="Auto-fit into today's free gap"
                >
                  <CalendarPlus size={12} strokeWidth={1.75} />
                </button>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
