import type { ExpandedOccurrence } from '../schedule/types.js';

export interface DuePushNotification {
  occurrenceId: string;
  sourceId: string;
  offsetMinutes: number;
  title: string;
  body: string;
  tag: string;
  url: string;
  triggerAtMs: number;
}

function sanitizeTagPart(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '-');
}

/**
 * Pure due-notification matcher over Turn 2 ExpandedOccurrence rows.
 * Matches notifications whose trigger instant falls in (nowMs - windowSeconds*1000, nowMs].
 */
export function findDueNotifications(
  occurrences: ExpandedOccurrence[],
  nowIso: string,
  windowSeconds = 90
): DuePushNotification[] {
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(nowMs)) return [];

  const lowerBoundMs = nowMs - Math.max(1, windowSeconds) * 1000;
  const due: DuePushNotification[] = [];

  for (const occ of occurrences) {
    if (occ.completed || occ.isAllDay || !occ.startAt) continue;
    if (!Array.isArray(occ.notificationOffsets) || occ.notificationOffsets.length === 0) {
      continue;
    }

    const seenOffsets = new Set<number>();
    for (const rawOffset of occ.notificationOffsets) {
      const offset = Math.min(1440, Math.max(0, Math.round(rawOffset)));
      if (seenOffsets.has(offset)) continue;
      seenOffsets.add(offset);

      const triggerAtMs = occ.startMs - offset * 60_000;
      if (triggerAtMs > lowerBoundMs && triggerAtMs <= nowMs) {
        const occToken = occ.occurrenceKey ?? occ.startAt;
        const tag = `cadence-${sanitizeTagPart(occ.sourceId)}-${sanitizeTagPart(occToken)}-${offset}`;
        const body =
          offset === 0 ? 'Starting now' : `Starts in ${offset} min`;

        due.push({
          occurrenceId: occ.instanceId,
          sourceId: occ.sourceId,
          offsetMinutes: offset,
          title: occ.title,
          body,
          tag,
          url: '/',
          triggerAtMs,
        });
      }
    }
  }

  return due.sort((a, b) => a.triggerAtMs - b.triggerAtMs);
}
