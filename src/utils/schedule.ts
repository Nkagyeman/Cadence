import type { Habit, Task, TaskCategory } from '../types';
import { clampTimeSlot, snapMinutes } from './date';

export interface TimelineEntry {
  kind: 'task' | 'habit';
  id: string;
  title: string;
  category: TaskCategory;
  completed: boolean;
  startMinutes: number;
  durationMinutes: number;
  reminderLabel: string | null;
  streakDays?: number;
  task?: Task;
  habit?: Habit;
}

export interface PositionedBlock {
  entry: TimelineEntry;
  startMinutes: number;
  endMinutes: number;
  columnIndex: number;
  columnCount: number;
}

/**
 * Computes side-by-side column layout for overlapping scheduled items (tasks + habits).
 */
export function layoutTimelineBlocks(entries: TimelineEntry[]): PositionedBlock[] {
  const scheduled = entries
    .map((entry) => {
      const start = entry.startMinutes;
      const duration = Math.max(15, entry.durationMinutes);
      return {
        entry,
        startMinutes: start,
        endMinutes: start + duration,
      };
    })
    .sort((a, b) => a.startMinutes - b.startMinutes || b.endMinutes - a.endMinutes);

  if (scheduled.length === 0) return [];

  const clusters: (typeof scheduled)[] = [];
  let currentCluster: typeof scheduled = [];
  let clusterEnd = -1;

  for (const item of scheduled) {
    if (currentCluster.length === 0 || item.startMinutes < clusterEnd) {
      currentCluster.push(item);
      clusterEnd = Math.max(clusterEnd, item.endMinutes);
    } else {
      clusters.push(currentCluster);
      currentCluster = [item];
      clusterEnd = item.endMinutes;
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster);
  }

  const results: PositionedBlock[] = [];

  for (const cluster of clusters) {
    const columnEnds: number[] = [];
    const assigned: { item: (typeof scheduled)[number]; col: number }[] = [];

    for (const item of cluster) {
      let col = columnEnds.findIndex((end) => end <= item.startMinutes);
      if (col === -1) {
        col = columnEnds.length;
        columnEnds.push(item.endMinutes);
      } else {
        columnEnds[col] = item.endMinutes;
      }
      assigned.push({ item, col });
    }

    const totalCols = Math.max(1, columnEnds.length);
    for (const assignedItem of assigned) {
      results.push({
        entry: assignedItem.item.entry,
        startMinutes: assignedItem.item.startMinutes,
        endMinutes: assignedItem.item.endMinutes,
        columnIndex: assignedItem.col,
        columnCount: totalCols,
      });
    }
  }

  return results;
}

/**
 * Converts a vertical drag offset (deltaY in pixels) into a 15-min snapped start time.
 */
export function computeDraggedStartMinutes(
  initialStartMinutes: number,
  deltaY: number,
  pixelsPerHour: number,
  durationMinutes: number,
  minStartMinutes: number,
  maxEndMinutes: number
): number {
  const deltaMinutes = (deltaY / pixelsPerHour) * 60;
  const snapped = snapMinutes(initialStartMinutes + deltaMinutes, 15);
  return clampTimeSlot(snapped, durationMinutes, minStartMinutes, maxEndMinutes);
}

/**
 * Converts a vertical resize drag offset into a 15-min snapped duration.
 */
export function computeResizedDurationMinutes(
  initialDurationMinutes: number,
  startMinutes: number,
  deltaY: number,
  pixelsPerHour: number,
  maxEndMinutes: number
): number {
  const deltaMinutes = (deltaY / pixelsPerHour) * 60;
  const snapped = snapMinutes(initialDurationMinutes + deltaMinutes, 15);
  const maxAllowed = Math.max(15, maxEndMinutes - startMinutes);
  return Math.min(Math.max(15, snapped), Math.min(360, maxAllowed));
}

/**
 * Finds the earliest conflict-free time slot starting at or after preferredStart,
 * accounting for both scheduled tasks and scheduled habits.
 */
export function findNextOpenSlot(
  dayTasks: Task[],
  preferredStart: number,
  durationMinutes: number,
  minStartMinutes: number,
  maxEndMinutes: number,
  scheduledHabits: Habit[] = []
): number {
  const startCandidate = clampTimeSlot(
    snapMinutes(Math.max(preferredStart, minStartMinutes), 15),
    durationMinutes,
    minStartMinutes,
    maxEndMinutes
  );

  const busy = [
    ...dayTasks
      .filter((t) => t.startMinutes !== null)
      .map((t) => ({
        start: t.startMinutes as number,
        end: (t.startMinutes as number) + Math.max(15, t.durationMinutes),
      })),
    ...scheduledHabits
      .filter((h) => h.targetTimeMinutes !== null)
      .map((h) => ({
        start: h.targetTimeMinutes as number,
        end: (h.targetTimeMinutes as number) + Math.max(15, h.durationMinutes ?? 30),
      })),
  ].sort((a, b) => a.start - b.start);

  for (let t = startCandidate; t + durationMinutes <= maxEndMinutes; t += 15) {
    const conflicts = busy.some((b) => t < b.end && t + durationMinutes > b.start);
    if (!conflicts) return t;
  }

  for (let t = minStartMinutes; t < startCandidate; t += 15) {
    const conflicts = busy.some((b) => t < b.end && t + durationMinutes > b.start);
    if (!conflicts) return t;
  }

  return startCandidate;
}

/**
 * Determines the default start time when adding the next sequential block on a day:
 * - If the user recently scheduled a block on this day (lastEndMinutes), start right where it ended.
 * - Otherwise, start right after the last scheduled block on that day (or minStartMinutes if empty).
 */
export function getChainedNextStartMinutes(
  dayTasks: Task[],
  lastEndMinutes: number | undefined,
  defaultDuration: number,
  minStartMinutes: number,
  maxEndMinutes: number
): number {
  if (lastEndMinutes !== undefined) {
    return clampTimeSlot(
      snapMinutes(lastEndMinutes, 15),
      defaultDuration,
      minStartMinutes,
      maxEndMinutes
    );
  }

  const latestTaskEnd = dayTasks.reduce((maxEnd, t) => {
    if (t.startMinutes === null) return maxEnd;
    return Math.max(maxEnd, t.startMinutes + Math.max(15, t.durationMinutes));
  }, minStartMinutes);

  return clampTimeSlot(
    snapMinutes(latestTaskEnd, 15),
    defaultDuration,
    minStartMinutes,
    maxEndMinutes
  );
}
