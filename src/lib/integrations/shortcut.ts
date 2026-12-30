import { parseQuickAdd } from '../schedule/quick-parse.js';
import type { CategoryColorToken, EnergyLevel } from '../schedule/types.js';

export const MAX_SHORTCUT_ITEMS = 25;

export interface ShortcutIngestInputItem {
  title?: unknown;
  notes?: unknown;
  dueDate?: unknown;
  startTime?: unknown;
  durationMinutes?: unknown;
  isAllDay?: unknown;
  listName?: unknown;
  externalId?: unknown;
  schedule?: unknown;
}

export interface NormalizedShortcutTask {
  title: string;
  notes: string | null;
  scheduledDate: string | null;
  startTime: number | null;
  durationMinutes: number;
  isAllDay: boolean;
  energyLevel: EnergyLevel;
  colorToken: CategoryColorToken;
  iconKey: string;
  notificationOffsets: number[];
  externalProvider: 'shortcut';
  externalCalendarId: string;
  externalEventId: string | null;
}

function parseHHMM(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(raw.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function parseDueDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

/**
 * Validates and enriches single or batch iOS Shortcuts reminder payloads using Turn 4's
 * `parseQuickAdd` while defaulting to Inbox unless `schedule: true` + time/date are provided.
 */
export function normalizeShortcutIngestItems(
  rawBody: unknown,
  options: { baseDate: string; timezone: string }
): { ok: true; items: NormalizedShortcutTask[] } | { ok: false; error: string } {
  let rawList: unknown[];
  if (Array.isArray(rawBody)) {
    rawList = rawBody;
  } else if (rawBody && typeof rawBody === 'object') {
    const obj = rawBody as { items?: unknown };
    rawList = Array.isArray(obj.items) ? obj.items : [rawBody];
  } else {
    return { ok: false, error: 'Request body must be a JSON object or array' };
  }

  if (rawList.length === 0) {
    return { ok: false, error: 'At least one item is required' };
  }
  if (rawList.length > MAX_SHORTCUT_ITEMS) {
    return {
      ok: false,
      error: `Maximum ${MAX_SHORTCUT_ITEMS} items allowed per request`,
    };
  }

  const normalized: NormalizedShortcutTask[] = [];

  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') {
      return { ok: false, error: 'Each item must be a JSON object' };
    }
    const item = entry as ShortcutIngestInputItem;
    const rawTitle = typeof item.title === 'string' ? item.title.trim() : '';
    if (!rawTitle) {
      return { ok: false, error: 'Each item requires a non-empty title string' };
    }

    const cappedTitle = rawTitle.slice(0, 240);
    const parsed = parseQuickAdd(cappedTitle, {
      baseDate: options.baseDate,
      timezone: options.timezone,
    });

    const explicitDue = parseDueDate(item.dueDate);
    const explicitStart = parseHHMM(item.startTime);
    const explicitAllDay = Boolean(item.isAllDay);
    const wantsSchedule = Boolean(item.schedule);

    const rawDur =
      item.durationMinutes !== undefined
        ? Number(item.durationMinutes)
        : parsed.durationMinutes ?? 30;
    const durationMinutes = Number.isFinite(rawDur)
      ? Math.min(720, Math.max(15, Math.round(rawDur / 15) * 15))
      : 30;

    const shouldSchedule =
      wantsSchedule && (explicitStart !== null || parsed.startTime !== null || explicitAllDay || parsed.isAllDay);

    const scheduledDate = shouldSchedule
      ? explicitDue ?? parsed.date ?? options.baseDate
      : null;

    const startTime = shouldSchedule
      ? explicitAllDay || parsed.isAllDay
        ? 0
        : explicitStart ?? parsed.startTime
      : null;

    const listName =
      typeof item.listName === 'string' && item.listName.trim()
        ? item.listName.trim().slice(0, 120)
        : 'apple_reminders';

    const externalId =
      typeof item.externalId === 'string' && item.externalId.trim()
        ? item.externalId.trim().slice(0, 200)
        : null;

    normalized.push({
      title: parsed.cleanTitle || cappedTitle,
      notes:
        typeof item.notes === 'string' && item.notes.trim()
          ? item.notes.trim().slice(0, 2000)
          : null,
      scheduledDate,
      startTime,
      durationMinutes,
      isAllDay: shouldSchedule && (explicitAllDay || parsed.isAllDay),
      energyLevel: parsed.energyLevel ?? 0,
      colorToken: parsed.colorToken,
      iconKey: parsed.iconKey,
      notificationOffsets: parsed.notificationOffsets,
      externalProvider: 'shortcut',
      externalCalendarId: listName,
      externalEventId: externalId,
    });
  }

  return { ok: true, items: normalized };
}
