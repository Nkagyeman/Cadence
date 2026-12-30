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
  baseDate: string; // YYYY-MM-DD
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

  // 2. Time ranges (24h and 12h)
  const range24Match = working.match(
    /(?:^|\s)(?:at\s+|@\s*)?([01]?\d|2[0-3]):([0-5]\d)\s*[-–]\s*([01]?\d|2[0-3]):([0-5]\d)(?=\s|$|[,.])/i
  );
  if (range24Match) {
    const s = Number(range24Match[1]) * 60 + Number(range24Match[2]);
    const e = Number(range24Match[3]) * 60 + Number(range24Match[4]);
    startTime = s;
    endTime = e;
    if (e > s) {
      durationMinutes = Math.min(720, e - s);
    }
    matchedTokens.push({
      kind: 'time',
      raw: range24Match[0].trim(),
      label: `${formatMin24(s)}–${formatMin24(e)}`,
    });
    working = stripSpan(working, range24Match);
  } else {
    const range12Match = working.match(
      /(?:^|\s)(?:at\s+|@\s*)?(1[0-2]|[1-9])(?::([0-5]\d))?\s*(am|pm)?\s*[-–]\s*(1[0-2]|[1-9])(?::([0-5]\d))?\s*(am|pm)(?=\s|$|[,.])/i
    );
    if (range12Match) {
      const endMer = range12Match[6];
      const startMer = range12Match[3] ?? endMer;
      let s = to24hMinutes(
        Number(range12Match[1]),
        Number(range12Match[2] ?? '0'),
        startMer
      );
      const e = to24hMinutes(
        Number(range12Match[4]),
        Number(range12Match[5] ?? '0'),
        endMer
      );
      if (s > e && !range12Match[3]) {
        // e.g. 11-1pm -> 11am to 1pm
        s = to24hMinutes(
          Number(range12Match[1]),
          Number(range12Match[2] ?? '0'),
          'am'
        );
      }
      startTime = s;
      endTime = e;
      if (e > s) {
        durationMinutes = Math.min(720, e - s);
      }
      matchedTokens.push({
        kind: 'time',
        raw: range12Match[0].trim(),
        label: `${formatMin24(s)}–${formatMin24(e)}`,
      });
      working = stripSpan(working, range12Match);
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

  const todayMatch = working.match(/\btoday\b/i);
  if (todayMatch) {
    date = baseDate;
    matchedTokens.push({ kind: 'date', raw: todayMatch[0], label: 'Today' });
    working = stripSpan(working, todayMatch);
  } else {
    const tmrwMatch = working.match(/\b(tomorrow|tmrw)\b/i);
    if (tmrwMatch) {
      date = addDaysPlain(baseDate, 1);
      matchedTokens.push({ kind: 'date', raw: tmrwMatch[0], label: 'Tomorrow' });
      working = stripSpan(working, tmrwMatch);
    } else {
      const weekdayMatch = working.match(
        /\b(next\s+)?(monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat|sunday|sun)\b/i
      );
      if (weekdayMatch) {
        const entry = WEEKDAY_MAP[weekdayMatch[2].toLowerCase()];
        if (entry) {
          date = resolveWeekdayDate(
            baseDate,
            entry.isoDay,
            Boolean(weekdayMatch[1])
          );
          matchedTokens.push({
            kind: 'date',
            raw: weekdayMatch[0],
            label: date,
          });
          working = stripSpan(working, weekdayMatch);
        }
      }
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

  if (!date && (startTime !== null || isAllDay || rrule !== null)) {
    date = baseDate;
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

/**
 * Splits a multi-line or bulleted brain dump into structured quick-add drafts.
 */
export function parseIntakeLines(
  rawText: string,
  options: ParseQuickAddOptions
): ParsedQuickAdd[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s*(?:[-*•]|\[\s?[xX]?\s?\]|\d+[.)])\s+/, '')
        .trim()
    )
    .filter(Boolean);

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
