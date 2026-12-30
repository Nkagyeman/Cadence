import { Temporal } from 'temporal-polyfill';
import { buildRRuleString, describeRRule, type WeekdayToken } from './recurrence.js';
import type { CategoryColorToken, EnergyLevel } from './types.js';

export type MatchedTokenKind =
  | 'time'
  | 'duration'
  | 'date'
  | 'recurrence'
  | 'energy'
  | 'alert'
  | 'all_day';

export interface MatchedQuickToken {
  kind: MatchedTokenKind;
  raw: string;
  label: string;
}

export interface QuickAddHistoryItem {
  title: string;
  iconKey?: string | null;
  colorToken?: CategoryColorToken;
  durationMinutes?: number;
  energyLevel?: EnergyLevel;
  notificationOffsets?: number[];
}

export interface ParseQuickAddOptions {
  baseDate: string; // YYYY-MM-DD anchor for relative phrases ("in two days", "new years")
  defaultDate?: string; // Fallback YYYY-MM-DD when no date phrase is given (defaults to baseDate)
  timezone: string;
  recentItems?: QuickAddHistoryItem[];
}

export interface ParsedQuickAdd {
  cleanTitle: string;
  date: string | null;
  startTime: number | null;
  endTime: number | null;
  durationMinutes: number | null;
  isAllDay: boolean;
  rrule: string | null;
  energyLevel: EnergyLevel | null;
  notificationOffsets: number[];
  colorToken: CategoryColorToken;
  iconKey: string;
  matchedTokens: MatchedQuickToken[];
}

const WEEKDAY_MAP: Record<string, { token: WeekdayToken; isoDay: number }> = {
  mon: { token: 'MO', isoDay: 1 },
  monday: { token: 'MO', isoDay: 1 },
  tue: { token: 'TU', isoDay: 2 },
  tues: { token: 'TU', isoDay: 2 },
  tuesday: { token: 'TU', isoDay: 2 },
  wed: { token: 'WE', isoDay: 3 },
  wednesday: { token: 'WE', isoDay: 3 },
  thu: { token: 'TH', isoDay: 4 },
  thur: { token: 'TH', isoDay: 4 },
  thurs: { token: 'TH', isoDay: 4 },
  thursday: { token: 'TH', isoDay: 4 },
  fri: { token: 'FR', isoDay: 5 },
  friday: { token: 'FR', isoDay: 5 },
  sat: { token: 'SA', isoDay: 6 },
  saturday: { token: 'SA', isoDay: 6 },
  sun: { token: 'SU', isoDay: 7 },
  sunday: { token: 'SU', isoDay: 7 },
};

const KEYWORD_VISUALS: Array<{
  pattern: RegExp;
  colorToken: CategoryColorToken;
  iconKey: string;
}> = [
  {
    pattern: /\b(urgent|deadline|exam|interview|critical|emergency|finals)\b/i,
    colorToken: 'coral',
    iconKey: 'flame',
  },
  {
    pattern: /\b(workout|gym|run|running|football|soccer|fitness|lift|cardio|yoga|swim|train)\b/i,
    colorToken: 'mint',
    iconKey: 'dumbbell',
  },
  {
    pattern: /\b(water|hydrate|hydration)\b/i,
    colorToken: 'mint',
    iconKey: 'droplet',
  },
  {
    pattern: /\b(walk|hike|park|nature|stretch)\b/i,
    colorToken: 'mint',
    iconKey: 'leaf',
  },
  {
    pattern: /\b(code|coding|build|deploy|bug|fix|api|debug|backend|frontend|pr|ship)\b/i,
    colorToken: 'indigo',
    iconKey: 'code',
  },
  {
    pattern: /\b(deep\s*work|focus|architecture|strategy|research|plan|planning)\b/i,
    colorToken: 'indigo',
    iconKey: 'brain',
  },
  {
    pattern: /\b(study|german|french|spanish|read|reading|book|course|lecture|homework|revise|flashcards)\b/i,
    colorToken: 'lavender',
    iconKey: 'book-open',
  },
  {
    pattern: /\b(write|writing|journal|essay|notes|draft|blog)\b/i,
    colorToken: 'lavender',
    iconKey: 'pen-line',
  },
  {
    pattern: /\b(music|podcast|spotify|listen|audio)\b/i,
    colorToken: 'lavender',
    iconKey: 'headphones',
  },
  {
    pattern: /\b(coffee|tea|espresso|cafe)\b/i,
    colorToken: 'amber',
    iconKey: 'coffee',
  },
  {
    pattern: /\b(lunch|dinner|breakfast|brunch|meal|cook|eat)\b/i,
    colorToken: 'amber',
    iconKey: 'utensils',
  },
  {
    pattern: /\b(shop|shopping|groceries|grocery|buy|market)\b/i,
    colorToken: 'amber',
    iconKey: 'shopping-bag',
  },
  {
    pattern: /\b(drive|commute|car|uber|train|flight|airport)\b/i,
    colorToken: 'amber',
    iconKey: 'car',
  },
  {
    pattern: /\b(errand|errands|pay|bill|bills|budget|bank|tax|admin|dentist|doctor)\b/i,
    colorToken: 'amber',
    iconKey: 'briefcase',
  },
  {
    pattern: /\b(sleep|nap|rest|bed|bedtime)\b/i,
    colorToken: 'sky',
    iconKey: 'moon',
  },
  {
    pattern: /\b(mail|email|inbox|reply|follow-up|followup)\b/i,
    colorToken: 'sky',
    iconKey: 'mail',
  },
  {
    pattern: /\b(meeting|sync|call|standup|1:1|team|client)\b/i,
    colorToken: 'sky',
    iconKey: 'users',
  },
];

function predictVisuals(text: string): {
  colorToken: CategoryColorToken;
  iconKey: string;
} {
  for (const rule of KEYWORD_VISUALS) {
    if (rule.pattern.test(text)) {
      return { colorToken: rule.colorToken, iconKey: rule.iconKey };
    }
  }
  return { colorToken: 'sky', iconKey: 'check-square' };
}

function addDaysPlain(dateStr: string, days: number): string {
  try {
    return Temporal.PlainDate.from(dateStr).add({ days }).toString();
  } catch {
    return dateStr;
  }
}

function addMonthsPlain(dateStr: string, months: number): string {
  try {
    return Temporal.PlainDate.from(dateStr).add({ months }).toString();
  } catch {
    return dateStr;
  }
}

function addYearsPlain(dateStr: string, years: number): string {
  try {
    return Temporal.PlainDate.from(dateStr).add({ years }).toString();
  } catch {
    return dateStr;
  }
}

const WORD_NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  couple: 2,
  few: 3,
};

function parseQuantity(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase();
  if (/^\d+$/.test(cleaned)) {
    const n = Number(cleaned);
    return n >= 0 && n <= 3650 ? n : null;
  }
  return WORD_NUMBERS[cleaned] ?? null;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function resolveMonthDayDate(
  baseDate: string,
  month: number,
  day: number,
  explicitYear?: number
): string | null {
  try {
    const base = Temporal.PlainDate.from(baseDate);
    const startYear = explicitYear ?? base.year;
    let candidate = Temporal.PlainDate.from({ year: startYear, month, day });
    if (!explicitYear && Temporal.PlainDate.compare(candidate, base) < 0) {
      candidate = Temporal.PlainDate.from({ year: startYear + 1, month, day });
    }
    return candidate.toString();
  } catch {
    return null;
  }
}

function resolveOrdinalDayOfMonth(baseDate: string, day: number): string | null {
  if (day < 1 || day > 31) return null;
  try {
    const base = Temporal.PlainDate.from(baseDate);
    for (let offset = 0; offset <= 12; offset += 1) {
      const mDate = base.add({ months: offset });
      if (day <= mDate.daysInMonth) {
        const candidate = mDate.with({ day });
        if (Temporal.PlainDate.compare(candidate, base) >= 0) {
          return candidate.toString();
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

function computeThanksgiving(year: number): Temporal.PlainDate {
  const nov1 = Temporal.PlainDate.from({ year, month: 11, day: 1 });
  const offsetToThu = (4 - nov1.dayOfWeek + 7) % 7;
  return nov1.add({ days: offsetToThu + 21 });
}

function resolveHolidayDate(
  baseDate: string,
  holidayRaw: string,
  explicitYear?: number
): string | null {
  const norm = holidayRaw.toLowerCase().replace(/['’.]/g, '').replace(/\s+/g, ' ').trim();
  if (norm === 'nye' || norm.includes('new year') && norm.includes('eve')) {
    return resolveMonthDayDate(baseDate, 12, 31, explicitYear);
  }
  if (norm.includes('new year')) {
    return resolveMonthDayDate(baseDate, 1, 1, explicitYear);
  }
  if ((norm.includes('christmas') || norm.includes('xmas')) && norm.includes('eve')) {
    return resolveMonthDayDate(baseDate, 12, 24, explicitYear);
  }
  if (norm.includes('christmas') || norm.includes('xmas')) {
    return resolveMonthDayDate(baseDate, 12, 25, explicitYear);
  }
  if (norm === 'boxing day') {
    return resolveMonthDayDate(baseDate, 12, 26, explicitYear);
  }
  if (norm.includes('valentine')) {
    return resolveMonthDayDate(baseDate, 2, 14, explicitYear);
  }
  if (norm.includes('patrick')) {
    return resolveMonthDayDate(baseDate, 3, 17, explicitYear);
  }
  if (norm === 'halloween') {
    return resolveMonthDayDate(baseDate, 10, 31, explicitYear);
  }
  if (norm.includes('july') || norm === 'independence day') {
    return resolveMonthDayDate(baseDate, 7, 4, explicitYear);
  }
  if (norm === 'thanksgiving') {
    try {
      const base = Temporal.PlainDate.from(baseDate);
      const y = explicitYear ?? base.year;
      let t = computeThanksgiving(y);
      if (!explicitYear && Temporal.PlainDate.compare(t, base) < 0) {
        t = computeThanksgiving(y + 1);
      }
      return t.toString();
    } catch {
      return null;
    }
  }
  return null;
}

function resolveWeekdayDate(
  baseDate: string,
  targetIsoDay: number,
  forceNextWeek: boolean
): string {
  try {
    const base = Temporal.PlainDate.from(baseDate);
    let diff = targetIsoDay - base.dayOfWeek;
    if (diff < 0 || (diff === 0 && forceNextWeek)) {
      diff += 7;
    } else if (forceNextWeek && diff < 7) {
      diff += 7;
    }
    return base.add({ days: diff }).toString();
  } catch {
    return baseDate;
  }
}

function to24hMinutes(hour: number, minute: number, meridiem?: string): number {
  let h = hour;
  if (meridiem) {
    const m = meridiem.toLowerCase();
    if (m === 'pm' && h < 12) h += 12;
    if (m === 'am' && h === 12) h = 0;
  }
  return Math.max(0, Math.min(1439, h * 60 + minute));
}

function formatMin24(min: number): string {
  const hh = String(Math.floor(min / 60)).padStart(2, '0');
  const mm = String(min % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function stripSpan(str: string, match: RegExpMatchArray): string {
  const idx = match.index ?? 0;
  return `${str.slice(0, idx)} ${str.slice(idx + match[0].length)}`;
}

/**
 * Deterministic natural-language quick-add parser.
 * Extracts time ranges, times, durations, dates, recurrences, energy levels (-3..+2),
 * alert offsets, and predicted visual icons/colors without network calls.
 */
export function parseQuickAdd(
  input: string,
  options: ParseQuickAddOptions
): ParsedQuickAdd {
  const { baseDate } = options;
  let working = input;
  const matchedTokens: MatchedQuickToken[] = [];

  let startTime: number | null = null;
  let endTime: number | null = null;
  let durationMinutes: number | null = null;
  let date: string | null = null;
  let isAllDay = false;
  let rrule: string | null = null;
  let energyLevel: EnergyLevel | null = null;
  const alertSet = new Set<number>();

  // 1. Alert offsets first (so `remind 10m` isn't mistaken for block duration)
  const atStartMatch = working.match(/\b(?:at\s+start|at\s+time)\b/i);
  if (atStartMatch) {
    alertSet.add(0);
    matchedTokens.push({ kind: 'alert', raw: atStartMatch[0], label: 'At start' });
    working = stripSpan(working, atStartMatch);
  }

  const alertRegex =
    /\b(?:remind(?:er)?|alert|notify)\s+(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)(?:\s+before)?\b/gi;
  let alertMatch: RegExpExecArray | null;
  const alertMatches: RegExpExecArray[] = [];
  while ((alertMatch = alertRegex.exec(working)) !== null) {
    alertMatches.push(alertMatch);
  }
  for (let i = alertMatches.length - 1; i >= 0; i -= 1) {
    const m = alertMatches[i];
    const num = Number(m[1]);
    const isHour = /^h/i.test(m[2]);
    const mins = Math.round(isHour ? num * 60 : num);
    if (mins >= 0 && mins <= 1440) {
      alertSet.add(mins);
      matchedTokens.push({
        kind: 'alert',
        raw: m[0],
        label: mins === 0 ? 'At start' : `${mins}m alert`,
      });
      working = stripSpan(working, m);
    }
  }

  // 2. Time ranges (supports 24h, 12h, mixed colons like `12:30-2:30` / `12:30-2pm` / `from 6 to 7`)
  const rangeRegex =
    /(?:^|\s)(?:(from|at)\s+|@\s*)?([01]?\d|2[0-3])(?::([0-5]\d))?\s*(am|pm)?\s*(?:-|–|\bto\b)\s*([01]?\d|2[0-3])(?::([0-5]\d))?\s*(am|pm)?(?=\s|$|[,.])/i;
  const rangeMatch = working.match(rangeRegex);
  if (rangeMatch) {
    const leadKw = rangeMatch[1];
    const startHourStr = rangeMatch[2];
    const startMinStr = rangeMatch[3];
    const startMer = rangeMatch[4]?.toLowerCase();
    const endHourStr = rangeMatch[5];
    const endMinStr = rangeMatch[6];
    const endMer = rangeMatch[7]?.toLowerCase();

    const looksLikeTimeRange = Boolean(
      startMinStr ||
        endMinStr ||
        startMer ||
        endMer ||
        (leadKw && leadKw.toLowerCase() === 'from')
    );

    if (looksLikeTimeRange) {
      const startH = Number(startHourStr);
      const startM = Number(startMinStr ?? '0');
      const endH = Number(endHourStr);
      const endM = Number(endMinStr ?? '0');

      let s: number;
      let e: number;

      if (startMer || endMer) {
        const effStartMer = startMer ?? endMer;
        const effEndMer =
          endMer ??
          (startMer === 'pm' && endH >= 1 && endH <= 11 && endH <= startH ? 'pm' : startMer);
        s = to24hMinutes(startH, startM, effStartMer);
        e = to24hMinutes(endH, endM, effEndMer);
        if (s > e && !startMer && endMer) {
          // e.g. `11-1pm` -> 11am to 1pm
          s = to24hMinutes(startH, startM, 'am');
        }
        if (e <= s && endH >= 1 && endH <= 11 && !endMer) {
          const pmEnd = to24hMinutes(endH, endM, 'pm');
          if (pmEnd > s) e = pmEnd;
        }
      } else {
        s = startH * 60 + startM;
        e = endH * 60 + endM;
        // Ambiguous 12-hour-like end such as `12:30-2:30` or `11:00-1:30` -> infer PM
        if (
          e <= s &&
          endH >= 1 &&
          endH <= 11 &&
          !endHourStr.startsWith('0') &&
          e + 12 * 60 > s &&
          e + 12 * 60 - s <= 12 * 60
        ) {
          e += 12 * 60;
        }
      }

      startTime = s;
      endTime = e >= 1440 ? e % 1440 : e;
      if (e > s) {
        durationMinutes = Math.min(720, e - s);
      } else if (24 * 60 - s + e <= 12 * 60) {
        // Overnight block like `23:00-01:00`
        durationMinutes = Math.min(720, 24 * 60 - s + e);
      }

      matchedTokens.push({
        kind: 'time',
        raw: rangeMatch[0].trim(),
        label: `${formatMin24(startTime)}–${formatMin24(endTime)}`,
      });
      working = stripSpan(working, rangeMatch);
    }
  }

  // 3. Single time tokens (noon, midnight, 12h, 24h)
  if (startTime === null) {
    const noonMatch = working.match(/(?:^|\s)(?:at\s+)?\b(noon|midnight)\b/i);
    if (noonMatch) {
      startTime = noonMatch[1].toLowerCase() === 'noon' ? 12 * 60 : 0;
      matchedTokens.push({
        kind: 'time',
        raw: noonMatch[0].trim(),
        label: formatMin24(startTime),
      });
      working = stripSpan(working, noonMatch);
    }
  }

  if (startTime === null) {
    const time12Match = working.match(
      /(?:^|\s)(?:at\s+|@\s*)?(1[0-2]|[1-9])(?::([0-5]\d))?\s*(am|pm)(?=\s|$|[,.])/i
    );
    if (time12Match) {
      startTime = to24hMinutes(
        Number(time12Match[1]),
        Number(time12Match[2] ?? '0'),
        time12Match[3]
      );
      matchedTokens.push({
        kind: 'time',
        raw: time12Match[0].trim(),
        label: formatMin24(startTime),
      });
      working = stripSpan(working, time12Match);
    }
  }

  if (startTime === null) {
    const time24Match = working.match(
      /(?:^|\s)(?:at\s+|@\s*)?([01]?\d|2[0-3]):([0-5]\d)(?=\s|$|[,.])/i
    );
    if (time24Match) {
      startTime = Number(time24Match[1]) * 60 + Number(time24Match[2]);
      matchedTokens.push({
        kind: 'time',
        raw: time24Match[0].trim(),
        label: formatMin24(startTime),
      });
      working = stripSpan(working, time24Match);
    }
  }

  // 4. Durations (compound `1h 30m`, then decimal/simple `1.5h`, `45m`)
  const compoundDur = working.match(
    /\b(\d+)\s*(?:h|hr|hrs|hour|hours)\s*(\d+)\s*(?:m|min|mins|minute|minutes)\b/i
  );
  if (compoundDur) {
    const mins = Number(compoundDur[1]) * 60 + Number(compoundDur[2]);
    if (mins > 0 && mins <= 1440) {
      durationMinutes = durationMinutes ?? mins;
      matchedTokens.push({
        kind: 'duration',
        raw: compoundDur[0],
        label: `${mins}m`,
      });
      working = stripSpan(working, compoundDur);
    }
  } else {
    const hourDur = working.match(/\b(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours)\b/i);
    if (hourDur) {
      const mins = Math.round(Number(hourDur[1]) * 60);
      if (mins > 0 && mins <= 1440) {
        durationMinutes = durationMinutes ?? mins;
        matchedTokens.push({
          kind: 'duration',
          raw: hourDur[0],
          label: `${mins}m`,
        });
        working = stripSpan(working, hourDur);
      }
    } else {
      const minDur = working.match(/\b(\d+)\s*(m|min|mins|minute|minutes)\b/i);
      if (minDur) {
        const mins = Number(minDur[1]);
        if (mins > 0 && mins <= 1440) {
          durationMinutes = durationMinutes ?? mins;
          matchedTokens.push({
            kind: 'duration',
            raw: minDur[0],
            label: `${mins}m`,
          });
          working = stripSpan(working, minDur);
        }
      }
    }
  }

  if (startTime !== null && endTime === null && durationMinutes !== null) {
    endTime = (startTime + durationMinutes) % 1440;
  }

  // 5. Recurrence (before bare weekday parsing so `every mon wed fri` wins)
  const everyDaysMatch = working.match(
    /\bevery\s+((?:(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)(?:\s*(?:,|and)?\s*))+)\b/i
  );
  if (everyDaysMatch) {
    const tokens = everyDaysMatch[1]
      .toLowerCase()
      .split(/[\s,]+|and/i)
      .map((s) => s.trim())
      .filter(Boolean);
    const byDay: WeekdayToken[] = [];
    for (const t of tokens) {
      const entry = WEEKDAY_MAP[t];
      if (entry && !byDay.includes(entry.token)) {
        byDay.push(entry.token);
      }
    }
    if (byDay.length > 0) {
      rrule = buildRRuleString({ freq: 'WEEKLY', byDay });
      matchedTokens.push({
        kind: 'recurrence',
        raw: everyDaysMatch[0],
        label: describeRRule(rrule),
      });
      working = stripSpan(working, everyDaysMatch);
    }
  }

  if (!rrule) {
    const recPatterns: Array<{ re: RegExp; build: () => string }> = [
      {
        re: /\b(?:every\s+weekday|weekdays)\b/i,
        build: () => buildRRuleString({ freq: 'WEEKLY', weekdaysOnly: true }),
      },
      {
        re: /\b(?:every\s+weekend|weekends)\b/i,
        build: () => buildRRuleString({ freq: 'WEEKLY', byDay: ['SA', 'SU'] }),
      },
      {
        re: /\b(?:every\s+day|daily)\b/i,
        build: () => buildRRuleString({ freq: 'DAILY' }),
      },
      {
        re: /\bweekly\b/i,
        build: () => buildRRuleString({ freq: 'WEEKLY' }),
      },
      {
        re: /\bmonthly\b/i,
        build: () => buildRRuleString({ freq: 'MONTHLY' }),
      },
    ];
    for (const p of recPatterns) {
      const m = working.match(p.re);
      if (m) {
        rrule = p.build();
        matchedTokens.push({
          kind: 'recurrence',
          raw: m[0],
          label: describeRRule(rrule),
        });
        working = stripSpan(working, m);
        break;
      }
    }
  }

  // 6. All-Day & Date tokens
  const allDayMatch = working.match(/\ball[- ]day\b/i);
  if (allDayMatch) {
    isAllDay = true;
    matchedTokens.push({ kind: 'all_day', raw: allDayMatch[0], label: 'All-day' });
    working = stripSpan(working, allDayMatch);
  }

  let explicitDateMatched = false;
  let inferredPartOfDayMinutes: number | null = null;

  const setMatchedDate = (resolved: string, m: RegExpMatchArray, label?: string) => {
    date = resolved;
    explicitDateMatched = true;
    matchedTokens.push({
      kind: 'date',
      raw: m[0].trim(),
      label: label ?? resolved,
    });
    working = stripSpan(working, m);
  };

  // 6a. Named holidays / calendar milestones (`on new years`, `new years eve`, `christmas`, etc.)
  const holidayMatch = working.match(
    /(?:^|\s)(?:(?:on|for|by|at|starting|next|this)\s+)?(new\s+year(?:'?s|s)?(?:\s+eve|\s+day)?|nye|christmas(?:\s+eve|\s+day)?|xmas(?:\s+eve|\s+day)?|boxing\s+day|valentine(?:'?s|s)?(?:\s+day)?|st\.?\s*patrick(?:'?s|s)?(?:\s+day)?|halloween|(?:the\s+)?(?:4th|fourth)\s+of\s+july|independence\s+day|thanksgiving)(?:\s+(20\d{2}))?(?=\s|$|[,.])/i
  );
  if (holidayMatch) {
    const resolved = resolveHolidayDate(
      baseDate,
      holidayMatch[1],
      holidayMatch[2] ? Number(holidayMatch[2]) : undefined
    );
    if (resolved) {
      setMatchedDate(resolved, holidayMatch);
    }
  }

  // 6b. ISO dates (`2027-01-15`)
  if (!date) {
    const isoMatch = working.match(
      /(?:^|\s)(?:(?:on|for|by|starting)\s+)?(20\d{2}-[01]\d-[0-3]\d)(?=\s|$|[,.])/i
    );
    if (isoMatch) {
      try {
        const verified = Temporal.PlainDate.from(isoMatch[1]).toString();
        setMatchedDate(verified, isoMatch);
      } catch {
        // Ignore invalid calendar date
      }
    }
  }

  // 6c. Month + Day (`Jan 1`, `on January 5th`, `Feb 14, 2027`)
  if (!date) {
    const monthDayMatch = working.match(
      /(?:^|\s)(?:(?:on|for|by|starting|next|this)\s+)?(?:the\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?(?=\s|$|[,.])/i
    );
    if (monthDayMatch) {
      const mNum = MONTH_MAP[monthDayMatch[1].toLowerCase()];
      const dNum = Number(monthDayMatch[2]);
      const yNum = monthDayMatch[3] ? Number(monthDayMatch[3]) : undefined;
      if (mNum) {
        const resolved = resolveMonthDayDate(baseDate, mNum, dNum, yNum);
        if (resolved) setMatchedDate(resolved, monthDayMatch);
      }
    }
  }

  // 6d. Day + Month (`1st of Jan`, `15 Jan`, `on the 3rd of Feb`)
  if (!date) {
    const dayMonthMatch = working.match(
      /(?:^|\s)(?:(?:on|for|by|starting)\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?(?:\s+of)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:,?\s+(20\d{2}))?(?=\s|$|[,.])/i
    );
    if (dayMonthMatch) {
      const dNum = Number(dayMonthMatch[1]);
      const mNum = MONTH_MAP[dayMonthMatch[2].toLowerCase()];
      const yNum = dayMonthMatch[3] ? Number(dayMonthMatch[3]) : undefined;
      if (mNum) {
        const resolved = resolveMonthDayDate(baseDate, mNum, dNum, yNum);
        if (resolved) setMatchedDate(resolved, dayMonthMatch);
      }
    }
  }

  // 6e. Slash dates (`on 1/15`, `1/15/2027`)
  if (!date) {
    const fullSlashMatch = working.match(
      /(?:^|\s)(?:(?:on|for|by|starting)\s+)?(\d{1,2})\/(\d{1,2})\/(20\d{2})(?=\s|$|[,.])/i
    );
    if (fullSlashMatch) {
      const p1 = Number(fullSlashMatch[1]);
      const p2 = Number(fullSlashMatch[2]);
      const yNum = Number(fullSlashMatch[3]);
      const month = p1 > 12 ? p2 : p1;
      const day = p1 > 12 ? p1 : p2;
      const resolved = resolveMonthDayDate(baseDate, month, day, yNum);
      if (resolved) setMatchedDate(resolved, fullSlashMatch);
    } else {
      const shortSlashMatch = working.match(
        /(?:^|\s)(?:on|for|by|starting)\s+(\d{1,2})\/(\d{1,2})(?=\s|$|[,.])/i
      );
      if (shortSlashMatch) {
        const p1 = Number(shortSlashMatch[1]);
        const p2 = Number(shortSlashMatch[2]);
        const month = p1 > 12 ? p2 : p1;
        const day = p1 > 12 ? p1 : p2;
        const resolved = resolveMonthDayDate(baseDate, month, day);
        if (resolved) setMatchedDate(resolved, shortSlashMatch);
      }
    }
  }

  // 6f. Relative offsets (`in two days`, `in 2 weeks`, `two days from now`, `day after tomorrow`, `next week/month`)
  if (!date) {
    const dayAfterMatch = working.match(
      /(?:^|\s)(?:(?:on|for|by)\s+)?(?:the\s+)?day\s+after\s+tomorrow(?=\s|$|[,.])/i
    );
    if (dayAfterMatch) {
      setMatchedDate(addDaysPlain(baseDate, 2), dayAfterMatch);
    }
  }

  const QTY_TOKEN =
    '(?:\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|couple|few)';

  if (!date) {
    const inOffsetRe = new RegExp(
      `(?:^|\\s)(?:(?:on|for|by)\\s+)?in\\s+(?:a\\s+)?(couple\\s+of|few|${QTY_TOKEN})\\s+(day|days|week|weeks|month|months|year|years)(?:\\s+time)?(?=\\s|$|[,.])`,
      'i'
    );
    const inOffsetMatch = working.match(inOffsetRe);
    if (inOffsetMatch) {
      const qtyWord = inOffsetMatch[1].replace(/\s+of$/i, '');
      const qty = parseQuantity(qtyWord);
      const unit = inOffsetMatch[2].toLowerCase();
      if (qty !== null) {
        const resolved = unit.startsWith('day')
          ? addDaysPlain(baseDate, qty)
          : unit.startsWith('week')
            ? addDaysPlain(baseDate, qty * 7)
            : unit.startsWith('month')
              ? addMonthsPlain(baseDate, qty)
              : addYearsPlain(baseDate, qty);
        setMatchedDate(resolved, inOffsetMatch);
      }
    }
  }

  if (!date) {
    const fromNowRe = new RegExp(
      `(?:^|\\s)(?:(?:on|for|by)\\s+)?(${QTY_TOKEN})\\s+(day|days|week|weeks|month|months|year|years)\\s+from\\s+(?:now|today)(?=\\s|$|[,.])`,
      'i'
    );
    const fromNowMatch = working.match(fromNowRe);
    if (fromNowMatch) {
      const qty = parseQuantity(fromNowMatch[1]);
      const unit = fromNowMatch[2].toLowerCase();
      if (qty !== null) {
        const resolved = unit.startsWith('day')
          ? addDaysPlain(baseDate, qty)
          : unit.startsWith('week')
            ? addDaysPlain(baseDate, qty * 7)
            : unit.startsWith('month')
              ? addMonthsPlain(baseDate, qty)
              : addYearsPlain(baseDate, qty);
        setMatchedDate(resolved, fromNowMatch);
      }
    }
  }

  if (!date) {
    const nextPeriodMatch = working.match(
      /(?:^|\s)(?:(?:on|for|by)\s+)?(next\s+week|next\s+month|this\s+weekend|on\s+the\s+weekend|end\s+of\s+(?:the\s+)?week|eow|end\s+of\s+(?:the\s+)?month|eom)(?=\s|$|[,.])/i
    );
    if (nextPeriodMatch) {
      const phrase = nextPeriodMatch[1].toLowerCase();
      let resolved: string | null = null;
      if (phrase === 'next week') {
        resolved = resolveWeekdayDate(baseDate, 1, true);
      } else if (phrase === 'next month') {
        try {
          resolved = Temporal.PlainDate.from(baseDate)
            .add({ months: 1 })
            .with({ day: 1 })
            .toString();
        } catch {
          resolved = null;
        }
      } else if (phrase.includes('weekend')) {
        resolved = resolveWeekdayDate(baseDate, 6, false);
      } else if (phrase === 'eow' || phrase.includes('week')) {
        resolved = resolveWeekdayDate(baseDate, 5, false);
      } else if (phrase === 'eom' || phrase.includes('month')) {
        try {
          const b = Temporal.PlainDate.from(baseDate);
          resolved = b.with({ day: b.daysInMonth }).toString();
        } catch {
          resolved = null;
        }
      }
      if (resolved) setMatchedDate(resolved, nextPeriodMatch);
    }
  }

  // 6g. Today / Tonight / Tomorrow / Weekdays (with optional leading prepositions + part-of-day suffix)
  if (!date) {
    const todayMatch = working.match(
      /(?:^|\s)(?:(?:on|for|by)\s+)?(today|tonight|this\s+morning|this\s+afternoon|this\s+evening)(?=\s|$|[,.])/i
    );
    if (todayMatch) {
      const phrase = todayMatch[1].toLowerCase();
      if (phrase.includes('morning')) inferredPartOfDayMinutes = 9 * 60;
      else if (phrase.includes('afternoon')) inferredPartOfDayMinutes = 14 * 60;
      else if (phrase.includes('evening') || phrase === 'tonight') inferredPartOfDayMinutes = 19 * 60;
      setMatchedDate(baseDate, todayMatch, 'Today');
    } else {
      const tmrwMatch = working.match(
        /(?:^|\s)(?:(?:on|for|by)\s+)?(tomorrow|tmrw|tmw)(?:\s+(morning|afternoon|evening|night))?(?=\s|$|[,.])/i
      );
      if (tmrwMatch) {
        const pod = tmrwMatch[2]?.toLowerCase();
        if (pod === 'morning') inferredPartOfDayMinutes = 9 * 60;
        else if (pod === 'afternoon') inferredPartOfDayMinutes = 14 * 60;
        else if (pod === 'evening' || pod === 'night') inferredPartOfDayMinutes = 19 * 60;
        setMatchedDate(addDaysPlain(baseDate, 1), tmrwMatch, 'Tomorrow');
      } else {
        const weekdayMatch = working.match(
          /(?:^|\s)(?:(?:on|for|by|starting)\s+)?(next\s+|this\s+)?(monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat|sunday|sun)(?:\s+(morning|afternoon|evening|night))?(?=\s|$|[,.])/i
        );
        if (weekdayMatch) {
          const entry = WEEKDAY_MAP[weekdayMatch[2].toLowerCase()];
          if (entry) {
            const isNext = Boolean(
              weekdayMatch[1] && weekdayMatch[1].toLowerCase().trim() === 'next'
            );
            const pod = weekdayMatch[3]?.toLowerCase();
            if (pod === 'morning') inferredPartOfDayMinutes = 9 * 60;
            else if (pod === 'afternoon') inferredPartOfDayMinutes = 14 * 60;
            else if (pod === 'evening' || pod === 'night') inferredPartOfDayMinutes = 19 * 60;
            setMatchedDate(resolveWeekdayDate(baseDate, entry.isoDay, isNext), weekdayMatch);
          }
        }
      }
    }
  }

  // 6h. Ordinal day of month (`on the 15th`, `by the 1st`)
  if (!date) {
    const ordinalMatch = working.match(
      /(?:^|\s)(?:on|for|by)\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)(?=\s|$|[,.])/i
    );
    if (ordinalMatch) {
      const resolved = resolveOrdinalDayOfMonth(baseDate, Number(ordinalMatch[1]));
      if (resolved) setMatchedDate(resolved, ordinalMatch);
    }
  }

  // Strip standalone trailing part-of-day modifier if date already matched (e.g., `Lunch in two days afternoon`)
  if (explicitDateMatched && startTime === null) {
    const podMatch = working.match(/(?:^|\s)(?:in\s+the\s+|this\s+)?(morning|afternoon|evening)(?=\s|$|[,.])/i);
    if (podMatch) {
      const pod = podMatch[1].toLowerCase();
      if (pod === 'morning') inferredPartOfDayMinutes = 9 * 60;
      else if (pod === 'afternoon') inferredPartOfDayMinutes = 14 * 60;
      else if (pod === 'evening') inferredPartOfDayMinutes = 19 * 60;
      working = stripSpan(working, podMatch);
    }
  }

  // 7. Standalone Energy Level (-3..-1, +1..+2, or `energy +1` / `e-2`)
  // Strictly requires whitespace/start boundary before token so hyphenated words
  // (`follow-up`, `re-read`) and plain title numbers (`Phase 2`) are untouched.
  const energyMatch = working.match(
    /(?:^|\s)((?:energy\s*|e\s*)?([+-][123]))(?=\s|$|[,.])/i
  );
  if (energyMatch) {
    const num = Number(energyMatch[2]);
    if (num >= -3 && num <= 2 && num !== 0) {
      energyLevel = num as EnergyLevel;
      matchedTokens.push({
        kind: 'energy',
        raw: energyMatch[0].trim(),
        label: `${num > 0 ? `+${num}` : num} energy`,
      });
      working = stripSpan(working, energyMatch);
    }
  }

  // Clean stray separators and collapse spaces
  const cleanTitle = working
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:-]+|[\s,;:-]+$/g, '')
    .trim();

  // Context-aware default timing when an explicit future/specific date was provided without a clock time
  if (explicitDateMatched && startTime === null && !isAllDay && rrule === null) {
    if (inferredPartOfDayMinutes !== null) {
      startTime = inferredPartOfDayMinutes;
      durationMinutes = durationMinutes ?? 60;
      endTime = (startTime + durationMinutes) % 1440;
    } else if (/\bbreakfast\b/i.test(cleanTitle)) {
      startTime = 8 * 60 + 30;
      durationMinutes = durationMinutes ?? 30;
      endTime = (startTime + durationMinutes) % 1440;
    } else if (/\bbrunch\b/i.test(cleanTitle)) {
      startTime = 10 * 60 + 30;
      durationMinutes = durationMinutes ?? 60;
      endTime = (startTime + durationMinutes) % 1440;
    } else if (/\blunch\b/i.test(cleanTitle)) {
      startTime = 12 * 60 + 30;
      durationMinutes = durationMinutes ?? 60;
      endTime = (startTime + durationMinutes) % 1440;
    } else if (/\b(?:dinner|supper)\b/i.test(cleanTitle)) {
      startTime = 19 * 60;
      durationMinutes = durationMinutes ?? 60;
      endTime = (startTime + durationMinutes) % 1440;
    } else {
      // Dated item with no explicit hour lands as All-Day on that date so it appears on the schedule
      isAllDay = true;
    }
  }

  const fallbackDate = options.defaultDate ?? baseDate;
  if (!date && (startTime !== null || isAllDay || rrule !== null)) {
    date = fallbackDate;
  }

  const visuals = predictVisuals(cleanTitle || input);

  return {
    cleanTitle,
    date,
    startTime,
    endTime,
    durationMinutes,
    isAllDay,
    rrule,
    energyLevel,
    notificationOffsets: Array.from(alertSet).sort((a, b) => a - b),
    colorToken: visuals.colorToken,
    iconKey: visuals.iconKey,
    matchedTokens,
  };
}

/**
 * Returns prefix/substring matches from recent distinct task history for 1-tap reuse.
 */
export function suggestFromHistory(
  query: string,
  recentItems: QuickAddHistoryItem[],
  limit = 4
): QuickAddHistoryItem[] {
  const q = query.trim().toLowerCase();
  if (!q || recentItems.length === 0) return [];

  const seen = new Set<string>();
  const prefixMatches: QuickAddHistoryItem[] = [];
  const substringMatches: QuickAddHistoryItem[] = [];

  for (const item of recentItems) {
    const key = item.title.trim().toLowerCase();
    if (!key || seen.has(key) || key === q) continue;
    seen.add(key);

    if (key.startsWith(q)) {
      prefixMatches.push(item);
    } else if (key.includes(q)) {
      substringMatches.push(item);
    }
  }

  return [...prefixMatches, ...substringMatches].slice(0, limit);
}

const SCHEDULE_SIGNAL_RE =
  /\b(?:today|tonight|tomorrow|tmrw|tmw|new\s+year|nye|christmas|xmas|halloween|thanksgiving|valentine|day\s+after\s+tomorrow|next\s+\w+|this\s+(?:morning|afternoon|evening|weekend)|in\s+\w+\s+(?:day|days|week|weeks|month|months|year|years)|from\s+\d|\d{1,2}(?::\d{2})?\s*(?:am|pm)|(?:[01]?\d|2[0-3]):[0-5]\d|monday|tuesday|wednesday|thursday|friday|saturday|sunday|daily|weekdays|all[- ]day)\b/i;

function splitMultiClauseLine(line: string): string[] {
  const hardParts = line
    .split(/\s*;\s*|\.\s+(?=[A-Za-z0-9])/)
    .map((s) => s.trim())
    .filter(Boolean);

  const out: string[] = [];
  for (const part of hardParts) {
    // Capture delimiters so unsplit items keep original punctuation (`milk, eggs`)
    const tokens = part.split(
      /(\s*,\s*(?:and\s+)?then\s+|\s+(?:and\s+)?then\s+|\s*,\s+(?:and\s+)?|\s+and\s+)/i
    );
    if (tokens.length <= 1) {
      out.push(part);
      continue;
    }

    let acc = tokens[0];
    for (let i = 1; i < tokens.length; i += 2) {
      const sep = tokens[i] ?? '';
      const next = (tokens[i + 1] ?? '').trim();
      if (!next) continue;

      const isThenSep = /\bthen\b/i.test(sep);
      const bothScheduled =
        SCHEDULE_SIGNAL_RE.test(acc) && SCHEDULE_SIGNAL_RE.test(next);
      const shouldSplit =
        bothScheduled || (isThenSep && acc.trim().length > 0 && next.length > 0);

      if (shouldSplit) {
        if (acc.trim()) out.push(acc.trim());
        acc = next;
      } else {
        acc = `${acc}${sep}${next}`;
      }
    }
    if (acc.trim()) out.push(acc.trim());
  }
  return out;
}

/**
 * Splits a multi-line or multi-clause brain dump into structured quick-add drafts.
 */
export function parseIntakeLines(
  rawText: string,
  options: ParseQuickAddOptions
): ParsedQuickAdd[] {
  const rawLines = rawText
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s*(?:[-*•]|\[\s?[xX]?\s?\]|\d+[.)])\s+/, '')
        .trim()
    )
    .filter(Boolean);

  const lines = rawLines.flatMap(splitMultiClauseLine);

  const drafts: ParsedQuickAdd[] = [];
  for (const line of lines.slice(0, 25)) {
    const parsed = parseQuickAdd(line, options);
    if (parsed.cleanTitle || line) {
      drafts.push({
        ...parsed,
        cleanTitle: parsed.cleanTitle || line,
      });
    }
  }
  return drafts;
}
