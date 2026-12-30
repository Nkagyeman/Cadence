import { RRuleTemporal } from 'rrule-temporal';
import { toText } from 'rrule-temporal/totext';
import { Temporal } from 'temporal-polyfill';
import type {
  ExpandedOccurrence,
  RecurrenceException,
  ScheduledItem,
} from './types.js';

export const MAX_OCCURRENCES_PER_RULE = 500;

export type WeekdayToken = 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU';

export interface BuildRRuleOptions {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval?: number;
  weekdaysOnly?: boolean;
  byDay?: WeekdayToken[];
  byMonthDay?: number[];
  count?: number;
  untilIso?: string | null;
}

export type SplitSeriesMode = 'this_only' | 'this_and_future' | 'all';

export interface SplitSeriesParams {
  master: ScheduledItem;
  occurrenceKey: string;
  occurrenceStartAt: string;
  patch: Partial<ScheduledItem>;
  mode: SplitSeriesMode;
}

export type SplitSeriesResult =
  | {
      mode: 'this_only';
      exceptionInsert: Omit<RecurrenceException, 'id'>;
    }
  | {
      mode: 'this_and_future';
      masterUpdate: { id: string; rrule: string };
      newSeriesInsert: Omit<ScheduledItem, 'id'>;
    }
  | {
      mode: 'all';
      masterUpdate: { id: string } & Partial<ScheduledItem>;
    };

function normalizeRRuleString(raw: string): string {
  return raw.trim().replace(/^RRULE:/i, '');
}

function resolveZonedStart(
  item: ScheduledItem,
  fallbackTimezone: string
): Temporal.ZonedDateTime | null {
  const tzid = item.timezone || fallbackTimezone || 'UTC';
  if (item.dtstartLocal) {
    try {
      const normalized =
        item.dtstartLocal.length === 10
          ? `${item.dtstartLocal}T00:00:00`
          : item.dtstartLocal.replace(' ', 'T');
      return Temporal.PlainDateTime.from(normalized).toZonedDateTime(tzid);
    } catch {
      // Fall through to startAt
    }
  }
  if (item.startAt) {
    try {
      return Temporal.Instant.from(item.startAt).toZonedDateTimeISO(tzid);
    } catch {
      return null;
    }
  }
  return null;
}

function toOccurrenceKeys(zdt: Temporal.ZonedDateTime): {
  dateTimeKey: string;
  dateKey: string;
} {
  const pdt = zdt.toPlainDateTime();
  const dateKey = pdt.toPlainDate().toString();
  const hh = String(pdt.hour).padStart(2, '0');
  const mm = String(pdt.minute).padStart(2, '0');
  return {
    dateTimeKey: `${dateKey}T${hh}:${mm}`,
    dateKey,
  };
}

function buildExpandedFromItem(
  item: ScheduledItem,
  startZdt: Temporal.ZonedDateTime,
  endInstant: Temporal.Instant,
  durationMinutes: number,
  instanceId: string,
  seriesId: string | null,
  occurrenceKey: string | null,
  isRecurring: boolean,
  isException: boolean
): ExpandedOccurrence {
  const startInstant = startZdt.toInstant();
  return {
    instanceId,
    sourceId: item.id,
    seriesId,
    occurrenceKey,
    isRecurring,
    isException,
    title: item.title,
    notes: item.notes ?? null,
    completed: item.completed,
    startAt: startInstant.toString(),
    endAt: endInstant.toString(),
    startMs: startInstant.epochMilliseconds,
    endMs: endInstant.epochMilliseconds,
    localStart: startZdt.toString(),
    timezone: startZdt.timeZoneId,
    durationMinutes,
    isAllDay: Boolean(item.isAllDay),
    energyLevel: item.energyLevel ?? 0,
    energyPointsOverride: item.energyPointsOverride ?? null,
    iconKey: item.iconKey ?? null,
    colorToken: item.colorToken ?? 'sky',
    notificationOffsets: item.notificationOffsets ?? [],
    subtasks: item.subtasks ?? [],
    rrule: item.rrule ?? null,
    externalProvider: item.externalProvider ?? null,
  };
}

/**
 * Expands standalone and recurring items inside [rangeStartIso, rangeEndIso) using
 * Temporal wall-clock anchoring so DST transitions never drift local times.
 */
export function expandOccurrences(
  items: ScheduledItem[],
  rangeStartIso: string,
  rangeEndIso: string,
  fallbackTimezone = 'UTC'
): ExpandedOccurrence[] {
  const rangeStartInstant = Temporal.Instant.from(rangeStartIso);
  const rangeEndInstant = Temporal.Instant.from(rangeEndIso);
  const rangeStartMs = rangeStartInstant.epochMilliseconds;
  const rangeEndMs = rangeEndInstant.epochMilliseconds;

  if (rangeEndMs <= rangeStartMs) return [];

  const overridesBySeriesAndKey = new Map<string, ScheduledItem>();
  const overridesBySeries = new Map<string, ScheduledItem[]>();
  const masterOrStandalone: ScheduledItem[] = [];

  for (const item of items) {
    if (item.isException && item.seriesId && item.occurrenceKey) {
      overridesBySeriesAndKey.set(
        `${item.seriesId}::${item.occurrenceKey}`,
        item
      );
      const list = overridesBySeries.get(item.seriesId) ?? [];
      list.push(item);
      overridesBySeries.set(item.seriesId, list);
    } else {
      masterOrStandalone.push(item);
    }
  }

  const results: ExpandedOccurrence[] = [];
  const consumedOverrideIds = new Set<string>();

  for (const item of masterOrStandalone) {
    if (item.isCancelled) continue;

    const tzid = item.timezone || fallbackTimezone || 'UTC';
    const baseStartZdt = resolveZonedStart(item, tzid);
    if (!baseStartZdt) continue;

    const defaultDuration =
      item.durationMinutes && item.durationMinutes > 0
        ? item.durationMinutes
        : item.startAt && item.endAt
          ? Math.max(
              1,
              Math.round(
                (Temporal.Instant.from(item.endAt).epochMilliseconds -
                  Temporal.Instant.from(item.startAt).epochMilliseconds) /
                  60000
              )
            )
          : 60;

    if (!item.rrule) {
      const startInstant = baseStartZdt.toInstant();
      const endInstant = item.endAt
        ? Temporal.Instant.from(item.endAt)
        : startInstant.add({ minutes: defaultDuration });
      const startMs = startInstant.epochMilliseconds;
      const endMs = endInstant.epochMilliseconds;

      if (endMs > rangeStartMs && startMs < rangeEndMs) {
        results.push(
          buildExpandedFromItem(
            item,
            baseStartZdt,
            endInstant,
            defaultDuration,
            item.id,
            null,
            null,
            false,
            false
          )
        );
      }
      continue;
    }

    let zdts: Temporal.ZonedDateTime[] = [];
    try {
      const rule = new RRuleTemporal({
        rruleString: normalizeRRuleString(item.rrule),
        dtstart: baseStartZdt,
        tzid,
        temporal: Temporal,
        maxIterations: 10000,
      });

      // Pad query backward by duration so blocks starting just before rangeStart still appear
      const paddedStart = rangeStartInstant
        .subtract({ minutes: defaultDuration })
        .toZonedDateTimeISO(tzid);
      const queryEnd = rangeEndInstant.toZonedDateTimeISO(tzid);

      zdts = rule.between(paddedStart, queryEnd, true).slice(0, MAX_OCCURRENCES_PER_RULE);
    } catch {
      continue;
    }

    for (const occZdt of zdts) {
      const { dateTimeKey, dateKey } = toOccurrenceKeys(occZdt);
      const canonicalKey = item.isAllDay ? dateKey : dateTimeKey;

      const override =
        overridesBySeriesAndKey.get(`${item.id}::${dateTimeKey}`) ??
        overridesBySeriesAndKey.get(`${item.id}::${dateKey}`);

      if (override) {
        consumedOverrideIds.add(override.id);
        if (override.isCancelled) continue;

        const overrideStartZdt = resolveZonedStart(override, tzid) ?? occZdt;
        const overrideDur =
          override.durationMinutes && override.durationMinutes > 0
            ? override.durationMinutes
            : defaultDuration;
        const overrideStartInstant = overrideStartZdt.toInstant();
        const overrideEndInstant = override.endAt
          ? Temporal.Instant.from(override.endAt)
          : overrideStartInstant.add({ minutes: overrideDur });

        if (
          overrideEndInstant.epochMilliseconds > rangeStartMs &&
          overrideStartInstant.epochMilliseconds < rangeEndMs
        ) {
          results.push(
            buildExpandedFromItem(
              override,
              overrideStartZdt,
              overrideEndInstant,
              overrideDur,
              `${item.id}:${canonicalKey}`,
              item.id,
              canonicalKey,
              true,
              true
            )
          );
        }
        continue;
      }

      const occStartInstant = occZdt.toInstant();
      const occEndInstant = occStartInstant.add({ minutes: defaultDuration });
      if (
        occEndInstant.epochMilliseconds > rangeStartMs &&
        occStartInstant.epochMilliseconds < rangeEndMs
      ) {
        results.push(
          buildExpandedFromItem(
            item,
            occZdt,
            occEndInstant,
            defaultDuration,
            `${item.id}:${canonicalKey}`,
            item.id,
            canonicalKey,
            true,
            false
          )
        );
      }
    }

    // Include exception overrides that were moved into this query window from outside
    const seriesOverrides = overridesBySeries.get(item.id) ?? [];
    for (const override of seriesOverrides) {
      if (consumedOverrideIds.has(override.id) || override.isCancelled) continue;
      const overrideStartZdt = resolveZonedStart(override, tzid);
      if (!overrideStartZdt) continue;
      const overrideDur =
        override.durationMinutes && override.durationMinutes > 0
          ? override.durationMinutes
          : defaultDuration;
      const overrideStartInstant = overrideStartZdt.toInstant();
      const overrideEndInstant = override.endAt
        ? Temporal.Instant.from(override.endAt)
        : overrideStartInstant.add({ minutes: overrideDur });

      if (
        overrideEndInstant.epochMilliseconds > rangeStartMs &&
        overrideStartInstant.epochMilliseconds < rangeEndMs
      ) {
        results.push(
          buildExpandedFromItem(
            override,
            overrideStartZdt,
            overrideEndInstant,
            overrideDur,
            `${item.id}:${override.occurrenceKey ?? override.id}`,
            item.id,
            override.occurrenceKey ?? null,
            true,
            true
          )
        );
      }
    }
  }

  return results.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
}

/**
 * Builds an RFC 5545 RRULE string from clean UI recurrence options.
 */
export function buildRRuleString(options: BuildRRuleOptions): string {
  const parts: string[] = [`FREQ=${options.freq}`];

  if (options.interval && options.interval > 1) {
    parts.push(`INTERVAL=${Math.floor(options.interval)}`);
  }

  if (options.weekdaysOnly) {
    parts.push('BYDAY=MO,TU,WE,TH,FR');
  } else if (options.byDay && options.byDay.length > 0) {
    parts.push(`BYDAY=${options.byDay.join(',')}`);
  }

  if (options.byMonthDay && options.byMonthDay.length > 0) {
    parts.push(`BYMONTHDAY=${options.byMonthDay.join(',')}`);
  }

  if (options.count && options.count > 0) {
    parts.push(`COUNT=${Math.floor(options.count)}`);
  } else if (options.untilIso) {
    const instant = Temporal.Instant.from(options.untilIso);
    const utc = instant.toZonedDateTimeISO('UTC');
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${utc.year}${pad(utc.month)}${pad(utc.day)}T${pad(utc.hour)}${pad(utc.minute)}${pad(utc.second)}Z`;
    parts.push(`UNTIL=${stamp}`);
  }

  return parts.join(';');
}

const WEEKDAY_NAMES: Record<string, string> = {
  MO: 'Mon',
  TU: 'Tue',
  WE: 'Wed',
  TH: 'Thu',
  FR: 'Fri',
  SA: 'Sat',
  SU: 'Sun',
};

/**
 * Returns a concise editorial label for an RRULE string (e.g., "Every weekday", "Mon, Wed, Fri").
 */
export function describeRRule(
  rrule: string,
  dtstartLocal?: string | null,
  timezone = 'UTC'
): string {
  const normalized = normalizeRRuleString(rrule);
  const tokens = new Map<string, string>();
  for (const part of normalized.split(';')) {
    const [k, v] = part.split('=');
    if (k && v) tokens.set(k.toUpperCase(), v.toUpperCase());
  }

  const freq = tokens.get('FREQ');
  const interval = Number(tokens.get('INTERVAL') ?? '1');
  const byDay = tokens.get('BYDAY');

  if (freq === 'WEEKLY' && interval === 1 && byDay === 'MO,TU,WE,TH,FR') {
    return 'Every weekday';
  }
  if (freq === 'WEEKLY' && interval === 1 && byDay === 'SA,SU') {
    return 'Weekends';
  }
  if (freq === 'WEEKLY' && interval === 1 && byDay) {
    const days = byDay
      .split(',')
      .map((d) => WEEKDAY_NAMES[d] ?? d)
      .join(', ');
    return days;
  }
  if (freq === 'DAILY' && interval === 1 && !byDay) {
    return 'Every day';
  }
  if (freq === 'MONTHLY' && interval === 1 && !tokens.get('BYMONTHDAY')) {
    return 'Every month';
  }

  try {
    const anchor = dtstartLocal
      ? Temporal.PlainDateTime.from(dtstartLocal.replace(' ', 'T')).toZonedDateTime(timezone)
      : Temporal.Now.zonedDateTimeISO(timezone);
    const rule = new RRuleTemporal({
      rruleString: normalized,
      dtstart: anchor,
      tzid: timezone,
      temporal: Temporal,
    });
    return toText(rule, 'en', { includeDtstart: false, excludeTzAbbreviation: true });
  } catch {
    return normalized;
  }
}

function formatUntilUtc(instant: Temporal.Instant): string {
  const utc = instant.toZonedDateTimeISO('UTC');
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${utc.year}${pad(utc.month)}${pad(utc.day)}T${pad(utc.hour)}${pad(utc.minute)}${pad(utc.second)}Z`;
}

function setRRuleUntil(rrule: string, untilInstant: Temporal.Instant): string {
  const parts = normalizeRRuleString(rrule)
    .split(';')
    .filter((p) => p && !/^UNTIL=/i.test(p) && !/^COUNT=/i.test(p));
  parts.push(`UNTIL=${formatUntilUtc(untilInstant)}`);
  return parts.join(';');
}

/**
 * Computes mutation payloads for editing a single occurrence ("this_only"),
 * splitting from this occurrence onward ("this_and_future"), or editing the series ("all").
 */
export function splitSeriesHelper(params: SplitSeriesParams): SplitSeriesResult {
  const { master, occurrenceKey, occurrenceStartAt, patch, mode } = params;

  if (mode === 'all') {
    return {
      mode: 'all',
      masterUpdate: {
        id: master.id,
        ...patch,
      },
    };
  }

  if (mode === 'this_only') {
    const tzid = patch.timezone ?? master.timezone ?? 'UTC';
    const occInstant = Temporal.Instant.from(occurrenceStartAt);
    const occZdt = occInstant.toZonedDateTimeISO(tzid);
    const duration = patch.durationMinutes ?? master.durationMinutes ?? 60;
    const startAt = patch.startAt ?? occInstant.toString();
    const endAt =
      patch.endAt ??
      Temporal.Instant.from(startAt).add({ minutes: duration }).toString();

    return {
      mode: 'this_only',
      exceptionInsert: {
        ...master,
        ...patch,
        rrule: null,
        seriesId: master.id,
        occurrenceKey,
        isException: true,
        isCancelled: patch.isCancelled ?? false,
        timezone: tzid,
        dtstartLocal:
          patch.dtstartLocal ?? occZdt.toPlainDateTime().toString().slice(0, 19),
        startAt,
        endAt,
        durationMinutes: duration,
      },
    };
  }

  // this_and_future: terminate master 1 second before split instant, create new series
  const splitInstant = Temporal.Instant.from(occurrenceStartAt);
  const previousMasterUntil = splitInstant.subtract({ seconds: 1 });
  const updatedMasterRRule = master.rrule
    ? setRRuleUntil(master.rrule, previousMasterUntil)
    : '';
  const tzid = patch.timezone ?? master.timezone ?? 'UTC';
  const newStartInstant = patch.startAt
    ? Temporal.Instant.from(patch.startAt)
    : splitInstant;
  const newStartZdt = newStartInstant.toZonedDateTimeISO(tzid);
  const duration = patch.durationMinutes ?? master.durationMinutes ?? 60;
  const newEndInstant = patch.endAt
    ? Temporal.Instant.from(patch.endAt)
    : newStartInstant.add({ minutes: duration });

  const newSeriesInsert: Omit<ScheduledItem, 'id'> = {
    title: patch.title ?? master.title,
    notes: patch.notes !== undefined ? patch.notes : master.notes,
    completed: patch.completed ?? false,
    completedAt: patch.completedAt ?? null,
    startAt: newStartInstant.toString(),
    endAt: newEndInstant.toString(),
    dtstartLocal:
      patch.dtstartLocal ?? newStartZdt.toPlainDateTime().toString().slice(0, 19),
    timezone: tzid,
    durationMinutes: duration,
    rrule: patch.rrule !== undefined ? patch.rrule : master.rrule,
    seriesId: null,
    occurrenceKey: null,
    isException: false,
    isCancelled: false,
    isAllDay: patch.isAllDay ?? master.isAllDay ?? false,
    energyLevel: patch.energyLevel ?? master.energyLevel ?? 0,
    energyPointsOverride:
      patch.energyPointsOverride !== undefined
        ? patch.energyPointsOverride
        : master.energyPointsOverride,
    iconKey: patch.iconKey !== undefined ? patch.iconKey : master.iconKey,
    colorToken: patch.colorToken ?? master.colorToken ?? 'sky',
    notificationOffsets:
      patch.notificationOffsets ?? master.notificationOffsets ?? [],
    subtasks: patch.subtasks ?? master.subtasks ?? [],
  };

  return {
    mode: 'this_and_future',
    masterUpdate: {
      id: master.id,
      rrule: updatedMasterRRule,
    },
    newSeriesInsert,
  };
}
