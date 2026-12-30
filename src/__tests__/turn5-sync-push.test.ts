import { describe, expect, it } from 'vitest';
import {
  mapCadenceBlockToGoogleEvent,
  mapGoogleEventToCadence,
  resolveSyncConflict,
  shouldPushToGoogle,
} from '../lib/integrations/google-sync';
import {
  buildIcsFeed,
  escapeIcsText,
  foldIcsLine,
} from '../lib/integrations/ics';
import {
  MAX_SHORTCUT_ITEMS,
  normalizeShortcutIngestItems,
} from '../lib/integrations/shortcut';
import { findDueNotifications } from '../lib/push/due-notifications';
import { expandOccurrences } from '../lib/schedule/recurrence';
import type { ExpandedOccurrence, ScheduledItem } from '../lib/schedule/types';

describe('Turn 5: Private .ics feed generator', () => {
  it('folds lines strictly at <= 75 UTF-8 octets without splitting emojis', () => {
    const line = `SUMMARY:${'🧠 Deep Focus Session with Long Unicode Title 🚀 '.repeat(4)}`;
    const folded = foldIcsLine(line);
    const segments = folded.split('\r\n');
    expect(segments.length).toBeGreaterThan(1);

    const encoder = new TextEncoder();
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      expect(encoder.encode(seg).length).toBeLessThanOrEqual(75);
      if (i > 0) {
        expect(seg.startsWith(' ')).toBe(true);
      }
      // Verify valid UTF-16/UTF-8 round-trip (no orphan surrogates)
      expect(seg).not.toContain('\uFFFD');
    }
  });

  it('escapes RFC 5545 punctuation and emits CRLF, all-day exclusive DTEND, VALARM, and recurring exceptions', () => {
    const items: ScheduledItem[] = [
      {
        id: 'series-1',
        title: 'Standup, Sync; Plan\\Review',
        notes: 'Line 1\nLine 2',
        completed: false,
        dtstartLocal: '2026-05-04T09:00:00',
        timezone: 'Europe/Zurich',
        durationMinutes: 30,
        rrule: 'FREQ=DAILY',
        notificationOffsets: [0, 10],
        subtasks: [
          { id: 's1', title: 'Agenda', completed: true },
          { id: 's2', title: 'Notes', completed: false },
        ],
      },
      {
        id: 'exc-skip',
        seriesId: 'series-1',
        occurrenceKey: '2026-05-05T09:00',
        isException: true,
        isCancelled: true,
        title: 'Skipped',
        completed: false,
      },
      {
        id: 'exc-move',
        seriesId: 'series-1',
        occurrenceKey: '2026-05-06T09:00',
        isException: true,
        title: 'Moved Standup',
        completed: false,
        dtstartLocal: '2026-05-06T11:30:00',
        timezone: 'Europe/Zurich',
        durationMinutes: 45,
        notificationOffsets: [15],
      },
      {
        id: 'all-day-1',
        title: 'Company Offsite',
        completed: false,
        isAllDay: true,
        dtstartLocal: '2026-05-05T00:00:00',
        timezone: 'Europe/Zurich',
        durationMinutes: 1440,
      },
    ];

    const occurrences = expandOccurrences(
      items,
      '2026-05-04T00:00:00Z',
      '2026-05-07T00:00:00Z',
      'Europe/Zurich'
    );

    const ics = buildIcsFeed({
      calendarName: 'Cadence; Personal',
      timezone: 'Europe/Zurich',
      occurrences,
      nowIso: '2026-05-04T08:00:00Z',
    });

    expect(ics.endsWith('\r\n')).toBe(true);
    // All line breaks must be CRLF
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n');

    expect(escapeIcsText('a;b,c\\d\ne')).toBe('a\\;b\\,c\\\\d\\ne');
    expect(ics).toContain('SUMMARY:Standup\\, Sync\\; Plan\\\\Review');
    expect(ics).toContain('TRIGGER:PT0S');
    expect(ics).toContain('TRIGGER:-PT10M');
    expect(ics).toContain('TRIGGER:-PT15M');
    // Moved standup replaces May 6 occurrence; cancelled May 5 is omitted
    expect(ics).toContain('Moved Standup');
    expect(ics).not.toContain('UID:series-1-2026-05-05T09-00@cadence.app');
    // All-day event uses exclusive next-day DTEND
    expect(ics).toContain('DTSTART;VALUE=DATE:20260505');
    expect(ics).toContain('DTEND;VALUE=DATE:20260506');
  });
});

describe('Turn 5: Google Calendar pure mappers & echo-loop guard', () => {
  it('maps timed, all-day, and cancelled Google events while preserving local enrichment', () => {
    const existingLocal = {
      energy_level: -2 as const,
      icon_key: 'code',
      color_token: 'indigo' as const,
      subtasks: [{ id: '1', title: 'Keep subtask', completed: true }],
      notification_offsets: [15],
    };

    const timed = mapGoogleEventToCadence(
      {
        id: 'evt-timed-1',
        etag: '"etag-1"',
        status: 'confirmed',
        summary: 'Architecture Review',
        description: 'Discuss Q3 backend roadmap',
        updated: '2026-05-10T10:00:00Z',
        start: { dateTime: '2026-05-12T14:00:00+02:00', timeZone: 'Europe/Zurich' },
        end: { dateTime: '2026-05-12T15:30:00+02:00', timeZone: 'Europe/Zurich' },
        recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=TU'],
      },
      existingLocal,
      'UTC',
      'primary'
    );

    expect(timed.is_all_day).toBe(false);
    expect(timed.scheduled_date).toBe('2026-05-12');
    expect(timed.start_minutes).toBe(14 * 60);
    expect(timed.duration_minutes).toBe(90);
    expect(timed.rrule).toBe('FREQ=WEEKLY;BYDAY=TU');
    expect(timed.energy_level).toBe(-2);
    expect(timed.icon_key).toBe('code');
    expect(timed.color_token).toBe('indigo');
    expect(timed.subtasks).toHaveLength(1);
    expect(timed.notification_offsets).toEqual([15]);

    const allDay = mapGoogleEventToCadence(
      {
        id: 'evt-all-1',
        status: 'confirmed',
        summary: 'Bank Holiday',
        start: { date: '2026-05-15' },
        end: { date: '2026-05-16' },
      },
      null,
      'Africa/Accra',
      'primary'
    );
    expect(allDay.is_all_day).toBe(true);
    expect(allDay.scheduled_date).toBe('2026-05-15');
    expect(allDay.start_minutes).toBe(0);
    expect(allDay.duration_minutes).toBe(1440);

    const cancelled = mapGoogleEventToCadence(
      { id: 'evt-cancel', status: 'cancelled' },
      null,
      'UTC',
      'primary'
    );
    expect(cancelled.is_cancelled).toBe(true);
  });

  it('embeds private cadenceId on outbound events, prevents echo loops, and resolves last-write-wins', () => {
    const outbound = mapCadenceBlockToGoogleEvent({
      id: 'task-123',
      title: 'Deep Writing',
      notes: 'Draft section 2',
      is_all_day: false,
      scheduled_date: '2026-05-12',
      start_at: '2026-05-12T09:00:00Z',
      end_at: '2026-05-12T10:00:00Z',
      dtstart_local: '2026-05-12T09:00:00',
      timezone: 'Africa/Accra',
      duration_minutes: 60,
      rrule: 'FREQ=WEEKDAYS',
    });

    expect(
      (outbound.extendedProperties as { private: { cadenceId: string } }).private.cadenceId
    ).toBe('task-123');
    expect(outbound.recurrence).toEqual(['RRULE:FREQ=WEEKDAYS']);

    expect(
      shouldPushToGoogle(
        {
          scheduled_date: '2026-05-12',
          start_minutes: 540,
          start_at: '2026-05-12T09:00:00Z',
          is_all_day: false,
          external_provider: 'google',
          external_event_id: 'g-1',
          originatedInCadence: false,
        },
        'two_way'
      )
    ).toBe(false);

    expect(
      shouldPushToGoogle(
        {
          scheduled_date: '2026-05-12',
          start_minutes: 540,
          start_at: '2026-05-12T09:00:00Z',
          is_all_day: false,
          external_provider: null,
          external_event_id: null,
        },
        'two_way'
      )
    ).toBe(true);

    expect(
      shouldPushToGoogle(
        {
          scheduled_date: '2026-05-12',
          start_minutes: 540,
          start_at: '2026-05-12T09:00:00Z',
          is_all_day: false,
          external_provider: null,
          external_event_id: null,
        },
        'one_way'
      )
    ).toBe(false);

    expect(resolveSyncConflict('2026-05-12T10:05:00Z', '2026-05-12T10:00:00Z')).toBe(
      'local'
    );
    expect(resolveSyncConflict('2026-05-12T09:59:00Z', '2026-05-12T10:00:00Z')).toBe(
      'remote'
    );
  });
});

describe('Turn 5: Due Web Push notifications matcher', () => {
  it('matches offsets accurately across DST and skips completed/all-day occurrences with deterministic tags', () => {
    const items: ScheduledItem[] = [
      {
        id: 'dst-block',
        title: 'Morning Briefing',
        completed: false,
        // 2026-03-29 Europe/Zurich is spring-forward (UTC+2 -> 09:00 local = 07:00 UTC)
        dtstartLocal: '2026-03-29T09:00:00',
        timezone: 'Europe/Zurich',
        durationMinutes: 30,
        notificationOffsets: [0, 10],
      },
      {
        id: 'done-block',
        title: 'Completed Task',
        completed: true,
        dtstartLocal: '2026-03-29T09:00:00',
        timezone: 'Europe/Zurich',
        durationMinutes: 30,
        notificationOffsets: [10],
      },
      {
        id: 'all-day-skip',
        title: 'All Day Retreat',
        completed: false,
        isAllDay: true,
        dtstartLocal: '2026-03-29T00:00:00',
        timezone: 'Europe/Zurich',
        durationMinutes: 1440,
        notificationOffsets: [0],
      },
    ];

    const occurrences: ExpandedOccurrence[] = expandOccurrences(
      items,
      '2026-03-29T00:00:00Z',
      '2026-03-29T23:59:59Z',
      'Europe/Zurich'
    );

    // At 06:50:20 UTC (= 08:50:20 Europe/Zurich, 10 min before 09:00 local), 10m alert fires
    const due10 = findDueNotifications(occurrences, '2026-03-29T06:50:20Z', 90);
    expect(due10).toHaveLength(1);
    expect(due10[0].title).toBe('Morning Briefing');
    expect(due10[0].body).toBe('Starts in 10 min');
    expect(due10[0].tag).toContain('cadence-dst-block');

    // At 07:00:15 UTC (= 09:00:15 Europe/Zurich), 0m alert fires
    const due0 = findDueNotifications(occurrences, '2026-03-29T07:00:15Z', 90);
    expect(due0).toHaveLength(1);
    expect(due0[0].body).toBe('Starting now');
  });
});

describe('Turn 5: iOS Shortcuts normalization & validation', () => {
  it('enriches single/batch reminders via parseQuickAdd and defaults to Inbox unless schedule=true', () => {
    const inboxOnly = normalizeShortcutIngestItems(
      {
        title: 'Gym workout leg day 45m',
        externalId: 'rem-1',
        listName: 'Personal',
      },
      { baseDate: '2026-05-12', timezone: 'UTC' }
    );
    expect(inboxOnly.ok).toBe(true);
    if (inboxOnly.ok) {
      expect(inboxOnly.items[0].scheduledDate).toBeNull();
      expect(inboxOnly.items[0].startTime).toBeNull();
      expect(inboxOnly.items[0].durationMinutes).toBe(45);
      expect(inboxOnly.items[0].colorToken).toBe('mint');
      expect(inboxOnly.items[0].externalProvider).toBe('shortcut');
      expect(inboxOnly.items[0].externalCalendarId).toBe('Personal');
      expect(inboxOnly.items[0].externalEventId).toBe('rem-1');
    }

    const scheduledBatch = normalizeShortcutIngestItems(
      {
        items: [
          {
            title: 'Submit tax form',
            dueDate: '2026-05-13',
            startTime: '14:30',
            durationMinutes: 30,
            schedule: true,
          },
        ],
      },
      { baseDate: '2026-05-12', timezone: 'UTC' }
    );
    expect(scheduledBatch.ok).toBe(true);
    if (scheduledBatch.ok) {
      expect(scheduledBatch.items[0].scheduledDate).toBe('2026-05-13');
      expect(scheduledBatch.items[0].startTime).toBe(14 * 60 + 30);
    }

    // Invalid empty title & >25 batch rejection
    expect(
      normalizeShortcutIngestItems(
        { title: '   ' },
        { baseDate: '2026-05-12', timezone: 'UTC' }
      ).ok
    ).toBe(false);

    const tooMany = Array.from({ length: MAX_SHORTCUT_ITEMS + 1 }, (_, i) => ({
      title: `Task ${i}`,
    }));
    expect(
      normalizeShortcutIngestItems(tooMany, {
        baseDate: '2026-05-12',
        timezone: 'UTC',
      }).ok
    ).toBe(false);
  });
});
