import { Temporal } from 'temporal-polyfill';
import type { FreeGap, PositionedBlock, TimeBlockInput } from './types.js';

export interface DayBoundsUtc {
  startAt: string;
  endAt: string;
  startMs: number;
  endMs: number;
  durationMinutes: number;
}

function toEpochMs(value: string | number): number {
  return typeof value === 'number' ? value : Temporal.Instant.from(value).epochMilliseconds;
}

/**
 * Computes exact half-open [00:00, next 00:00) UTC bounds for a local YYYY-MM-DD
 * calendar day, handling 23-hour spring-forward and 25-hour fall-back DST days.
 */
export function getDayBoundsUtc(dateStr: string, timezone: string): DayBoundsUtc {
  const plainDate = Temporal.PlainDate.from(dateStr);
  const startZdt = plainDate.toZonedDateTime({
    timeZone: timezone,
    plainTime: '00:00:00',
  });
  const endZdt = plainDate
    .add({ days: 1 })
    .toZonedDateTime({ timeZone: timezone, plainTime: '00:00:00' });

  const startInstant = startZdt.toInstant();
  const endInstant = endZdt.toInstant();

  return {
    startAt: startInstant.toString(),
    endAt: endInstant.toString(),
    startMs: startInstant.epochMilliseconds,
    endMs: endInstant.epochMilliseconds,
    durationMinutes: Math.round(
      (endInstant.epochMilliseconds - startInstant.epochMilliseconds) / 60000
    ),
  };
}

/**
 * Cluster-based sweep-line column layout for overlapping blocks.
 * Back-to-back touching blocks (endA === startB) do NOT overlap and remain columnCount: 1.
 */
export function layoutOverlappingBlocks(blocks: TimeBlockInput[]): PositionedBlock[] {
  if (blocks.length === 0) return [];

  const normalized = blocks
    .map((b) => {
      const startMs = toEpochMs(b.startAt);
      const endMs = Math.max(startMs, toEpochMs(b.endAt));
      return { id: b.id, startMs, endMs };
    })
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  const result: PositionedBlock[] = [];
  let cluster: typeof normalized = [];
  let clusterMaxEnd = -Infinity;

  const flushCluster = () => {
    if (cluster.length === 0) return;

    const columnEndTimes: number[] = [];
    const assigned: { id: string; columnIndex: number }[] = [];

    for (const item of cluster) {
      let colIdx = columnEndTimes.findIndex((colEnd) => colEnd <= item.startMs);
      if (colIdx === -1) {
        colIdx = columnEndTimes.length;
        columnEndTimes.push(item.endMs);
      } else {
        columnEndTimes[colIdx] = item.endMs;
      }
      assigned.push({ id: item.id, columnIndex: colIdx });
    }

    const columnCount = Math.max(1, columnEndTimes.length);
    for (const entry of assigned) {
      result.push({
        id: entry.id,
        columnIndex: entry.columnIndex,
        columnCount,
      });
    }
    cluster = [];
    clusterMaxEnd = -Infinity;
  };

  for (const item of normalized) {
    if (cluster.length === 0) {
      cluster.push(item);
      clusterMaxEnd = item.endMs;
    } else if (item.startMs < clusterMaxEnd) {
      cluster.push(item);
      if (item.endMs > clusterMaxEnd) {
        clusterMaxEnd = item.endMs;
      }
    } else {
      flushCluster();
      cluster.push(item);
      clusterMaxEnd = item.endMs;
    }
  }
  flushCluster();

  return result;
}

/**
 * Merges overlapping busy intervals and returns open time gaps >= minGapMinutes
 * inside [dayStartUtc, dayEndUtc].
 */
export function findFreeGaps(
  blocks: TimeBlockInput[],
  dayStartUtc: string | number,
  dayEndUtc: string | number,
  minGapMinutes = 10
): FreeGap[] {
  const dayStartMs = toEpochMs(dayStartUtc);
  const dayEndMs = toEpochMs(dayEndUtc);
  if (dayEndMs <= dayStartMs) return [];

  const busy = blocks
    .map((b) => ({
      startMs: Math.max(dayStartMs, toEpochMs(b.startAt)),
      endMs: Math.min(dayEndMs, toEpochMs(b.endAt)),
    }))
    .filter((b) => b.endMs > b.startMs)
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  const merged: { startMs: number; endMs: number }[] = [];
  for (const interval of busy) {
    const prev = merged[merged.length - 1];
    if (!prev || interval.startMs > prev.endMs) {
      merged.push({ ...interval });
    } else if (interval.endMs > prev.endMs) {
      prev.endMs = interval.endMs;
    }
  }

  const gaps: FreeGap[] = [];
  let cursorMs = dayStartMs;

  const pushGapIfLargeEnough = (startMs: number, endMs: number) => {
    const durationMinutes = Math.floor((endMs - startMs) / 60000);
    if (durationMinutes >= minGapMinutes) {
      gaps.push({
        startAt: Temporal.Instant.fromEpochMilliseconds(startMs).toString(),
        endAt: Temporal.Instant.fromEpochMilliseconds(endMs).toString(),
        startMs,
        endMs,
        durationMinutes,
      });
    }
  };

  for (const interval of merged) {
    if (interval.startMs > cursorMs) {
      pushGapIfLargeEnough(cursorMs, interval.startMs);
    }
    if (interval.endMs > cursorMs) {
      cursorMs = interval.endMs;
    }
  }

  if (dayEndMs > cursorMs) {
    pushGapIfLargeEnough(cursorMs, dayEndMs);
  }

  return gaps;
}

export function minutesFromDayStart(
  instantIso: string | number,
  dayStartUtc: string | number
): number {
  return (toEpochMs(instantIso) - toEpochMs(dayStartUtc)) / 60000;
}

export function minutesToPx(minutes: number, pixelsPerHour: number): number {
  return (minutes / 60) * pixelsPerHour;
}

export function pxToMinutes(px: number, pixelsPerHour: number): number {
  if (pixelsPerHour <= 0) return 0;
  return (px / pixelsPerHour) * 60;
}

export function snapMinutes(value: number, step = 15): number {
  if (step <= 0) return value;
  return Math.round(value / step) * step;
}
