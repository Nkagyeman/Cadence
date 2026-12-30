import { RRuleTemporal } from 'rrule-temporal';
import { Temporal } from 'temporal-polyfill';
import type { CategoryColorToken, EnergyLevel, SubtaskItem } from '../schedule/types.js';
import { ICON_REGISTRY } from '../schedule/visuals.js';

export const MAX_AI_DRAFTS = 25;

const ALLOWED_COLORS = new Set<CategoryColorToken>([
  'sky',
  'indigo',
  'mint',
  'amber',
  'coral',
  'lavender',
]);

export interface SanitizedIntakeDraft {
  title: string;
  notes: string | null;
  date: string | null;
  startTime: number | null;
  durationMinutes: number;
  isAllDay: boolean;
  rrule: string | null;
  energyLevel: EnergyLevel;
  colorToken: CategoryColorToken;
  iconKey: string;
  notificationOffsets: number[];
  subtasks: SubtaskItem[];
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function snap15(mins: number): number {
  return Math.max(15, Math.round(mins / 15) * 15);
}

function validateRRule(
  rawRRule: unknown,
  timezone: string,
  baseDate: string
): string | null {
  if (typeof rawRRule !== 'string') return null;
  const normalized = rawRRule.trim().replace(/^RRULE:/i, '');
  if (!normalized) return null;
  try {
    const dtstart = Temporal.PlainDateTime.from(`${baseDate}T09:00:00`).toZonedDateTime(
      timezone || 'UTC'
    );
    new RRuleTemporal({
      rruleString: normalized,
      dtstart,
      tzid: timezone || 'UTC',
      temporal: Temporal,
    });
    return normalized;
  } catch {
    return null;
  }
}

function parseStartMinutes(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return clamp(Math.round(raw), 0, 1439);
  }
  if (typeof raw === 'string') {
    const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(raw.trim());
    if (match) {
      return Number(match[1]) * 60 + Number(match[2]);
    }
  }
  return null;
}

function parseDateKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  try {
    Temporal.PlainDate.from(trimmed);
    return trimmed;
  } catch {
    return null;
  }
}

/**
 * Strictly validates and sanitizes untrusted AI/parsed draft items against Cadence
 * schema bounds before returning to the client preview UI.
 */
export function sanitizeAiDrafts(
  rawDrafts: unknown,
  options: { baseDate: string; timezone: string }
): SanitizedIntakeDraft[] {
  if (!Array.isArray(rawDrafts)) return [];

  const result: SanitizedIntakeDraft[] = [];

  for (const raw of rawDrafts) {
    if (result.length >= MAX_AI_DRAFTS) break;
    if (!raw || typeof raw !== 'object') continue;

    const item = raw as Record<string, unknown>;
    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 160) : '';
    if (!title) continue;

    const notes =
      typeof item.notes === 'string' && item.notes.trim()
        ? item.notes.trim().slice(0, 1000)
        : null;

    const isAllDay = Boolean(item.isAllDay ?? item.is_all_day);
    const startTime = isAllDay
      ? null
      : parseStartMinutes(item.startTime ?? item.start_time ?? item.startMinutes);

    const parsedDate = parseDateKey(item.date ?? item.scheduledDate ?? item.scheduled_date);
    const date = parsedDate ?? (startTime !== null || isAllDay ? options.baseDate : null);

    const rawDur = Number(item.durationMinutes ?? item.duration_minutes ?? 30);
    const durationMinutes = Number.isFinite(rawDur)
      ? clamp(snap15(rawDur), 15, 720)
      : 30;

    const rawEnergy = Number(item.energyLevel ?? item.energy_level ?? 0);
    const energyLevel = (
      Number.isFinite(rawEnergy) ? clamp(Math.round(rawEnergy), -3, 2) : 0
    ) as EnergyLevel;

    const rawColor = String(item.colorToken ?? item.color_token ?? 'sky') as CategoryColorToken;
    const colorToken: CategoryColorToken = ALLOWED_COLORS.has(rawColor) ? rawColor : 'sky';

    const rawIcon = String(item.iconKey ?? item.icon_key ?? 'sparkles');
    const iconKey = Object.prototype.hasOwnProperty.call(ICON_REGISTRY, rawIcon)
      ? rawIcon
      : 'sparkles';

    const rrule = validateRRule(
      item.rrule,
      options.timezone,
      date ?? options.baseDate
    );

    const rawOffsets = Array.isArray(item.notificationOffsets ?? item.notification_offsets)
      ? ((item.notificationOffsets ?? item.notification_offsets) as unknown[])
      : [];
    const offsetSet = new Set<number>();
    for (const o of rawOffsets) {
      const n = Number(o);
      if (Number.isFinite(n)) {
        offsetSet.add(clamp(Math.round(n), 0, 1440));
      }
    }

    const rawSubtasks = Array.isArray(item.subtasks) ? item.subtasks : [];
    const subtasks: SubtaskItem[] = [];
    for (let i = 0; i < Math.min(20, rawSubtasks.length); i += 1) {
      const st = rawSubtasks[i];
      if (typeof st === 'string' && st.trim()) {
        subtasks.push({ id: `st-${i + 1}`, title: st.trim().slice(0, 140), completed: false });
      } else if (st && typeof st === 'object') {
        const obj = st as Record<string, unknown>;
        if (typeof obj.title === 'string' && obj.title.trim()) {
          subtasks.push({
            id: typeof obj.id === 'string' && obj.id ? obj.id : `st-${i + 1}`,
            title: obj.title.trim().slice(0, 140),
            completed: Boolean(obj.completed),
          });
        }
      }
    }

    result.push({
      title,
      notes,
      date,
      startTime,
      durationMinutes,
      isAllDay,
      rrule,
      energyLevel,
      colorToken,
      iconKey,
      notificationOffsets: Array.from(offsetSet).sort((a, b) => a - b),
      subtasks,
    });
  }

  return result;
}
