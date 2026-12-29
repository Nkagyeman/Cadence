import {
  Bell,
  CalendarPlus,
  Check,
  Flame,
  GripVertical,
  Play,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CATEGORY_META, ZOOM_PIXELS_PER_HOUR } from '../constants';
import type { Habit, Task, TimelineZoomMinutes } from '../types';
import {
  clampTimeSlot,
  formatDuration,
  formatHourShort,
  formatMinutes,
  formatTimeRange,
  getMinutesSinceMidnight,
  snapMinutes,
  toDateKey,
} from '../utils/date';
import {
  computeDraggedStartMinutes,
  computeResizedDurationMinutes,
  layoutTimelineBlocks,
  type TimelineEntry,
} from '../utils/schedule';
import { computeHabitStreak } from '../utils/streaks';

interface DayTimelineProps {
  selectedDateKey: string;
  dayStartHour: number;
  dayEndHour: number;
  zoomMinutes: TimelineZoomMinutes;
  dayTasks: Task[];
  unscheduledTasks: Task[];
  rolloverCount: number;
  habits: Habit[];
  onChangeZoom: (zoom: TimelineZoomMinutes) => void;
  onToggleTask: (taskId: string) => void;
  onEditTask: (task: Task) => void;
  onEditHabit: (habit: Habit) => void;
  onMoveBlock: (kind: 'task' | 'habit', id: string, newStartMinutes: number) => void;
  onResizeBlock: (kind: 'task' | 'habit', id: string, newDurationMinutes: number) => void;
  onScheduleTaskAt: (taskId: string, startMinutes: number) => void;
  onAutoScheduleTask: (taskId: string) => void;
  onCreateAtSlot: (startMinutes: number) => void;
  onToggleHabitOnDate: (habitId: string, dateKey: string) => void;
  onRolloverTasks: () => void;
  onStartFocus: (task: Task) => void;
}

interface ActiveDragState {
  mode: 'move' | 'resize';
  kind: 'task' | 'habit';
  id: string;
  pointerId: number;
  startClientY: number;
  initialStartMinutes: number;
  initialDurationMinutes: number;
  previewStartMinutes: number;
  previewDurationMinutes: number;
}

interface InboxDragState {
  task: Task;
  pointerId: number;
  clientX: number;
  clientY: number;
  hoverStartMinutes: number | null;
}

const ZOOM_LEVELS: TimelineZoomMinutes[] = [60, 30, 15];

export function DayTimeline({
  selectedDateKey,
  dayStartHour,
  dayEndHour,
  zoomMinutes,
  dayTasks,
  unscheduledTasks,
  rolloverCount,
  habits,
  onChangeZoom,
  onToggleTask,
  onEditTask,
  onEditHabit,
  onMoveBlock,
  onResizeBlock,
  onScheduleTaskAt,
  onAutoScheduleTask,
  onCreateAtSlot,
  onToggleHabitOnDate,
  onRolloverTasks,
  onStartFocus,
}: DayTimelineProps) {
  const todayKey = toDateKey();
  const isToday = selectedDateKey === todayKey;
  const minStartMinutes = dayStartHour * 60;
  const maxEndMinutes = dayEndHour * 60;
  const pixelsPerHour = ZOOM_PIXELS_PER_HOUR[zoomMinutes];
  const slotHeight = (zoomMinutes / 60) * pixelsPerHour;
  const totalHours = Math.max(1, dayEndHour - dayStartHour);
  const gridHeight = totalHours * pixelsPerHour;

  const gridRef = useRef<HTMLDivElement | null>(null);
  const [nowMinutes, setNowMinutes] = useState(() => getMinutesSinceMidnight());
  const [dragState, setDragState] = useState<ActiveDragState | null>(null);
  const [inboxDrag, setInboxDrag] = useState<InboxDragState | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMinutes(getMinutesSinceMidnight());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const slots = useMemo(() => {
    const list: number[] = [];
    for (let m = minStartMinutes; m < maxEndMinutes; m += zoomMinutes) {
      list.push(m);
    }
    return list;
  }, [minStartMinutes, maxEndMinutes, zoomMinutes]);

  const habitSummaries = useMemo(() => {
    return habits.map((habit) => ({
      habit,
      summary: computeHabitStreak(habit.completedDates, selectedDateKey),
      todaySummary: computeHabitStreak(habit.completedDates, todayKey),
    }));
  }, [habits, selectedDateKey, todayKey]);

  const timelineEntries = useMemo<TimelineEntry[]>(() => {
    const taskEntries: TimelineEntry[] = dayTasks
      .filter((t) => t.startMinutes !== null)
      .map((task) => ({
        kind: 'task',
        id: task.id,
        title: task.title,
        category: task.category,
        completed: task.completed,
        startMinutes: task.startMinutes as number,
        durationMinutes: task.durationMinutes,
        reminderLabel:
          task.reminderMinutesBefore === null
            ? null
            : task.reminderMinutesBefore === 0
              ? 'At time'
              : `-${task.reminderMinutesBefore}m`,
        task,
      }));

    const habitEntries: TimelineEntry[] = habitSummaries
      .filter(({ habit }) => habit.targetTimeMinutes !== null)
      .map(({ habit, summary }) => ({
        kind: 'habit',
        id: habit.id,
        title: habit.title,
        category: habit.category,
        completed: habit.completedDates.includes(selectedDateKey),
        startMinutes: habit.targetTimeMinutes as number,
        durationMinutes: habit.durationMinutes ?? 30,
        reminderLabel: habit.reminderEnabled ? 'Daily' : null,
        streakDays: summary.currentStreak,
        habit,
      }));

    return [...taskEntries, ...habitEntries];
  }, [dayTasks, habitSummaries, selectedDateKey]);

  const positionedBlocks = useMemo(() => {
    return layoutTimelineBlocks(timelineEntries);
  }, [timelineEntries]);

  const startBlockDrag = (
    e: React.PointerEvent,
    entry: TimelineEntry,
    mode: 'move' | 'resize'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

    setDragState({
      mode,
      kind: entry.kind,
      id: entry.id,
      pointerId: e.pointerId,
      startClientY: e.clientY,
      initialStartMinutes: entry.startMinutes,
      initialDurationMinutes: entry.durationMinutes,
      previewStartMinutes: entry.startMinutes,
      previewDurationMinutes: entry.durationMinutes,
    });
  };

  const handleBlockPointerMove = (e: React.PointerEvent) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const deltaY = e.clientY - dragState.startClientY;

    if (dragState.mode === 'move') {
      const nextStart = computeDraggedStartMinutes(
        dragState.initialStartMinutes,
        deltaY,
        pixelsPerHour,
        dragState.initialDurationMinutes,
        minStartMinutes,
        maxEndMinutes
      );
      if (nextStart !== dragState.previewStartMinutes) {
        setDragState((prev) => (prev ? { ...prev, previewStartMinutes: nextStart } : null));
      }
    } else {
      const nextDuration = computeResizedDurationMinutes(
        dragState.initialDurationMinutes,
        dragState.initialStartMinutes,
        deltaY,
        pixelsPerHour,
        maxEndMinutes
      );
      if (nextDuration !== dragState.previewDurationMinutes) {
        setDragState((prev) =>
          prev ? { ...prev, previewDurationMinutes: nextDuration } : null
        );
      }
    }
  };

  const handleBlockPointerEnd = (e: React.PointerEvent) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    if (
      dragState.mode === 'move' &&
      dragState.previewStartMinutes !== dragState.initialStartMinutes
    ) {
      onMoveBlock(dragState.kind, dragState.id, dragState.previewStartMinutes);
    } else if (
      dragState.mode === 'resize' &&
      dragState.previewDurationMinutes !== dragState.initialDurationMinutes
    ) {
      onResizeBlock(dragState.kind, dragState.id, dragState.previewDurationMinutes);
    }
    setDragState(null);
  };

  const computeDropMinutes = (clientX: number, clientY: number, duration: number) => {
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect) return null;
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    const relY = clientY - rect.top;
    const rawMin = minStartMinutes + (relY / pixelsPerHour) * 60;
    return clampTimeSlot(snapMinutes(rawMin, 15), duration, minStartMinutes, maxEndMinutes);
  };

  const handleInboxPointerDown = (e: React.PointerEvent, task: Task) => {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setInboxDrag({
      task,
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      hoverStartMinutes: computeDropMinutes(e.clientX, e.clientY, task.durationMinutes),
    });
  };

  const handleInboxPointerMove = (e: React.PointerEvent) => {
    if (!inboxDrag || e.pointerId !== inboxDrag.pointerId) return;
    const hoverStart = computeDropMinutes(
      e.clientX,
      e.clientY,
      inboxDrag.task.durationMinutes
    );
    setInboxDrag((prev) =>
      prev
        ? {
            ...prev,
            clientX: e.clientX,
            clientY: e.clientY,
            hoverStartMinutes: hoverStart,
          }
        : null
    );
  };

  const handleInboxPointerUp = (e: React.PointerEvent) => {
    if (!inboxDrag || e.pointerId !== inboxDrag.pointerId) return;
    const dropMin = computeDropMinutes(
      e.clientX,
      e.clientY,
      inboxDrag.task.durationMinutes
    );
    if (dropMin !== null) {
      onScheduleTaskAt(inboxDrag.task.id, dropMin);
    }
    setInboxDrag(null);
  };

  const showNowLine =
    isToday && nowMinutes >= minStartMinutes && nowMinutes <= maxEndMinutes;
  const nowTop = ((nowMinutes - minStartMinutes) / 60) * pixelsPerHour;

  const zoomIdx = ZOOM_LEVELS.indexOf(zoomMinutes);
  const canZoomIn = zoomIdx < ZOOM_LEVELS.length - 1;
  const canZoomOut = zoomIdx > 0;

  return (
    <div className="view-body">
      {isToday && rolloverCount > 0 && (
        <div className="rollover-bar">
          <span>
            <strong className="tnum" style={{ color: 'var(--ink-primary)' }}>
              {rolloverCount}
            </strong>{' '}
            unfinished {rolloverCount === 1 ? 'task' : 'tasks'} from earlier
          </span>
          <button type="button" className="subtle-pill-btn" onClick={onRolloverTasks}>
            <RotateCcw size={13} strokeWidth={1.75} />
            <span>Move to Today</span>
          </button>
        </div>
      )}

      {habits.length > 0 && (
        <section aria-label="Daily Habits">
          <div className="section-heading">
            <span>Daily Habits</span>
            <span className="tnum">
              {habitSummaries.filter((h) => h.todaySummary.completedToday).length}/
              {habits.length}
            </span>
          </div>
          <div className="habit-strip">
            {habitSummaries.map(({ habit, todaySummary }) => (
              <button
                key={habit.id}
                type="button"
                className={`habit-pill ${todaySummary.completedToday ? 'done' : ''}`}
                onClick={() => onToggleHabitOnDate(habit.id, todayKey)}
              >
                <span
                  className={`check-ring ${todaySummary.completedToday ? 'checked' : ''}`}
                  style={{ width: 18, height: 18, minWidth: 18 }}
                >
                  {todaySummary.completedToday && <Check size={11} strokeWidth={2.25} />}
                </span>
                <span>{habit.title}</span>
                <span className="streak-chip tnum">
                  <Flame size={12} strokeWidth={1.75} />
                  {todaySummary.currentStreak}d
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {unscheduledTasks.length > 0 && (
        <section aria-label="Unscheduled To-Dos">
          <div className="section-heading">
            <span>Unscheduled Queue</span>
            <span className="tnum">{unscheduledTasks.length}</span>
          </div>
          <div className="inbox-tray">
            {unscheduledTasks.map((task) => (
              <div key={task.id} className="inbox-chip">
                <span
                  className="inbox-drag-handle"
                  title="Drag onto timeline"
                  onPointerDown={(e) => handleInboxPointerDown(e, task)}
                  onPointerMove={handleInboxPointerMove}
                  onPointerUp={handleInboxPointerUp}
                  onPointerCancel={() => setInboxDrag(null)}
                >
                  <GripVertical size={15} strokeWidth={1.75} />
                </span>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: CATEGORY_META[task.category].color,
                    flexShrink: 0,
                  }}
                />
                <span
                  className="inbox-chip-title"
                  onClick={() => onEditTask(task)}
                  style={{ cursor: 'pointer' }}
                >
                  {task.title}
                </span>
                <button
                  type="button"
                  className="inbox-chip-btn tnum"
                  onClick={() => onAutoScheduleTask(task.id)}
                  title="Auto-place into next open slot"
                >
                  + {formatDuration(task.durationMinutes)}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section aria-label="Time-Blocked Schedule" className="timeline-surface">
        <div className="timeline-toolbar">
          <span className="timeline-hint-text">Tap slot · Drag to shift</span>

          <div
            style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}
            aria-label="Timeline zoom controls"
          >
            <button
              type="button"
              className="zoom-step-btn"
              disabled={!canZoomOut}
              onClick={() => canZoomOut && onChangeZoom(ZOOM_LEVELS[zoomIdx - 1])}
              aria-label="Zoom out timeline"
              title="Zoom out (larger intervals)"
            >
              <ZoomOut size={13} strokeWidth={1.75} />
            </button>
            <div className="segmented" role="group" aria-label="Time interval zoom">
              {ZOOM_LEVELS.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  className={`seg-btn tnum ${zoomMinutes === lvl ? 'active' : ''}`}
                  style={{ padding: '3px 8px', fontSize: 11.5 }}
                  onClick={() => onChangeZoom(lvl)}
                >
                  {lvl === 60 ? '1h' : `${lvl}m`}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="zoom-step-btn"
              disabled={!canZoomIn}
              onClick={() => canZoomIn && onChangeZoom(ZOOM_LEVELS[zoomIdx + 1])}
              aria-label="Zoom in timeline"
              title="Zoom in (15-min intervals)"
            >
              <ZoomIn size={13} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div ref={gridRef} className="timeline-grid" style={{ height: gridHeight }}>
          {slots.map((slotStart) => {
            const isHourMark = slotStart % 60 === 0;
            const hour = Math.floor(slotStart / 60);
            const label = isHourMark
              ? formatHourShort(hour)
              : formatMinutes(slotStart);

            return (
              <div
                key={slotStart}
                className={`hour-row ${isHourMark ? 'hour-mark' : 'sub-mark'}`}
                style={{ height: slotHeight }}
              >
                <div
                  className="hour-label tnum"
                  style={{
                    fontWeight: isHourMark ? 600 : 400,
                    opacity: isHourMark ? 1 : 0.72,
                  }}
                >
                  {label}
                </div>
                <div
                  className="hour-slot"
                  onClick={() => onCreateAtSlot(slotStart)}
                  title={`Add block at ${formatMinutes(slotStart)}`}
                >
                  {zoomMinutes === 60 && <div className="half-hour-line" />}
                </div>
              </div>
            );
          })}

          {showNowLine && (
            <div className="now-line" style={{ top: nowTop }}>
              <div className="now-dot" />
            </div>
          )}

          <div className="blocks-layer">
            {inboxDrag && inboxDrag.hoverStartMinutes !== null && (
              <div
                className="drop-preview-ghost tnum"
                style={{
                  top:
                    ((inboxDrag.hoverStartMinutes - minStartMinutes) / 60) * pixelsPerHour,
                  height: Math.max(
                    26,
                    (inboxDrag.task.durationMinutes / 60) * pixelsPerHour
                  ),
                }}
              >
                {formatMinutes(inboxDrag.hoverStartMinutes)} · {inboxDrag.task.title}
              </div>
            )}

            {positionedBlocks.map((block) => {
              const { entry } = block;
              const isDragging =
                dragState?.id === entry.id && dragState?.kind === entry.kind;
              const activeStart = isDragging
                ? dragState.previewStartMinutes
                : block.startMinutes;
              const activeDuration = isDragging
                ? dragState.previewDurationMinutes
                : entry.durationMinutes;

              const topPx = ((activeStart - minStartMinutes) / 60) * pixelsPerHour;
              const heightPx = Math.max(
                28,
                (activeDuration / 60) * pixelsPerHour - 2
              );
              const widthPct = 100 / block.columnCount;
              const leftPct = block.columnIndex * widthPct;
              const cat = CATEGORY_META[entry.category];
              const compact = heightPx < 48;

              return (
                <div
                  key={`${entry.kind}-${entry.id}`}
                  data-testid={`time-block-${entry.kind}-${entry.id}`}
                  className={`time-block ${isDragging ? 'dragging' : ''} ${
                    entry.completed ? 'completed' : ''
                  }`}
                  style={{
                    top: topPx,
                    height: heightPx,
                    left: `calc(${leftPct}% + 2px)`,
                    width: `calc(${widthPct}% - 4px)`,
                    backgroundColor: cat.tintLight,
                  }}
                >
                  <div
                    className="time-block-bar"
                    style={{ backgroundColor: cat.color }}
                  />

                  {isDragging && (
                    <div className="drag-floating-time tnum">
                      {formatTimeRange(activeStart, activeDuration)} (
                      {formatDuration(activeDuration)})
                    </div>
                  )}

                  <div className="time-block-top">
                    <div className="time-block-left">
                      <button
                        type="button"
                        className={`check-ring ${entry.completed ? 'checked' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (entry.kind === 'task') {
                            onToggleTask(entry.id);
                          } else {
                            onToggleHabitOnDate(entry.id, selectedDateKey);
                          }
                        }}
                        aria-label={`Toggle ${entry.title}`}
                        style={{
                          marginTop: 1,
                          borderColor: cat.color,
                          backgroundColor: entry.completed ? cat.color : 'transparent',
                        }}
                      >
                        {entry.completed && <Check size={12} strokeWidth={2.25} />}
                      </button>

                      <div
                        onClick={() => {
                          if (entry.kind === 'task' && entry.task) {
                            onEditTask(entry.task);
                          } else if (entry.kind === 'habit' && entry.habit) {
                            onEditHabit(entry.habit);
                          }
                        }}
                        style={{ minWidth: 0, flex: 1, cursor: 'pointer' }}
                      >
                        <div className={`time-block-title ${compact ? 'compact' : ''}`}>
                          {entry.kind === 'habit' && (
                            <span className="habit-inline-tag" style={{ flexShrink: 0, marginRight: 0 }}>
                              <Flame size={10} strokeWidth={1.75} />
                              Habit
                            </span>
                          )}
                          <span className="time-block-title-text">{entry.title}</span>
                          {compact && (
                            <span
                              className="tnum"
                              style={{
                                flexShrink: 0,
                                fontSize: 11,
                                fontWeight: 500,
                                color: 'var(--ink-secondary)',
                              }}
                            >
                              {formatTimeRange(activeStart, activeDuration)}
                            </span>
                          )}
                        </div>
                        {!compact && (
                          <div className="time-block-meta tnum">
                            <span>{formatTimeRange(activeStart, activeDuration)}</span>
                            {entry.kind === 'habit' &&
                              entry.streakDays !== undefined && (
                                <span style={{ color: 'var(--sky-deep)', fontWeight: 600 }}>
                                  {entry.streakDays}d streak
                                </span>
                              )}
                            {entry.reminderLabel && !entry.completed && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 3,
                                }}
                              >
                                <Bell size={11} strokeWidth={1.75} />
                                {entry.reminderLabel}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="block-actions">
                      {entry.kind === 'task' &&
                        entry.task &&
                        !entry.completed &&
                        !compact && (
                          <button
                            type="button"
                            className="block-icon-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              onStartFocus(entry.task!);
                            }}
                            title="Start focus timer"
                            aria-label={`Focus on ${entry.title}`}
                          >
                            <Play size={13} strokeWidth={1.75} />
                          </button>
                        )}
                      <span
                        className="drag-grip"
                        role="button"
                        aria-label={`Drag ${entry.title} to another time`}
                        title="Drag to shift time"
                        onPointerDown={(e) => startBlockDrag(e, entry, 'move')}
                        onPointerMove={handleBlockPointerMove}
                        onPointerUp={handleBlockPointerEnd}
                        onPointerCancel={() => setDragState(null)}
                      >
                        <GripVertical size={15} strokeWidth={1.75} />
                      </span>
                    </div>
                  </div>

                  <div
                    className="resize-handle"
                    title="Drag to adjust duration"
                    onPointerDown={(e) => startBlockDrag(e, entry, 'resize')}
                    onPointerMove={handleBlockPointerMove}
                    onPointerUp={handleBlockPointerEnd}
                    onPointerCancel={() => setDragState(null)}
                  >
                    <div className="resize-pill" />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {timelineEntries.length === 0 && (
        <div className="empty-state">
          <CalendarPlus size={20} strokeWidth={1.75} style={{ color: 'var(--ink-muted)' }} />
          <span>Your timeline is open for this day.</span>
          <button
            type="button"
            className="subtle-pill-btn"
            onClick={() => onCreateAtSlot(9 * 60)}
          >
            Add morning block
          </button>
        </div>
      )}

      {inboxDrag && (
        <div
          style={{
            position: 'fixed',
            left: inboxDrag.clientX + 12,
            top: inboxDrag.clientY - 22,
            padding: '6px 12px',
            borderRadius: 9999,
            background: 'var(--ink-primary)',
            color: '#ffffff',
            fontSize: 12,
            fontWeight: 600,
            pointerEvents: 'none',
            zIndex: 90,
            boxShadow: 'var(--shadow-nav-pill)',
          }}
        >
          {inboxDrag.hoverStartMinutes !== null
            ? `Drop at ${formatMinutes(inboxDrag.hoverStartMinutes)}`
            : `Drag over timeline: ${inboxDrag.task.title}`}
        </div>
      )}
    </div>
  );
}
