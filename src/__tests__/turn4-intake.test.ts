import { describe, expect, it } from 'vitest';
import { handleIntakePost } from '../../api/ai/intake';
import { MAX_AI_DRAFTS, sanitizeAiDrafts } from '../lib/ai/sanitize';
import {
  computeAutoFitPlan,
  findOverdueItems,
  parseIntakeLines,
  parseQuickAdd,
  suggestFromHistory,
} from '../lib/schedule';
import type { Task } from '../types';

describe('Turn 4 Quick-Add Parser & Smart Suggestions', () => {
  const opts = { baseDate: '2026-12-30', timezone: 'UTC' }; // 2026-12-30 is Wednesday

  it('parses 24h & 12h time ranges and computes duration automatically', () => {
    const r1 = parseQuickAdd('Architecture review 14:00-15:30', opts);
    expect(r1.cleanTitle).toBe('Architecture review');
    expect(r1.startTime).toBe(14 * 60);
    expect(r1.endTime).toBe(15 * 60 + 30);
    expect(r1.durationMinutes).toBe(90);

    const r2 = parseQuickAdd('Client sync 2pm-3:15pm', opts);
    expect(r2.cleanTitle).toBe('Client sync');
    expect(r2.startTime).toBe(14 * 60);
    expect(r2.durationMinutes).toBe(75);
    expect(r2.colorToken).toBe('sky');
    expect(r2.iconKey).toBe('users');

    const r3 = parseQuickAdd('Lunch 12:30-2:30', opts);
    expect(r3.cleanTitle).toBe('Lunch');
    expect(r3.startTime).toBe(12 * 60 + 30);
    expect(r3.endTime).toBe(14 * 60 + 30);
    expect(r3.durationMinutes).toBe(120);

    const r4 = parseQuickAdd('Study 11:00-1:30', opts);
    expect(r4.cleanTitle).toBe('Study');
    expect(r4.startTime).toBe(11 * 60);
    expect(r4.endTime).toBe(13 * 60 + 30);
    expect(r4.durationMinutes).toBe(150);

    const r5 = parseQuickAdd('Meet from 6 to 7', opts);
    expect(r5.cleanTitle).toBe('Meet');
    expect(r5.startTime).toBe(6 * 60);
    expect(r5.endTime).toBe(7 * 60);
    expect(r5.durationMinutes).toBe(60);

    const r6 = parseQuickAdd('Focus 12:30pm-2:30', opts);
    expect(r6.cleanTitle).toBe('Focus');
    expect(r6.startTime).toBe(12 * 60 + 30);
    expect(r6.endTime).toBe(14 * 60 + 30);
    expect(r6.durationMinutes).toBe(120);
  });

  it('parses 12h/24h times, compound durations, recurrence, energy, alerts, and dates', () => {
    const parsed = parseQuickAdd(
      'German study 6:30 pm 1h 30m weekdays -2 remind 10m',
      opts
    );
    expect(parsed.cleanTitle).toBe('German study');
    expect(parsed.startTime).toBe(18 * 60 + 30);
    expect(parsed.durationMinutes).toBe(90);
    expect(parsed.rrule).toBe('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR');
    expect(parsed.energyLevel).toBe(-2);
    expect(parsed.notificationOffsets).toEqual([10]);
    expect(parsed.colorToken).toBe('lavender');
    expect(parsed.iconKey).toBe('book-open');

    const mwf = parseQuickAdd('Gym workout every mon wed fri 7am 1h +2', opts);
    expect(mwf.rrule).toBe('FREQ=WEEKLY;BYDAY=MO,WE,FR');
    expect(mwf.energyLevel).toBe(2);
    expect(mwf.colorToken).toBe('mint');
    expect(mwf.iconKey).toBe('dumbbell');

    const tmrw = parseQuickAdd('Offsite retreat all-day tomorrow', opts);
    expect(tmrw.isAllDay).toBe(true);
    expect(tmrw.date).toBe('2026-12-31');
  });

  it('does not misread hyphenated words or plain title numbers as energy deltas', () => {
    const parsed = parseQuickAdd('Follow-up Phase 2 API re-read 10:00 45m', opts);
    expect(parsed.cleanTitle).toBe('Follow-up Phase 2 API re-read');
    expect(parsed.energyLevel).toBeNull();
    expect(parsed.startTime).toBe(10 * 60);
    expect(parsed.durationMinutes).toBe(45);
    expect(parsed.colorToken).toBe('indigo');
    expect(parsed.iconKey).toBe('code');
  });

  it('suggests matching history items (prefix first) and splits multi-line intake dumps', () => {
    const history = [
      { title: 'Review Phase 2 API', durationMinutes: 45 },
      { title: 'German study', durationMinutes: 45, iconKey: 'book-open' },
      { title: 'Deep work sprint', durationMinutes: 90 },
    ];
    const suggestions = suggestFromHistory('ger', history);
    expect(suggestions.map((s) => s.title)).toEqual(['German study']);

    const lines = parseIntakeLines(
      '- German study 18:00 45m -2\n2. Urgent exam prep tomorrow 9am 2h\n• Buy groceries',
      opts
    );
    expect(lines).toHaveLength(3);
    expect(lines[0].cleanTitle).toBe('German study');
    expect(lines[1].colorToken).toBe('coral');
    expect(lines[1].iconKey).toBe('flame');
    expect(lines[2].cleanTitle).toBe('Buy groceries');
    expect(lines[2].colorToken).toBe('amber');
  });

  it('resolves holidays, relative offsets with word numbers, calendar dates, and multi-clause phrases', () => {
    const ny = parseQuickAdd('Lunch 12:30-2:30 on new years', opts);
    expect(ny.cleanTitle).toBe('Lunch');
    expect(ny.date).toBe('2027-01-01');
    expect(ny.startTime).toBe(12 * 60 + 30);
    expect(ny.endTime).toBe(14 * 60 + 30);
    expect(ny.durationMinutes).toBe(120);

    const twoDays = parseQuickAdd('lunch in two days', opts);
    expect(twoDays.cleanTitle).toBe('lunch');
    expect(twoDays.date).toBe('2027-01-01');
    expect(twoDays.startTime).toBe(12 * 60 + 30);
    expect(twoDays.durationMinutes).toBe(60);

    const nye = parseQuickAdd("Dinner on new year's eve", opts);
    expect(nye.cleanTitle).toBe('Dinner');
    expect(nye.date).toBe('2026-12-31');
    expect(nye.startTime).toBe(19 * 60);

    const twoWeeks = parseQuickAdd('Team sync 10:00 in 2 weeks', opts);
    expect(twoWeeks.cleanTitle).toBe('Team sync');
    expect(twoWeeks.date).toBe('2027-01-13');
    expect(twoWeeks.startTime).toBe(10 * 60);

    const calDate = parseQuickAdd('Dentist Jan 15', opts);
    expect(calDate.cleanTitle).toBe('Dentist');
    expect(calDate.date).toBe('2027-01-15');
    expect(calDate.isAllDay).toBe(true);

    const fromNow = parseQuickAdd('Workout 18:00 3 days from now', opts);
    expect(fromNow.cleanTitle).toBe('Workout');
    expect(fromNow.date).toBe('2027-01-02');
    expect(fromNow.startTime).toBe(18 * 60);

    const ordinal = parseQuickAdd('Pay rent on the 1st', opts);
    expect(ordinal.cleanTitle).toBe('Pay rent');
    expect(ordinal.date).toBe('2027-01-01');
    expect(ordinal.isAllDay).toBe(true);

    const clauses = parseIntakeLines(
      'Lunch 12:30-2:30 on new years, and workout at 5pm in two days',
      opts
    );
    expect(clauses).toHaveLength(2);
    expect(clauses[0].cleanTitle).toBe('Lunch');
    expect(clauses[0].date).toBe('2027-01-01');
    expect(clauses[0].durationMinutes).toBe(120);
    expect(clauses[1].cleanTitle).toBe('workout');
    expect(clauses[1].date).toBe('2027-01-01');
    expect(clauses[1].startTime).toBe(17 * 60);

    const unsplit = parseIntakeLines('Meet Alice, Bob at 3pm', opts);
    expect(unsplit).toHaveLength(1);
    expect(unsplit[0].cleanTitle).toBe('Meet Alice, Bob');
  });
});

describe('Turn 4 AI Sanitizer & API Fallback', () => {
  it('clamps bounds, strips invalid rrules/tokens, and caps draft count', () => {
    const raw = [
      {
        title: 'Valid Task',
        date: '2026-12-30',
        startTime: '09:00',
        durationMinutes: 5, // clamps to 15
        energyLevel: -9, // clamps to -3
        colorToken: 'neon-pink', // falls back to sky
        iconKey: 'not-an-icon', // falls back to sparkles
        rrule: 'INVALID_RULE_GARBAGE', // dropped -> null
        notificationOffsets: [-5, 10, 10],
      },
      {
        title: 'Recurring Walk',
        date: '2026-12-30',
        startTime: '12:30',
        durationMinutes: 2000, // clamps to 720
        energyLevel: 99, // clamps to 2
        colorToken: 'mint',
        iconKey: 'utensils',
        rrule: 'FREQ=DAILY',
      },
      ...Array.from({ length: 30 }, (_, i) => ({ title: `Extra ${i}` })),
    ];

    const sanitized = sanitizeAiDrafts(raw, {
      baseDate: '2026-12-30',
      timezone: 'UTC',
    });

    expect(sanitized).toHaveLength(MAX_AI_DRAFTS);
    expect(sanitized[0].durationMinutes).toBe(15);
    expect(sanitized[0].energyLevel).toBe(-3);
    expect(sanitized[0].colorToken).toBe('sky');
    expect(sanitized[0].iconKey).toBe('sparkles');
    expect(sanitized[0].rrule).toBeNull();
    expect(sanitized[0].notificationOffsets).toEqual([0, 10]);

    expect(sanitized[1].durationMinutes).toBe(720);
    expect(sanitized[1].energyLevel).toBe(2);
    expect(sanitized[1].rrule).toBe('FREQ=DAILY');
  });

  it('returns graceful local_fallback from /api/ai/intake when no API keys are configured', async () => {
    const req = new Request('http://localhost/api/ai/intake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-cadence-client-id': 'test-user' },
      body: JSON.stringify({
        mode: 'text',
        text: 'Write spec 10:00 1h -2\nLunch 12:30-2:30 +2',
        baseDate: '2026-12-30',
        timezone: 'UTC',
      }),
    });

    const res = await handleIntakePost(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      mode: string;
      drafts: Array<{ title: string; startTime: number | null; durationMinutes: number }>;
    };
    expect(json.mode).toBe('local_fallback');
    expect(json.drafts.map((d) => d.title)).toEqual(['Write spec', 'Lunch']);
    expect(json.drafts[1].startTime).toBe(12 * 60 + 30);
    expect(json.drafts[1].durationMinutes).toBe(120);

    const badImgReq = new Request('http://localhost/api/ai/intake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-cadence-client-id': 'test-user' },
      body: JSON.stringify({
        mode: 'image',
        mimeType: 'application/pdf',
        imageDataUrl: 'data:application/pdf;base64,AA==',
      }),
    });
    const badRes = await handleIntakePost(badImgReq);
    expect(badRes.status).toBe(400);
  });
});

describe('Turn 4 Replan Overdue & Auto-Fit Gap Assignment', () => {
  it('excludes completed/cancelled recurring instances and auto-fits sequentially into free gaps', () => {
    const tasks: Task[] = [
      {
        id: 'overdue-1',
        title: 'Missed Report',
        completed: false,
        priority: 'high',
        category: 'deep',
        scheduledDate: '2026-12-29',
        startMinutes: 540,
        durationMinutes: 60,
        reminderMinutesBefore: 15,
        createdAt: '2026-12-28T00:00:00Z',
      },
      {
        id: 'series-1',
        title: 'Daily Standup',
        completed: false,
        priority: 'normal',
        category: 'work',
        scheduledDate: '2026-12-28',
        startMinutes: 600,
        durationMinutes: 30,
        reminderMinutesBefore: null,
        rrule: 'FREQ=DAILY',
        dtstartLocal: '2026-12-28T10:00:00',
        timezone: 'UTC',
        createdAt: '2026-12-28T00:00:00Z',
      },
      {
        id: 'exc-dec28',
        title: 'Daily Standup',
        completed: true,
        priority: 'normal',
        category: 'work',
        scheduledDate: '2026-12-28',
        startMinutes: 600,
        durationMinutes: 30,
        reminderMinutesBefore: null,
        seriesId: 'series-1',
        occurrenceKey: '2026-12-28T10:00',
        isException: true,
        dtstartLocal: '2026-12-28T10:00:00',
        timezone: 'UTC',
        createdAt: '2026-12-28T00:00:00Z',
      },
    ];

    const overdue = findOverdueItems(tasks, '2026-12-30', 'UTC', 14);
    expect(overdue.map((o) => `${o.task.title}@${o.scheduledDate}`)).toEqual([
      'Missed Report@2026-12-29',
      'Daily Standup@2026-12-29',
    ]);

    const proposals = computeAutoFitPlan(
      [
        { key: 'a', durationMinutes: 60 },
        { key: 'b', durationMinutes: 30 },
      ],
      [
        // 06:00-09:00 busy
        { id: 'busy-1', startAt: '2026-12-30T06:00:00Z', endAt: '2026-12-30T09:00:00Z' },
        // 09:30-11:00 busy (leaves only 30m at 09:00-09:30, too small for 60m 'a')
        { id: 'busy-2', startAt: '2026-12-30T09:30:00Z', endAt: '2026-12-30T11:00:00Z' },
      ],
      '2026-12-30',
      'UTC',
      6,
      22
    );

    // 'a' (60m) jumps to 11:00 (660), 'b' (30m) fits into 09:00 (540)!
    expect(proposals).toEqual([
      { key: 'a', proposedStartMinutes: 660, proposedEndMinutes: 720 },
      { key: 'b', proposedStartMinutes: 540, proposedEndMinutes: 570 },
    ]);
  });
});
