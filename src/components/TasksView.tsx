import { Bell, Calendar, Check, Clock, Plus, Search } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { CATEGORY_META, DURATION_OPTIONS, PRIORITY_META } from '../constants';
import type { Task, TaskCategory, TaskPriority } from '../types';
import { formatDuration, formatMinutes, toDateKey } from '../utils/date';

interface TasksViewProps {
  tasks: Task[];
  onQuickAdd: (payload: {
    title: string;
    category: TaskCategory;
    priority: TaskPriority;
    durationMinutes: number;
    scheduleToday: boolean;
  }) => void;
  onToggleTask: (taskId: string) => void;
  onEditTask: (task: Task) => void;
  onAutoScheduleTask: (taskId: string) => void;
}

type TaskFilter = 'inbox' | 'today' | 'all' | 'done';

export function TasksView({
  tasks,
  onQuickAdd,
  onToggleTask,
  onEditTask,
  onAutoScheduleTask,
}: TasksViewProps) {
  const todayKey = toDateKey();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [filter, setFilter] = useState<TaskFilter>('all');
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TaskCategory>('work');
  const [priority, setPriority] = useState<TaskPriority>('normal');
  const [durationMinutes, setDurationMinutes] = useState<number>(30);
  const [scheduleToday, setScheduleToday] = useState(false);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks
      .filter((t) => {
        if (q && !t.title.toLowerCase().includes(q)) return false;
        if (filter === 'inbox') return !t.completed && t.startMinutes === null;
        if (filter === 'today') return !t.completed && t.scheduledDate === todayKey;
        if (filter === 'done') return t.completed;
        return !t.completed;
      })
      .sort((a, b) => {
        const priOrder: Record<TaskPriority, number> = { high: 0, normal: 1, low: 2 };
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        if (priOrder[a.priority] !== priOrder[b.priority]) {
          return priOrder[a.priority] - priOrder[b.priority];
        }
        return (a.startMinutes ?? 9999) - (b.startMinutes ?? 9999);
      });
  }, [tasks, filter, search, todayKey]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    onQuickAdd({
      title: trimmed,
      category,
      priority,
      durationMinutes,
      scheduleToday,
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
            placeholder="Add a task..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="New task title"
          />
          <button type="submit" className="sky-btn">
            <Plus size={16} strokeWidth={2} />
            <span>Add</span>
          </button>
        </div>

        <div className="chip-row">
          {(Object.keys(CATEGORY_META) as TaskCategory[]).map((cat) => (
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
            {(Object.keys(PRIORITY_META) as TaskPriority[]).map((p) => (
              <button
                key={p}
                type="button"
                className={`chip-btn ${priority === p ? 'active' : ''}`}
                onClick={() => setPriority(p)}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: PRIORITY_META[p].dotColor,
                  }}
                />
                {PRIORITY_META[p].label}
              </button>
            ))}
            {DURATION_OPTIONS.slice(0, 4).map((d) => (
              <button
                key={d}
                type="button"
                className={`chip-btn tnum ${durationMinutes === d ? 'active' : ''}`}
                onClick={() => setDurationMinutes(d)}
              >
                {formatDuration(d)}
              </button>
            ))}
          </div>

          <button
            type="button"
            className={`chip-btn ${scheduleToday ? 'active' : ''}`}
            onClick={() => setScheduleToday((s) => !s)}
          >
            <Calendar size={12} strokeWidth={1.75} />
            {scheduleToday ? 'Auto-schedule Today' : 'Save to Inbox'}
          </button>
        </div>
      </form>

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
              { id: 'inbox', label: 'Unscheduled' },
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

        <div style={{ position: 'relative', flex: '1 1 180px', maxWidth: 260 }}>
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
            placeholder="Search tasks..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ paddingLeft: 32, minHeight: 38 }}
          />
        </div>
      </div>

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
            const cat = CATEGORY_META[task.category];
            return (
              <div key={task.id} className="task-row">
                <button
                  type="button"
                  className={`check-ring ${task.completed ? 'checked' : ''}`}
                  onClick={() => onToggleTask(task.id)}
                  aria-label={`Mark ${task.title} complete`}
                  style={{
                    marginTop: 2,
                    borderColor: cat.color,
                    backgroundColor: task.completed ? cat.color : 'transparent',
                  }}
                >
                  {task.completed && <Check size={12} strokeWidth={2.25} />}
                </button>

                <div className="task-row-body" onClick={() => onEditTask(task)}>
                  <div className={`task-row-title ${task.completed ? 'done' : ''}`}>
                    {task.title}
                  </div>
                  <div className="task-row-meta tnum">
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
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: '50%',
                          background: PRIORITY_META[task.priority].dotColor,
                        }}
                      />
                      {PRIORITY_META[task.priority].label}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <Clock size={11} strokeWidth={1.75} />
                      {formatDuration(task.durationMinutes)}
                    </span>
                    {task.scheduledDate && task.startMinutes !== null && (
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
                    {task.reminderMinutesBefore !== null && task.startMinutes !== null && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Bell size={11} strokeWidth={1.75} />
                        {task.reminderMinutesBefore === 0
                          ? 'At time'
                          : `-${task.reminderMinutesBefore}m`}
                      </span>
                    )}
                  </div>
                </div>

                {!task.completed && task.startMinutes === null && (
                  <button
                    type="button"
                    className="subtle-pill-btn"
                    onClick={() => onAutoScheduleTask(task.id)}
                  >
                    Schedule
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
