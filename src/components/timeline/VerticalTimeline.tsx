import {
  Bell,
  Calendar,
  CalendarPlus,
  Check,
  GripVertical,
  Play,
  Plus,
  Repeat2,
  RotateCcw,
  Smartphone,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  capGapDefaultDuration,
  computeActiveBlockProgress,
  computeItemEnergyDelta,
  findFreeGaps,
  formatClock24FromInstant,
  formatDurationEditorial,
  formatTimeRange24,
  getDayBoundsUtc,
  getIconComponent,
  layoutOverlappingBlocks,
  mergeLayoutWithSlots,
  minutesFromDayStart,
  minutesToHHMM,
  minutesToPx,
  PIXELS_PER_MINUTE,
  pxToMinutes,
  resolveColorTokenStyle,
  snapMinutes,
  type ExpandedOccurrence,
} from '../../lib/schedule';
import type { CreateRequestPayload, Task } from '../../types';
import { formatDuration } from '../../utils/date';

interface VerticalTimelineProps {
  selectedDateKey: string;
  todayKey: string;
  timezone: string;
  dayStartHour: number;
  dayEndHour: number;
  occurrences: ExpandedOccurrence[];
  unscheduledTasks: Task[];
  overdueCount: number;
  onToggleComplete: (occ: ExpandedOccurrence) => void;
  onOpenOccurrence: (occ: ExpandedOccurrence) => void;
  onMoveOccurrence: (occ: ExpandedOccurrence, newStartMinutes: number) => void;
  onResizeOccurrence: (occ: ExpandedOccurrence, newDurationMinutes: number) => void;
  onEditUnscheduledTask: (task: Task) => void;
  onAutoScheduleTask: (taskId: string) => void;
  onOpenReplan: () => void;
  onRequestCreate: (payload: CreateRequestPayload) => void;
  onStartFocus?: (occ: ExpandedOccurrence) => void;
}

interface DragInteraction {
  mode: 'move' | 'resize';
  occ: ExpandedOccurrence;
  pointerId: number;
  pointerType: string;
  startClientX: number;
  startClientY: number;
  initialStartMin: number;
  initialDurationMin: number;
  previewStartMin: number;
  previewDurationMin: number;
  active: boolean;
}

const LONG_PRESS_MS = 250;
const TOUCH_CANCEL_DIST_PX = 8;
const MOUSE_DRAG_THRESHOLD_PX = 4;
const PX_PER_HOUR = PIXELS_PER_MINUTE * 60; // 90px/hr

export function VerticalTimeline({
  selectedDateKey,
  todayKey,
  timezone,
  dayStartHour,
  dayEndHour,
  occurrences,
  unscheduledTasks,
  overdueCount,
  onToggleComplete,
  onOpenOccurrence,
  onMoveOccurrence,
  onResizeOccurrence,
  onEditUnscheduledTask,
  onAutoScheduleTask,
  onOpenReplan,
  onRequestCreate,
  onStartFocus,
}: VerticalTimelineProps) {
  const isToday = selectedDateKey === todayKey;
  const gridRef = useRef<HTMLDivElement | null>(null);
  const nowLineRef = useRef<HTMLDivElement | null>(null);
  const hasAutoScrolledRef = useRef(false);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);

  // Hydration-safe live "now" clock initialized on client mount
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragInteraction | null>(null);

  useEffect(() => {
    let intervalId: number | null = null;
    const initTimerId = window.setTimeout(() => {
      setNowMs(Date.now());
    }, 0);
    const msUntilNextMin = 60000 - (Date.now() % 60000) + 50;
    const timeoutId = window.setTimeout(() => {
      setNowMs(Date.now());
      intervalId = window.setInterval(() => {
        setNowMs(Date.now());
      }, 60000);
    }, msUntilNextMin);

    return () => {
      window.clearTimeout(initTimerId);
      window.clearTimeout(timeoutId);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, []);

  const dayBounds = useMemo(
    () => getDayBoundsUtc(selectedDateKey, timezone),
    [selectedDateKey, timezone]
  );

  const timedOccurrences = useMemo(
    () => occurrences.filter((o) => !o.isAllDay),
    [occurrences]
  );

  const hasOvernightItems = useMemo(() => {
    return timedOccurrences.some(
      (occ) => minutesFromDayStart(occ.startAt, dayBounds.startAt) < 330
    );
  }, [timedOccurrences, dayBounds.startAt]);

  const positioned = useMemo(() => {
    return layoutOverlappingBlocks(
      timedOccurrences.map((occ) => ({
        id: occ.instanceId,
        startAt: occ.startAt,
        endAt: occ.endAt,
      }))
    );
  }, [timedOccurrences]);

  const visualSlots = useMemo(
    () => mergeLayoutWithSlots(timedOccurrences, positioned, dayBounds.startMs),
    [timedOccurrences, positioned, dayBounds.startMs]
  );

  const activeWindowBounds = useMemo(() => {
    const startMin = Math.min(
      dayStartHour * 60,
      ...timedOccurrences.map((o) =>
        Math.max(0, Math.floor(minutesFromDayStart(o.startAt, dayBounds.startAt)))
      )
    );
    const endMin = Math.max(
      dayEndHour * 60,
      ...timedOccurrences.map((o) =>
        Math.min(
          dayBounds.durationMinutes,
          Math.ceil(minutesFromDayStart(o.endAt, dayBounds.startAt))
        )
      )
    );
    return {
      startAt: new Date(dayBounds.startMs + startMin * 60000).toISOString(),
      endAt: new Date(dayBounds.startMs + endMin * 60000).toISOString(),
    };
  }, [dayStartHour, dayEndHour, timedOccurrences, dayBounds]);

  const freeGaps = useMemo(() => {
    return findFreeGaps(
      timedOccurrences.map((o) => ({
        id: o.instanceId,
        startAt: o.startAt,
        endAt: o.endAt,
      })),
      activeWindowBounds.startAt,
      activeWindowBounds.endAt,
      15
    );
  }, [timedOccurrences, activeWindowBounds]);

  const totalDayMinutes = dayBounds.durationMinutes;
  const gridHeight = minutesToPx(totalDayMinutes, PX_PER_HOUR);

  const nowMinutes = useMemo(() => {
    if (!isToday || nowMs === null) return null;
    const min = (nowMs - dayBounds.startMs) / 60000;
    if (min < 0 || min > totalDayMinutes) return null;
    return min;
  }, [isToday, nowMs, dayBounds.startMs, totalDayMinutes]);

  // Smooth scroll once on Today mount so "now" sits ~30% down the viewport
  useEffect(() => {
    if (!isToday || nowMinutes === null || hasAutoScrolledRef.current) return;
    hasAutoScrolledRef.current = true;
    const raf = window.requestAnimationFrame(() => {
      const gridEl = gridRef.current;
      if (!gridEl || typeof window.scrollTo !== 'function') return;
      const rect = gridEl.getBoundingClientRect();
      const targetDocY =
        window.scrollY +
        rect.top +
        minutesToPx(nowMinutes, PX_PER_HOUR) -
        window.innerHeight * 0.32;
      try {
        window.scrollTo({ top: Math.max(0, targetDocY), behavior: 'smooth' });
      } catch {
        // Ignore in headless/jsdom environments
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isToday, nowMinutes]);

  // Clear pending long-press timer on unmount
  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const maybeAutoScroll = (clientY: number) => {
    if (typeof window.scrollBy !== 'function') return;
    if (clientY < 96) {
      window.scrollBy({ top: -18 });
    } else if (clientY > window.innerHeight - 96) {
      window.scrollBy({ top: 18 });
    }
  };

  const beginDragInteraction = (
    e: React.PointerEvent,
    occ: ExpandedOccurrence,
    mode: 'move' | 'resize',
    immediate: boolean
  ) => {
    const startMin = snapMinutes(
      Math.max(0, Math.round(minutesFromDayStart(occ.startAt, dayBounds.startAt))),
      15
    );
    const durMin = Math.max(15, snapMinutes(occ.durationMinutes, 15));

    const nextDrag: DragInteraction = {
      mode,
      occ,
      pointerId: e.pointerId,
      pointerType: e.pointerType || 'mouse',
      startClientX: e.clientX,
      startClientY: e.clientY,
      initialStartMin: startMin,
      initialDurationMin: durMin,
      previewStartMin: startMin,
      previewDurationMin: durMin,
      active: immediate,
    };

    if (immediate) {
      e.stopPropagation();
      e.preventDefault();
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        // Ignore in jsdom
      }
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(10);
        } catch {
          // Ignore unsupported vibrate
        }
      }
      setDrag(nextDrag);
      return;
    }

    if (nextDrag.pointerType !== 'mouse') {
      // Touch: require 250ms hold before activating drag so native scroll stays smooth
      clearLongPress();
      const targetEl = e.currentTarget as HTMLElement;
      const pid = e.pointerId;
      longPressTimerRef.current = window.setTimeout(() => {
        try {
          targetEl.setPointerCapture(pid);
        } catch {
          // Ignore
        }
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(10);
          } catch {
            // Ignore
          }
        }
        suppressClickRef.current = true;
        setDrag((prev) => (prev && prev.pointerId === pid ? { ...prev, active: true } : prev));
      }, LONG_PRESS_MS);
    }

    setDrag(nextDrag);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;

    if (!drag.active) {
      const dist = Math.hypot(dx, dy);
      if (drag.pointerType !== 'mouse') {
        if (dist > TOUCH_CANCEL_DIST_PX) {
          clearLongPress();
          setDrag(null);
        }
        return;
      }
      if (Math.abs(dy) < MOUSE_DRAG_THRESHOLD_PX) return;
      suppressClickRef.current = true;
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      setDrag((prev) => (prev ? { ...prev, active: true } : null));
      return;
    }

    e.preventDefault();
    maybeAutoScroll(e.clientY);

    const deltaMin = pxToMinutes(dy, PX_PER_HOUR);

    if (drag.mode === 'move') {
      const maxStart = Math.max(0, totalDayMinutes - drag.initialDurationMin);
      const nextStart = Math.min(
        maxStart,
        Math.max(0, snapMinutes(drag.initialStartMin + deltaMin, 15))
      );
      if (nextStart !== drag.previewStartMin) {
        setDrag((prev) => (prev ? { ...prev, previewStartMin: nextStart } : null));
      }
    } else {
      const maxDur = Math.max(15, totalDayMinutes - drag.initialStartMin);
      const nextDur = Math.min(
        maxDur,
        Math.max(15, snapMinutes(drag.initialDurationMin + deltaMin, 15))
      );
      if (nextDur !== drag.previewDurationMin) {
        setDrag((prev) => (prev ? { ...prev, previewDurationMin: nextDur } : null));
      }
    }
  };

  const handlePointerEnd = (e: React.PointerEvent) => {
    clearLongPress();
    if (!drag || e.pointerId !== drag.pointerId) return;

    if (drag.active) {
      if (
        drag.mode === 'move' &&
        drag.previewStartMin !== drag.initialStartMin
      ) {
        onMoveOccurrence(drag.occ, drag.previewStartMin);
      } else if (
        drag.mode === 'resize' &&
        drag.previewDurationMin !== drag.initialDurationMin
      ) {
        onResizeOccurrence(drag.occ, drag.previewDurationMin);
      }
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);
    }
    setDrag(null);
  };

  const hours = useMemo(() => {
    const count = Math.ceil(totalDayMinutes / 60);
    return Array.from({ length: count }, (_, i) => i);
  }, [totalDayMinutes]);

  return (
    <div className={`view-body ${drag?.active ? 'timeline-dragging-active' : ''}`}>
      {isToday && overdueCount > 0 && (
        <button
          type="button"
          className="replan-pill-row"
          onClick={onOpenReplan}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <span className="replan-dot" aria-hidden="true" />
            <span>
              <strong className="tnum">{overdueCount}</strong> unfinished from earlier
            </span>
          </span>
          <span className="replan-cta">
            <RotateCcw size={12} strokeWidth={1.75} />
            <span>Replan</span>
          </span>
        </button>
      )}

      {unscheduledTasks.length > 0 && (
        <section aria-label="Unscheduled To-Dos" className="mobile-only-inbox-tray">
          <div className="section-heading">
            <span>Inbox Queue</span>
            <span className="tnum">{unscheduledTasks.length}</span>
          </div>
          <div className="inbox-tray">
            {unscheduledTasks.map((task) => {
              const style = resolveColorTokenStyle(task.colorToken, task.category);
              return (
                <div key={task.id} className="inbox-chip">
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: style.solid,
                      flexShrink: 0,
                    }}
                  />
                  <span
                    className="inbox-chip-title"
                    onClick={() => onEditUnscheduledTask(task)}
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
              );
            })}
          </div>
        </section>
      )}

      <section aria-label="Vertical Schedule Timeline" className="vtl-surface">
        <div
          ref={gridRef}
          className="vtl-grid"
          style={{ height: gridHeight }}
          onClick={() => setSelectedInstanceId(null)}
        >
          {/* Continuous Vertical Hairline Spine */}
          <div className="vtl-spine-line" aria-hidden="true" />

          {/* Hourly Ticks (00:00-24:00, soft dimmed overnight if empty) */}
          {hours.map((hour) => {
            const topPx = minutesToPx(hour * 60, PX_PER_HOUR);
            const isOvernight = hour < 6 && !hasOvernightItems;
            const hourLabel = `${String(hour).padStart(2, '0')}:00`;
            const hasBlockAtHour = timedOccurrences.some((occ) => {
              const slot = visualSlots.get(occ.instanceId);
              if ((slot?.columnCount ?? 1) > 1) return false;
              const startMin = minutesFromDayStart(occ.startAt, dayBounds.startAt);
              return Math.abs(startMin - hour * 60) <= 20;
            });
            return (
              <div
                key={hour}
                className={`vtl-hour-tick ${isOvernight ? 'overnight' : ''}`}
                style={{ top: topPx, height: PX_PER_HOUR }}
                onClick={(e) => {
                  e.stopPropagation();
                  onRequestCreate({
                    date: selectedDateKey,
                    startTime: hour * 60,
                    durationMinutes: 60,
                  });
                }}
              >
                <span
                  className="vtl-hour-label tnum"
                  style={{ opacity: hasBlockAtHour ? 0 : undefined }}
                >
                  {hourLabel}
                </span>
                <div className="vtl-hour-line" />
              </div>
            );
          })}

          {/* Tappable Free-Time Gap Rails (>= 15m) */}
          {freeGaps.map((gap) => {
            const startMin = minutesFromDayStart(gap.startAt, dayBounds.startAt);
            let topPx = minutesToPx(startMin, PX_PER_HOUR);
            const endPx = minutesToPx(
              minutesFromDayStart(gap.endAt, dayBounds.startAt),
              PX_PER_HOUR
            );
            // Push gap row below any expanded minimum-height block ending right before this gap
            for (const occ of timedOccurrences) {
              if (Math.abs(occ.endMs - gap.startMs) <= 60000) {
                const s = visualSlots.get(occ.instanceId);
                if (s) {
                  topPx = Math.max(topPx, s.visualTop + s.visualHeight + 2);
                }
              }
            }
            const heightPx = endPx - topPx;
            if (heightPx < 24) return null;

            const suggestedDur = capGapDefaultDuration(gap.durationMinutes, 60);

            return (
              <div
                key={`gap-${gap.startMs}`}
                className="vtl-gap-row"
                style={{ top: topPx, height: heightPx }}
              >
                <div className="vtl-gap-spine-dash" aria-hidden="true" />
                <button
                  type="button"
                  className="vtl-gap-btn tnum"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRequestCreate({
                      date: selectedDateKey,
                      startTime: snapMinutes(startMin, 15),
                      durationMinutes: suggestedDur,
                    });
                  }}
                >
                  <Plus size={12} strokeWidth={1.75} />
                  <span>{formatDurationEditorial(gap.durationMinutes)} free</span>
                </button>
              </div>
            );
          })}

          {/* Drag Landing Guide */}
          {drag?.active && (
            <div
              className="vtl-landing-guide"
              style={{
                top: minutesToPx(drag.previewStartMin, PX_PER_HOUR),
                height: Math.max(44, minutesToPx(drag.previewDurationMin, PX_PER_HOUR)),
              }}
            />
          )}

          {/* Scheduled & Recurring Timeline Rows */}
          {timedOccurrences.map((occ) => {
            const slot = visualSlots.get(occ.instanceId);
            const isDraggingThis =
              drag?.active && drag.occ.instanceId === occ.instanceId;

            const activeStartMin = isDraggingThis
              ? drag.previewStartMin
              : Math.round(minutesFromDayStart(occ.startAt, dayBounds.startAt));
            const activeDurMin = isDraggingThis
              ? drag.previewDurationMin
              : occ.durationMinutes;

            const topPx = isDraggingThis
              ? minutesToPx(drag.previewStartMin, PX_PER_HOUR)
              : (slot?.visualTop ?? minutesToPx(activeStartMin, PX_PER_HOUR));
            const heightPx = isDraggingThis
              ? Math.max(52, minutesToPx(drag.previewDurationMin, PX_PER_HOUR) - 2)
              : (slot?.visualHeight ?? 52);
            const capsuleHeight = isDraggingThis
              ? Math.max(38, heightPx)
              : (slot?.capsuleHeight ?? 40);

            const colIdx = slot?.columnIndex ?? 0;
            const colCount = slot?.columnCount ?? 1;
            const isMultiCol = colCount > 1;
            const style = resolveColorTokenStyle(occ.colorToken);
            const Icon = getIconComponent(occ.iconKey);

            const progress =
              isToday && nowMs !== null && !occ.completed
                ? computeActiveBlockProgress(occ.startMs, occ.endMs, nowMs)
                : { isActive: false, elapsedRatio: 0, remainingMinutes: 0 };

            const deltaPts = computeItemEnergyDelta({
              id: occ.instanceId,
              startAt: occ.startAt,
              endAt: occ.endAt,
              durationMinutes: occ.durationMinutes,
              energyLevel: occ.energyLevel,
              energyPointsOverride: occ.energyPointsOverride,
            });
            const completedSubtasks = occ.subtasks.filter((s) => s.completed).length;
            const isSelected = selectedInstanceId === occ.instanceId;
            const isSmallCapsule = activeDurMin <= 20;

            const timeRangeLabel = isDraggingThis
              ? `${minutesToHHMM(activeStartMin)}–${minutesToHHMM(activeStartMin + activeDurMin)}`
              : formatTimeRange24(occ.startAt, occ.endAt, timezone);
            const startClockLabel = isDraggingThis
              ? minutesToHHMM(activeStartMin)
              : formatClock24FromInstant(occ.startAt, timezone);

            return (
              <div
                key={occ.instanceId}
                data-testid={`timeline-row-${occ.instanceId}`}
                className={`vtl-row ${isDraggingThis ? 'dragging' : ''} ${
                  occ.completed ? 'completed' : ''
                } ${isSelected ? 'selected' : ''} ${isMultiCol ? 'multi-col' : ''}`}
                style={{
                  top: topPx,
                  height: heightPx,
                  ...(isMultiCol
                    ? {
                        left: `calc(52px + (100% - 52px) * ${colIdx / colCount})`,
                        width: `calc((100% - 52px) / ${colCount} - 3px)`,
                      }
                    : { left: 0, right: 0 }),
                }}
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).closest('button')) return;
                  beginDragInteraction(e, occ, 'move', false);
                }}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressClickRef.current) return;
                  setSelectedInstanceId(occ.instanceId);
                  onOpenOccurrence(occ);
                }}
              >
                {isDraggingThis && (
                  <div className="vtl-drag-tooltip tnum">
                    {drag.mode === 'move'
                      ? timeRangeLabel
                      : `${formatDurationEditorial(activeDurMin)} · ends ${minutesToHHMM(activeStartMin + activeDurMin)}`}
                  </div>
                )}

                {/* Col 1: Left Time Rail (hidden in multi-col slices 1..n) */}
                {!isMultiCol && (
                  <div className="vtl-time-rail tnum">{startClockLabel}</div>
                )}

                {/* Col 2: Vertical Capsule Spine */}
                <div className="vtl-capsule-col">
                  <div
                    className={`vtl-capsule ${isSmallCapsule ? 'circle' : ''}`}
                    style={{
                      height: isSmallCapsule ? (isMultiCol ? 30 : 40) : capsuleHeight,
                      width: isSmallCapsule ? (isMultiCol ? 30 : 40) : isMultiCol ? 28 : 44,
                      backgroundColor: style.wash,
                      color: style.deep,
                    }}
                  >
                    {progress.isActive && (
                      <div
                        className="vtl-capsule-progress"
                        style={{
                          height: `${progress.elapsedRatio * 100}%`,
                          backgroundColor: style.progressFill,
                        }}
                      />
                    )}
                    <Icon
                      size={isMultiCol ? 14 : 18}
                      strokeWidth={1.75}
                      style={{ position: 'relative', zIndex: 1 }}
                    />
                  </div>
                </div>

                {/* Col 3: Content Column + Right Check Ring */}
                <div className="vtl-content-col">
                  <div className="vtl-meta-line tnum">
                    <span>{isMultiCol ? startClockLabel : timeRangeLabel}</span>
                    {!isMultiCol && !progress.isActive && (
                      <span>· {formatDurationEditorial(activeDurMin)}</span>
                    )}
                    {progress.isActive && (
                      <span style={{ color: style.deep, fontWeight: 600 }}>
                        · {progress.remainingMinutes}m left
                      </span>
                    )}
                  </div>

                  <div className="vtl-title-row">
                    <span className="vtl-title">{occ.title}</span>
                  </div>

                  {!isMultiCol &&
                    (occ.isRecurring ||
                      occ.subtasks.length > 0 ||
                      deltaPts !== 0 ||
                      occ.notificationOffsets.length > 0 ||
                      occ.externalProvider === 'google' ||
                      occ.externalProvider === 'shortcut') && (
                      <div className="vtl-micro-meta tnum">
                        {occ.isRecurring && (
                          <span className="vtl-micro-item" title="Recurring">
                            <Repeat2 size={12} strokeWidth={1.75} />
                          </span>
                        )}
                        {occ.subtasks.length > 0 && (
                          <span className="vtl-micro-item">
                            {completedSubtasks}/{occ.subtasks.length}
                          </span>
                        )}
                        {deltaPts !== 0 && (
                          <span
                            className="vtl-micro-item"
                            style={{
                              color: deltaPts > 0 ? '#2FA58E' : 'var(--ink-secondary)',
                            }}
                          >
                            <Zap size={11} strokeWidth={1.75} />
                            {deltaPts > 0 ? `+${deltaPts}` : Math.abs(deltaPts)}
                          </span>
                        )}
                        {occ.notificationOffsets.length > 0 && !occ.completed && (
                          <span className="vtl-micro-item">
                            <Bell size={11} strokeWidth={1.75} />
                          </span>
                        )}
                        {occ.externalProvider === 'google' && (
                          <span
                            className="vtl-micro-item"
                            title="Synced from Google Calendar"
                            style={{ color: 'var(--ink-muted)' }}
                          >
                            <Calendar size={12} strokeWidth={1.75} />
                          </span>
                        )}
                        {occ.externalProvider === 'shortcut' && (
                          <span
                            className="vtl-micro-item"
                            title="Imported via iOS Shortcuts"
                            style={{ color: 'var(--ink-muted)' }}
                          >
                            <Smartphone size={12} strokeWidth={1.75} />
                          </span>
                        )}
                      </div>
                    )}
                </div>

                {/* Dedicated Drag Grip + Focus Trigger + 44x44 Check Ring */}
                <div className="vtl-right-actions">
                  {progress.isActive && !occ.completed && !isMultiCol && onStartFocus && (
                    <button
                      type="button"
                      className="vtl-focus-btn"
                      aria-label={`Focus on ${occ.title}`}
                      title="Focus"
                      onClick={(e) => {
                        e.stopPropagation();
                        onStartFocus(occ);
                      }}
                    >
                      <Play size={12} strokeWidth={2} />
                    </button>
                  )}

                  {!isMultiCol && (
                    <span
                      className="vtl-drag-grip"
                      role="button"
                      aria-label={`Drag ${occ.title} to another time`}
                      title="Drag to reschedule"
                      onPointerDown={(e) => beginDragInteraction(e, occ, 'move', true)}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerEnd}
                      onPointerCancel={handlePointerEnd}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <GripVertical size={15} strokeWidth={1.75} />
                    </span>
                  )}

                  <button
                    type="button"
                    className="vtl-check-hitbox"
                    aria-label={`Toggle ${occ.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleComplete(occ);
                    }}
                  >
                    <span
                      className={`check-ring ${occ.completed ? 'checked' : ''}`}
                      style={{
                        borderColor: style.solid,
                        backgroundColor: occ.completed ? style.solid : 'transparent',
                      }}
                    >
                      {occ.completed && <Check size={12} strokeWidth={2.25} />}
                    </span>
                  </button>
                </div>

                {/* Bottom Resize Handle (15m snap) */}
                <div
                  className="vtl-resize-handle"
                  role="button"
                  aria-label={`Resize ${occ.title}`}
                  title="Drag to adjust duration"
                  onPointerDown={(e) => beginDragInteraction(e, occ, 'resize', true)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerEnd}
                  onPointerCancel={handlePointerEnd}
                  onClick={(e) => e.stopPropagation()}
                >
                  <span
                    className="vtl-resize-pill"
                    style={{ backgroundColor: style.ring }}
                  />
                </div>
              </div>
            );
          })}

          {/* Live Sky-Blue "Now" Line (Today only, hydration-safe) */}
          {nowMinutes !== null && (
            <div
              ref={nowLineRef}
              className="vtl-now-line"
              style={{ top: minutesToPx(nowMinutes, PX_PER_HOUR) }}
              aria-label={`Current time ${minutesToHHMM(nowMinutes)}`}
            >
              <span className="vtl-now-pill tnum">
                {minutesToHHMM(nowMinutes)}
              </span>
              <span className="vtl-now-dot" />
              <div className="vtl-now-rule" />
            </div>
          )}
        </div>
      </section>

      {timedOccurrences.length === 0 && (
        <div className="empty-state">
          <CalendarPlus size={20} strokeWidth={1.75} style={{ color: 'var(--ink-muted)' }} />
          <span>Your timeline is open for this day.</span>
          <button
            type="button"
            className="subtle-pill-btn"
            onClick={() =>
              onRequestCreate({
                date: selectedDateKey,
                startTime: 9 * 60,
                durationMinutes: 60,
              })
            }
          >
            Add morning block
          </button>
        </div>
      )}
    </div>
  );
}
