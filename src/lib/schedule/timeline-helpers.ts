import { Temporal } from 'temporal-polyfill';
import type { Habit, Task } from '../../types.js';
import { expandOccurrences } from './recurrence.js';
import { findFreeGaps, getDayBoundsUtc, minutesFromDayStart, minutesToPx } from './timeline-math.js';
import type {
  CategoryColorToken,
  EnergyLevel,
  ExpandedOccurrence,
  PositionedBlock,
  ScheduledItem,
  TimeBlockInput,
} from './types.js';
import { categoryToColorToken } from './visuals.js';

export const PIXELS_PER_MINUTE = 1.5; // 90px/hr
export const MIN_VISUAL_SLOT_HEIGHT = 52; // >= 44px touch ergonomics for short items

export interface ActiveBlockProgress {
  isActive: boolean;
  elapsedRatio: number;
  remainingMinutes: number;
}

/**
 * Computes elapsed ratio (0..1) and remaining minutes for a block at `nowMs`.
 */
export function computeActiveBlockProgress(
  startMs: number,
  endMs: number,
  nowMs: number
): ActiveBlockProgress {
  if (endMs <= startMs || nowMs < startMs || nowMs >= endMs) {
    return {
      isActive: false,
      elapsedRatio: nowMs >= endMs ? 1 : 0,
      remainingMinutes: 0,
    };
  }
  const total = endMs - startMs;
  const elapsed = nowMs - startMs;
  return {
    isActive: true,
    elapsedRatio: Math.min(1, Math.max(0, elapsed / total)),
    remainingMinutes: Math.max(1, Math.ceil((endMs - nowMs) / 60000)),
  };
}

export interface VisualSlotInput {
  id: string;
  startMs: number;
  endMs: number;
  columnIndex: number;
  columnCount: number;
}

export interface VisualSlotLayout {
  id: string;
  proportionalTop: number;
  visualTop: number;
  visualHeight: number;
  capsuleHeight: number;
  columnIndex: number;
  columnCount: number;
}

/**
 * Computes proportional vertical slots while honoring a minimum visual row height
 * and applying a micro-stack nudge if two consecutive blocks in the same column
 * would visually collide because of the minimum height.
 */
export function computeVisualBlockSlots(
  blocks: VisualSlotInput[],
  dayStartMs: number,
  pxPerMinute = PIXELS_PER_MINUTE,
  minVisualHeight = MIN_VISUAL_SLOT_HEIGHT
): VisualSlotLayout[] {
  const pxPerHour = pxPerMinute * 60;
  const sorted = blocks
    .slice()
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  const lastBottomByCol = new Map<number, number>();

  return sorted.map((block) => {
    const startMin = Math.max(0, (block.startMs - dayStartMs) / 60000);
    const durationMin = Math.max(1, (block.endMs - block.startMs) / 60000);
    const proportionalTop = minutesToPx(startMin, pxPerHour);
    const proportionalHeight = Math.max(24, minutesToPx(durationMin, pxPerHour) - 2);
    const visualHeight = Math.max(minVisualHeight, proportionalHeight);

    const prevBottom = lastBottomByCol.get(block.columnIndex) ?? -Infinity;
    const visualTop = Math.max(proportionalTop, prevBottom + 3);
    lastBottomByCol.set(block.columnIndex, visualTop + visualHeight);

    // Clear column tracker when blocks split back to single column
    if (block.columnCount === 1) {
      for (const key of lastBottomByCol.keys()) {
        if (key !== block.columnIndex) {
          lastBottomByCol.set(key, visualTop + visualHeight);
        }
      }
    }

    return {
      id: block.id,
      proportionalTop,
      visualTop,
      visualHeight,
      capsuleHeight: Math.max(36, Math.min(visualHeight, proportionalHeight < 36 ? 40 : visualHeight)),
      columnIndex: block.columnIndex,
      columnCount: block.columnCount,
    };
  });
}

/**
 * Caps a free-time gap's default suggested duration cleanly (15m..maxDefault).
 */
export function capGapDefaultDuration(
  gapDurationMinutes: number,
  maxDefault = 60
): number {
  const capped = Math.min(gapDurationMinutes, maxDefault);
  const snapped = Math.floor(capped / 15) * 15;
  return Math.max(15, snapped);
}

/**
 * Formats a concise editorial duration label ("1 hr", "45m", "1 hr 30m").
 */
export function formatDurationEditorial(minutes: number): string {
  const safe = Math.max(1, Math.round(minutes));
  if (safe < 60) return `${safe}m`;
  const hrs = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem === 0 ? `${hrs} hr` : `${hrs} hr ${rem}m`;
}

/**
 * Formats 24h HH:mm in the given IANA timezone.
 */
export function formatClock24FromInstant(
  instantIso: string,
  timezone: string
): string {
  try {
    const zdt = Temporal.Instant.from(instantIso).toZonedDateTimeISO(timezone);
    return `${String(zdt.hour).padStart(2, '0')}:${String(zdt.minute).padStart(2, '0')}`;
  } catch {
    return '00:00';
  }
}

export function formatTimeRange24(
  startAtIso: string,
  endAtIso: string,
  timezone: string
): string {
  return `${formatClock24FromInstant(startAtIso, timezone)}–${formatClock24FromInstant(endAtIso, timezone)}`;
}

export function minutesToHHMM(minutes: number): string {
  const norm = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(norm / 60)).padStart(2, '0');
  const mm = String(norm % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Builds a single-occurrence exception payload when dragging, resizing,
 * completing, or deleting a recurring item.
 */
export function buildRecurringExceptionPayload(params: {
  sourceTask: Task;
  occurrenceKey: string;
  targetDateKey: string;
  patch: Partial<Task>;
}): Omit<Task, 'id'> {
  const { sourceTask, occurrenceKey, targetDateKey, patch } = params;
  const nextStartMinutes =
    patch.startMinutes !== undefined
      ? patch.startMinutes
      : sourceTask.startMinutes;
  const dtstartLocal =
    nextStartMinutes !== null
      ? `${targetDateKey}T${minutesToHHMM(nextStartMinutes)}:00`
      : sourceTask.dtstartLocal ?? null;

  return {
    ...sourceTask,
    ...patch,
    rrule: null,
    seriesId: sourceTask.id,
    occurrenceKey,
    isException: true,
    scheduledDate: targetDateKey,
    dtstartLocal,
  };
}

/**
 * Converts local Task and Habit state into Turn 2 ScheduledItem records
 * ready for `expandOccurrences` and `calculateDailyEnergy`.
 */
export function toScheduledItemsFromState(
  tasks: Task[],
  habits: Habit[],
  fallbackTimezone = 'UTC'
): ScheduledItem[] {
  const items: ScheduledItem[] = [];

  for (const task of tasks) {
    if (task.startMinutes === null && !task.isAllDay && !task.rrule && !task.isException) {
      continue;
    }

    const tz = task.timezone || fallbackTimezone || 'UTC';
    const dtstartLocal =
      task.dtstartLocal ??
      (task.scheduledDate && task.startMinutes !== null
        ? `${task.scheduledDate}T${minutesToHHMM(task.startMinutes)}:00`
        : task.scheduledDate && task.isAllDay
          ? `${task.scheduledDate}T00:00:00`
          : null);

    if (!dtstartLocal && !task.isException) continue;

    const colorToken: CategoryColorToken =
      task.colorToken ?? categoryToColorToken(task.category);
    const energyLevel: EnergyLevel = task.energyLevel ?? 0;

    items.push({
      id: task.id,
      title: task.title,
      notes: task.notes ?? null,
      completed: task.completed,
      completedAt: task.completedAt ?? null,
      dtstartLocal,
      timezone: tz,
      durationMinutes: task.durationMinutes,
      rrule: task.rrule ?? null,
      seriesId: task.seriesId ?? null,
      occurrenceKey: task.occurrenceKey ?? null,
      isException: Boolean(task.isException),
      isCancelled: Boolean(task.isCancelled),
      isAllDay: Boolean(task.isAllDay),
      energyLevel,
      energyPointsOverride: task.energyPointsOverride ?? null,
      iconKey: task.iconKey ?? null,
      colorToken,
      notificationOffsets:
        task.notificationOffsets ??
        (task.reminderMinutesBefore !== null ? [task.reminderMinutesBefore] : []),
      subtasks: task.subtasks ?? [],
      externalProvider: task.externalProvider ?? null,
      externalCalendarId: task.externalCalendarId ?? null,
      externalEventId: task.externalEventId ?? null,
    });
  }

  for (const habit of habits) {
    if (habit.targetTimeMinutes === null) continue;
    const tz = habit.timezone || fallbackTimezone || 'UTC';
    let anchorDate = '2026-01-01';
    try {
      anchorDate = Temporal.Instant.from(habit.createdAt)
        .toZonedDateTimeISO(tz)
        .toPlainDate()
        .subtract({ days: 1 })
        .toString();
    } catch {
      anchorDate = habit.createdAt.slice(0, 10) || '2026-01-01';
    }
    if (habit.completedDates.length > 0) {
      const earliest = habit.completedDates.slice().sort()[0];
      if (earliest && earliest < anchorDate) anchorDate = earliest;
    }
    const dtstartLocal = `${anchorDate}T${minutesToHHMM(habit.targetTimeMinutes)}:00`;
    const colorToken: CategoryColorToken =
      habit.colorToken ?? categoryToColorToken(habit.category);
    const duration = habit.durationMinutes ?? 30;
    const hhmm = minutesToHHMM(habit.targetTimeMinutes);

    const byDayRrule =
      Array.isArray(habit.weekdays) &&
      habit.weekdays.length > 0 &&
      habit.weekdays.length < 7
        ? `FREQ=WEEKLY;BYDAY=${habit.weekdays
            .map((d) => ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][d])
            .filter(Boolean)
            .join(',')}`
        : null;

    // Master recurring habit
    items.push({
      id: `habit:${habit.id}`,
      title: habit.title,
      completed: false,
      dtstartLocal,
      timezone: tz,
      durationMinutes: duration,
      rrule: habit.rrule || byDayRrule || 'FREQ=DAILY',
      energyLevel: habit.energyLevel ?? 1,
      iconKey: habit.iconKey ?? null,
      colorToken,
      notificationOffsets: habit.reminderEnabled ? [0] : [],
      subtasks: [],
    });

    // Completion overrides per completed YYYY-MM-DD date
    for (const dateKey of habit.completedDates) {
      items.push({
        id: `habit:${habit.id}:${dateKey}`,
        seriesId: `habit:${habit.id}`,
        occurrenceKey: `${dateKey}T${hhmm}`,
        isException: true,
        title: habit.title,
        completed: true,
        dtstartLocal: `${dateKey}T${hhmm}:00`,
        timezone: tz,
        durationMinutes: duration,
        energyLevel: habit.energyLevel ?? 1,
        iconKey: habit.iconKey ?? null,
        colorToken,
        notificationOffsets: habit.reminderEnabled ? [0] : [],
        subtasks: [],
      });
    }
  }

  return items;
}

export function extractLocalMinutesFromOccurrence(
  occ: ExpandedOccurrence,
  dayStartUtc: string
): number {
  return Math.round(minutesFromDayStart(occ.startAt, dayStartUtc));
}

export function mergeLayoutWithSlots(
  occurrences: ExpandedOccurrence[],
  positioned: PositionedBlock[],
  dayStartMs: number
): Map<string, VisualSlotLayout> {
  const posMap = new Map(positioned.map((p) => [p.id, p]));
  const inputs: VisualSlotInput[] = occurrences.map((occ) => {
    const pos = posMap.get(occ.instanceId);
    return {
      id: occ.instanceId,
      startMs: occ.startMs,
      endMs: occ.endMs,
      columnIndex: pos?.columnIndex ?? 0,
      columnCount: pos?.columnCount ?? 1,
    };
  });
  const slots = computeVisualBlockSlots(inputs, dayStartMs);
  return new Map(slots.map((s) => [s.id, s]));
}

export interface OverdueOccurrenceItem {
  key: string;
  task: Task;
  occurrence: ExpandedOccurrence | null;
  scheduledDate: string;
  startMinutes: number;
  durationMinutes: number;
}

/**
 * Finds unfinished scheduled tasks & expanded recurring occurrences strictly before
 * `todayKey` within a sensible lookback window (default 14 days).
 */
export function findOverdueItems(
  tasks: Task[],
  todayKey: string,
  timezone: string,
  lookbackDays = 14
): OverdueOccurrenceItem[] {
  let lookbackStartKey = todayKey;
  try {
    lookbackStartKey = Temporal.PlainDate.from(todayKey)
      .subtract({ days: lookbackDays })
      .toString();
  } catch {
    return [];
  }

  const startBounds = getDayBoundsUtc(lookbackStartKey, timezone);
  const todayBounds = getDayBoundsUtc(todayKey, timezone);

  const taskScheduledItems = toScheduledItemsFromState(
    tasks.filter((t) => !t.isAllDay),
    [],
    timezone
  );

  const expanded = expandOccurrences(
    taskScheduledItems,
    startBounds.startAt,
    todayBounds.startAt,
    timezone
  );

  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const overdue: OverdueOccurrenceItem[] = [];

  for (const occ of expanded) {
    if (occ.completed || occ.isAllDay) continue;
    const occDate = occ.localStart.slice(0, 10);
    if (occDate >= todayKey) continue;

    const sourceTask = taskById.get(occ.seriesId ?? occ.sourceId);
    if (!sourceTask) continue;

    const occDayBounds = getDayBoundsUtc(occDate, timezone);
    const startMin = Math.max(
      0,
      Math.round(minutesFromDayStart(occ.startAt, occDayBounds.startAt))
    );

    overdue.push({
      key: occ.instanceId,
      task: sourceTask,
      occurrence: occ,
      scheduledDate: occDate,
      startMinutes: startMin,
      durationMinutes: occ.durationMinutes,
    });
  }

  return overdue;
}

export interface AutoFitProposal {
  key: string;
  proposedStartMinutes: number | null;
  proposedEndMinutes: number | null;
}

/**
 * Computes sequential conflict-free auto-fit slots on `targetDateKey` for overdue items
 * using Turn 2's `findFreeGaps`, updating busy intervals as each item is placed.
 */
export function computeAutoFitPlan(
  items: Array<{ key: string; durationMinutes: number }>,
  existingBlocks: TimeBlockInput[],
  targetDateKey: string,
  timezone: string,
  dayStartHour: number,
  dayEndHour: number,
  minStartMinutesOverride?: number
): AutoFitProposal[] {
  const bounds = getDayBoundsUtc(targetDateKey, timezone);
  const windowStartMin = Math.max(
    dayStartHour * 60,
    minStartMinutesOverride ?? dayStartHour * 60
  );
  const windowEndMin = Math.max(windowStartMin + 30, dayEndHour * 60);

  const windowStartAt = new Date(bounds.startMs + windowStartMin * 60000).toISOString();
  const windowEndAt = new Date(bounds.startMs + windowEndMin * 60000).toISOString();

  const busy: TimeBlockInput[] = existingBlocks.map((b) => ({ ...b }));
  const proposals: AutoFitProposal[] = [];

  for (const item of items) {
    const dur = Math.max(15, item.durationMinutes);
    const gaps = findFreeGaps(busy, windowStartAt, windowEndAt, dur);
    if (gaps.length === 0) {
      proposals.push({
        key: item.key,
        proposedStartMinutes: null,
        proposedEndMinutes: null,
      });
      continue;
    }

    const chosen = gaps[0];
    const startMin = Math.round(
      minutesFromDayStart(chosen.startAt, bounds.startAt)
    );
    const endMin = startMin + dur;
    busy.push({
      id: `autofit-${item.key}`,
      startAt: chosen.startMs,
      endAt: chosen.startMs + dur * 60000,
    });
    proposals.push({
      key: item.key,
      proposedStartMinutes: startMin,
      proposedEndMinutes: endMin,
    });
  }

  return proposals;
}

export interface AdaptiveSegment {
  kind: 'gap' | 'busy';
  startMin: number;
  endMin: number;
  startY: number;
  endY: number;
}

export interface AdaptiveGapBlock {
  startMin: number;
  endMin: number;
  durationMinutes: number;
  topY: number;
  heightPx: number;
  milestoneHours: number[];
}

export interface AdaptiveTimelineLayout {
  windowStartMin: number;
  windowEndMin: number;
  startAnchorY: number;
  endAnchorY: number;
  totalHeight: number;
  slots: Map<string, VisualSlotLayout>;
  gaps: AdaptiveGapBlock[];
  segments: AdaptiveSegment[];
  minutesToY: (minute: number) => number;
  yToMinutes: (y: number) => number;
}

function computeCompressedGapHeight(gapMinutes: number, pxPerMinute: number): number {
  if (gapMinutes <= 15) {
    return Math.max(10, gapMinutes * pxPerMinute);
  }
  if (gapMinutes <= 45) {
    return gapMinutes * pxPerMinute;
  }
  if (gapMinutes <= 180) {
    return 67.5 + ((gapMinutes - 45) / 135) * 32.5;
  }
  return 100 + Math.min(48, ((gapMinutes - 180) / 900) * 48);
}

function pickGapMilestoneHours(startMin: number, endMin: number): number[] {
  const gapMin = endMin - startMin;
  if (gapMin < 150) return [];
  const candidates: number[] = [];
  const firstHour = Math.floor(startMin / 60) + 1;
  const lastHour = Math.ceil(endMin / 60) - 1;
  for (let h = firstHour; h <= lastHour; h += 1) {
    const hm = h * 60;
    if (hm - startMin >= 45 && endMin - hm >= 45) {
      candidates.push(h);
    }
  }
  if (candidates.length <= 2) return candidates;
  const mid1 = candidates[Math.floor(candidates.length / 3)];
  const mid2 = candidates[Math.floor((candidates.length * 2) / 3)];
  return mid1 === mid2 ? [mid1] : [mid1, mid2];
}

/**
 * Computes an adaptive Structured-style timeline coordinate system:
 * empty gaps compress cleanly between anchored day boundaries while
 * added tasks expand proportionally (90px/hr by default) around their slots.
 */
export function computeAdaptiveTimelineLayout(params: {
  blocks: VisualSlotInput[];
  dayStartMs: number;
  dayDurationMinutes: number;
  dayStartHour: number;
  dayEndHour: number;
  pxPerMinute?: number;
  minVisualHeight?: number;
}): AdaptiveTimelineLayout {
  const {
    blocks,
    dayStartMs,
    dayDurationMinutes,
    dayStartHour,
    dayEndHour,
    pxPerMinute = PIXELS_PER_MINUTE,
    minVisualHeight = MIN_VISUAL_SLOT_HEIGHT,
  } = params;

  const blockMinutes = blocks.map((b) => ({
    block: b,
    startMin: Math.max(0, Math.floor((b.startMs - dayStartMs) / 60000)),
    endMin: Math.min(
      dayDurationMinutes,
      Math.max(
        Math.floor((b.startMs - dayStartMs) / 60000) + 1,
        Math.ceil((b.endMs - dayStartMs) / 60000)
      )
    ),
  }));

  const windowStartMin = Math.max(
    0,
    Math.min(
      dayStartHour * 60,
      ...blockMinutes.map((bm) => bm.startMin)
    )
  );
  const windowEndMin = Math.min(
    dayDurationMinutes,
    Math.max(
      Math.min(dayDurationMinutes, Math.max(dayStartHour * 60 + 60, dayEndHour * 60)),
      ...blockMinutes.map((bm) => bm.endMin)
    )
  );

  // Merge overlapping busy intervals into chronological clusters
  const sortedBlocks = blockMinutes
    .slice()
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  interface BusyCluster {
    startMin: number;
    endMin: number;
    items: VisualSlotInput[];
  }
  const clusters: BusyCluster[] = [];
  for (const bm of sortedBlocks) {
    const last = clusters[clusters.length - 1];
    if (last && bm.startMin < last.endMin) {
      last.endMin = Math.max(last.endMin, bm.endMin);
      last.items.push(bm.block);
    } else {
      clusters.push({
        startMin: bm.startMin,
        endMin: bm.endMin,
        items: [bm.block],
      });
    }
  }

  const startAnchorY = 30;
  const spineTopY = 58;
  let cursorY = spineTopY;

  const segments: AdaptiveSegment[] = [];
  const gaps: AdaptiveGapBlock[] = [];
  const slots = new Map<string, VisualSlotLayout>();

  let minuteCursor = windowStartMin;

  const pushGap = (gStart: number, gEnd: number) => {
    const durationMinutes = gEnd - gStart;
    if (durationMinutes <= 0) return;
    const h = computeCompressedGapHeight(durationMinutes, pxPerMinute);
    const startY = cursorY;
    const endY = startY + h;
    segments.push({ kind: 'gap', startMin: gStart, endMin: gEnd, startY, endY });
    if (durationMinutes >= 15) {
      gaps.push({
        startMin: gStart,
        endMin: gEnd,
        durationMinutes,
        topY: startY,
        heightPx: h,
        milestoneHours: pickGapMilestoneHours(gStart, gEnd),
      });
    }
    cursorY = endY;
  };

  for (const cluster of clusters) {
    if (cluster.startMin > minuteCursor) {
      pushGap(minuteCursor, cluster.startMin);
    }

    const clusterStartMs = dayStartMs + cluster.startMin * 60000;
    const relativeSlots = computeVisualBlockSlots(
      cluster.items,
      clusterStartMs,
      pxPerMinute,
      minVisualHeight
    );

    const maxRelativeBottom = relativeSlots.reduce(
      (max, s) => Math.max(max, s.visualTop + s.visualHeight),
      0
    );
    const spanPx = Math.max(
      (cluster.endMin - cluster.startMin) * pxPerMinute,
      maxRelativeBottom
    );

    const clusterStartY = cursorY;
    const clusterEndY = clusterStartY + spanPx;

    for (const rel of relativeSlots) {
      slots.set(rel.id, {
        ...rel,
        proportionalTop: clusterStartY + rel.proportionalTop,
        visualTop: clusterStartY + rel.visualTop,
      });
    }

    segments.push({
      kind: 'busy',
      startMin: cluster.startMin,
      endMin: cluster.endMin,
      startY: clusterStartY,
      endY: clusterEndY,
    });

    cursorY = clusterEndY;
    minuteCursor = Math.max(minuteCursor, cluster.endMin);
  }

  if (minuteCursor < windowEndMin) {
    pushGap(minuteCursor, windowEndMin);
  }

  const endAnchorY = cursorY + 28;
  const totalHeight = endAnchorY + 40;

  const minutesToY = (minute: number): number => {
    if (minute <= windowStartMin) return spineTopY;
    if (minute >= windowEndMin) return cursorY;
    for (const seg of segments) {
      if (minute <= seg.endMin) {
        const spanMin = Math.max(1, seg.endMin - seg.startMin);
        const frac = Math.max(0, Math.min(1, (minute - seg.startMin) / spanMin));
        return seg.startY + frac * (seg.endY - seg.startY);
      }
    }
    return cursorY;
  };

  const yToMinutes = (y: number): number => {
    if (y <= spineTopY) {
      return Math.max(0, windowStartMin + (y - spineTopY) / pxPerMinute);
    }
    if (y >= cursorY) {
      return Math.min(
        dayDurationMinutes,
        windowEndMin + (y - cursorY) / pxPerMinute
      );
    }
    for (const seg of segments) {
      if (y <= seg.endY) {
        const spanY = Math.max(1, seg.endY - seg.startY);
        const frac = Math.max(0, Math.min(1, (y - seg.startY) / spanY));
        return seg.startMin + frac * (seg.endMin - seg.startMin);
      }
    }
    return windowEndMin;
  };

  return {
    windowStartMin,
    windowEndMin,
    startAnchorY,
    endAnchorY,
    totalHeight,
    slots,
    gaps,
    segments,
    minutesToY,
    yToMinutes,
  };
}
