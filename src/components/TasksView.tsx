import {
  ArrowUpDown,
  Calendar,
  Check,
  Clock,
  Plus,
  Search,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import {
  getIconComponent,
  minutesToHHMM,
  parseQuickAdd,
  resolveColorTokenStyle,
  type ParsedQuickAdd,
} from '../lib/schedule';
import type { Task } from '../types';
import { formatDuration, formatMinutes, toDateKey } from '../utils/date';

interface TasksViewProps {
  tasks: Task[];
  timezone: string;
  onQuickAddParsed: (parsed: ParsedQuickAdd, scheduleDirectly: boolean) => void;
  onToggleTask: (taskId: string) => void;
  onEditTask: (task: Task) => void;
  onAutoScheduleTask: (taskId: string) => void;
  onOpenAIIntake?: () => void;
}

type TaskFilter = 'inbox' | 'today' | 'all' | 'done';
type TaskSort = 'manual' | 'energy' | 'duration';

export function TasksView({
  tasks,
  timezone,
  onQuickAddParsed,
  onToggleTask,
  onEditTask,
  onAutoScheduleTask,
  onOpenAIIntake,
}: TasksViewProps) {
  const todayKey = toDateKey();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [filter, setFilter] = useState<TaskFilter>('all');
  const [sortBy, setSortBy] = useState<TaskSort>('manual');
  const [search, setSearch] = useState('');
  const [quickInput, setQuickInput] = useState('');
  const [scheduleOverride, setScheduleOverride] = useState<boolean | null>(null);

  const parsedQuick = useMemo(() => {
    if (!quickInput.trim()) return null;
    return parseQuickAdd(quickInput, { baseDate: todayKey, timezone });
  }, [quickInput, todayKey, timezone]);

  const hasTimeHint = Boolean(
    parsedQuick && (parsedQuick.startTime !== null || parsedQuick.isAllDay)
  );
  const scheduleDirectly = scheduleOverride ?? hasTimeHint;

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = tasks.filter((t) => {
      if (t.isCancelled) return false;
      if (q && !t.title.toLowerCase().includes(q)) return false;
      if (filter === 'inbox') return !t.completed && t.startMinutes === null && !t.isAllDay;
      if (filter === 'today') return !t.completed && t.scheduledDate === todayKey;
      if (filter === 'done') return t.completed;
      return !t.completed;
    });

    if (sortBy === 'energy') {
      return list.slice().sort((a, b) => (a.energyLevel ?? 0) - (b.energyLevel ?? 0));
    }
    if (sortBy === 'duration') {
      return list.slice().sort((a, b) => b.durationMinutes - a.durationMinutes);
    }
    return list;
  }, [tasks, filter, sortBy, search, todayKey]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickInput.trim();
    if (!trimmed) return;
    const parsed = parseQuickAdd(trimmed, { baseDate: todayKey, timezone });
    onQuickAddParsed(
      { ...parsed, cleanTitle: parsed.cleanTitle || trimmed },
      scheduleDirectly
    );
    setQuickInput('');
    setScheduleOverride(null);
  };

  return (
    <div className="view-body">
      {/* Pinned Quick-Add Composer */}
      <form className="composer-well" onSubmit={handleSubmit}>
        <div className="input-row">
          <input
            ref={inputRef}
            className="text-input"
            placeholder="Quick add (e.g. Call Alex 15:00 30m -1)..."
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            aria-label="New task title"
          />
          <button type="submit" className="sky-btn">
            <Plus size={16} strokeWidth={2} />
            <span>Add</span>
          </button>
        </div>

        <div className="chip-row" style={{ justifyContent: 'space-between' }}>
          <div className="chip-row">
            {parsedQuick?.matchedTokens.map((tok, i) => (
              <span key={`${tok.kind}-${i}`} className="parsed-token-pill tnum">
                {tok.label}
              </span>
            ))}
            {hasTimeHint && parsedQuick?.startTime !== null && (
              <button
                type="button"
                className={`chip-btn tnum ${scheduleDirectly ? 'active' : ''}`}
                onClick={() => setScheduleOverride((prev) => !(prev ?? hasTimeHint))}
              >
                <Calendar size={12} strokeWidth={1.75} />
                {scheduleDirectly
                  ? `Schedule ${minutesToHHMM(parsedQuick!.startTime!)}`
                  : 'Save to Inbox'}
              </button>
            )}
          </div>

          {onOpenAIIntake && (
            <button
              type="button"
              className="subtle-pill-btn"
              style={{ minHeight: 28, padding: '0 10px', fontSize: 11.5 }}
              onClick={onOpenAIIntake}
            >
              <Sparkles size={12} strokeWidth={1.75} />
              <span>AI Intake</span>
            </button>
          )}
        </div>
      </form>

      {/* Filter & Sort Controls */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <div className="segmented" role="tablist" aria-label="Task filters">
          {(
            [
              { id: 'all', label: 'Open' },
              { id: 'inbox', label: 'Inbox' },
              { id: 'today', label: 'Today' },
              { id: 'done', label: 'Done' },
            ] as { id: TaskFilter; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={filter === item.id}
              className={`seg-btn ${filter === item.id ? 'active' : ''}`}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 200px', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="ghost-btn"
            style={{ minHeight: 34, padding: '0 10px', fontSize: 12 }}
            onClick={() =>
              setSortBy((s) =>
                s === 'manual' ? 'energy' : s === 'energy' ? 'duration' : 'manual'
              )
            }
            aria-label="Cycle task sort"
          >
            <ArrowUpDown size={13} strokeWidth={1.75} />
            <span>
              {sortBy === 'manual' ? 'Manual' : sortBy === 'energy' ? 'Energy' : 'Duration'}
            </span>
          </button>

          <div style={{ position: 'relative', flex: '1 1 140px', maxWidth: 220 }}>
            <Search
              size={14}
              strokeWidth={1.75}
              style={{
                position: 'absolute',
                left: 11,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--ink-muted)',
              }}
            />
            <input
              className="text-input"
              placeholder="Search..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ paddingLeft: 32, minHeight: 36 }}
            />
          </div>
        </div>
      </div>

      {/* Flat Hairline Task List */}
      <div className="flat-list">
        {filteredTasks.length === 0 ? (
          <div className="empty-state">
            <span>No tasks match this view.</span>
            <button
              type="button"
              className="subtle-pill-btn"
              onClick={() => {
                if (search || filter !== 'all') {
                  setSearch('');
                  setFilter('all');
                } else {
                  inputRef.current?.focus();
                }
              }}
            >
              {search || filter !== 'all' ? 'Show open tasks' : 'Add a task'}
            </button>
          </div>
        ) : (
          filteredTasks.map((task) => {
            const style = resolveColorTokenStyle(task.colorToken, task.category);
            const Icon = getIconComponent(task.iconKey, task.category);
            const doneSub = (task.subtasks ?? []).filter((s) => s.completed).length;
            const totalSub = (task.subtasks ?? []).length;

            return (
              <div key={task.id} className="task-row" style={{ alignItems: 'center' }}>
                <span
                  className="allday-circle-btn"
                  style={{
                    width: 34,
                    height: 34,
                    backgroundColor: style.wash,
                    color: style.deep,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                  onClick={() => onEditTask(task)}
                >
                  <Icon size={16} strokeWidth={1.75} />
                </span>

                <div className="task-row-body" onClick={() => onEditTask(task)}>
                  <div className={`task-row-title ${task.completed ? 'done' : ''}`}>
                    {task.title}
                  </div>
                  <div className="task-row-meta tnum">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <Clock size={11} strokeWidth={1.75} />
                      {formatDuration(task.durationMinutes)}
                    </span>
                    {task.energyLevel !== undefined && task.energyLevel !== 0 && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 2,
                          color: task.energyLevel > 0 ? '#2FA58E' : 'var(--ink-secondary)',
                        }}
                      >
                        <Zap size={11} strokeWidth={1.75} />
                        {task.energyLevel > 0 ? `+${task.energyLevel}` : task.energyLevel}
                      </span>
                    )}
                    {totalSub > 0 && (
                      <span>
                        {doneSub}/{totalSub}
                      </span>
                    )}
                    {task.scheduledDate && !task.isAllDay && task.startMinutes !== null && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          color: 'var(--sky-deep)',
                          fontWeight: 500,
                        }}
                      >
                        <Calendar size={11} strokeWidth={1.75} />
                        {task.scheduledDate === todayKey ? 'Today' : task.scheduledDate} ·{' '}
                        {formatMinutes(task.startMinutes)}
                      </span>
                    )}
                    {task.isAllDay && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          color: 'var(--sky-deep)',
                          fontWeight: 500,
                        }}
                      >
                        <Calendar size={11} strokeWidth={1.75} />
                        {task.scheduledDate && task.scheduledDate !== todayKey
                          ? `${task.scheduledDate} · All-day`
                          : 'All-day'}
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  {!task.completed && task.startMinutes === null && !task.isAllDay && (
                    <button
                      type="button"
                      className="subtle-pill-btn"
                      onClick={() => onAutoScheduleTask(task.id)}
                    >
                      + Schedule
                    </button>
                  )}

                  <button
                    type="button"
                    className={`check-ring ${task.completed ? 'checked' : ''}`}
                    onClick={() => onToggleTask(task.id)}
                    aria-label={`Mark ${task.title} complete`}
                    style={{
                      borderColor: style.solid,
                      backgroundColor: task.completed ? style.solid : 'transparent',
                    }}
                  >
                    {task.completed && <Check size={12} strokeWidth={2.25} />}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
