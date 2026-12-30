import { describe, expect, it } from 'vitest';
import {
  buildRRuleString,
  calculateDailyEnergy,
  describeRRule,
  expandOccurrences,
  findFreeGaps,
  getDayBoundsUtc,
  layoutOverlappingBlocks,
  MAX_OCCURRENCES_PER_RULE,
  minutesFromDayStart,
  minutesToPx,
  pxToMinutes,
  snapMinutes,
  splitSeriesHelper,
  type ScheduledItem,
} from '../lib/schedule';

describe('Cadence Turn 2 Scheduling & Recurrence Engine', () => {
  it('keeps local 09:00 wall-clock steady across Europe/Zurich spring-forward and fall-back DST', () => {
    const master: ScheduledItem = {
      id: 'series-zurich',
      title: 'Morning Focus',
      completed: false,
      dtstartLocal: '2026-03-27T09:00:00',
      timezone: 'Europe/Zurich',
      durationMinutes: 60,
      rrule: 'FREQ=DAILY',
      energyLevel: -2,
      colorToken: 'indigo',
    };

    // Spring-forward weekend: 2026-03-29 shifts CET (+01:00) -> CEST (+02:00)
    const spring = expandOccurrences(
      [master],
      '2026-03-28T00:00:00Z',
      '2026-03-31T00:00:00Z'
    );
    expect(spring).toHaveLength(3);
    expect(spring[0].localStart).toBe('2026-03-28T09:00:00+01:00[Europe/Zurich]');
    expect(spring[0].startAt).toBe('2026-03-28T08:00:00Z');
    expect(spring[1].localStart).toBe('2026-03-29T09:00:00+02:00[Europe/Zurich]');
    expect(spring[1].startAt).toBe('2026-03-29T07:00:00Z');
    expect(spring[2].localStart).toBe('2026-03-30T09:00:00+02:00[Europe/Zurich]');
    expect(spring[2].startAt).toBe('2026-03-30T07:00:00Z');

    // Fall-back weekend: 2026-10-25 shifts CEST (+02:00) -> CET (+01:00)
    const autumn = expandOccurrences(
      [master],
      '2026-10-24T00:00:00Z',
      '2026-10-27T00:00:00Z'
    );
    expect(autumn).toHaveLength(3);
    expect(autumn[0].localStart).toBe('2026-10-24T09:00:00+02:00[Europe/Zurich]');
    expect(autumn[0].startAt).toBe('2026-10-24T07:00:00Z');
    expect(autumn[1].localStart).toBe('2026-10-25T09:00:00+01:00[Europe/Zurich]');
    expect(autumn[1].startAt).toBe('2026-10-25T08:00:00Z');
  });

  it('maintains constant UTC+0 alignment in Africa/Accra across the year', () => {
    const accraTask: ScheduledItem = {
      id: 'series-accra',
      title: 'Team Standup',
      completed: false,
      dtstartLocal: '2026-01-01T08:30:00',
      timezone: 'Africa/Accra',
      durationMinutes: 30,
      rrule: 'FREQ=DAILY',
    };

    const mar = expandOccurrences(
      [accraTask],
      '2026-03-29T00:00:00Z',
      '2026-03-30T00:00:00Z'
    );
    const oct = expandOccurrences(
      [accraTask],
      '2026-10-25T00:00:00Z',
      '2026-10-26T00:00:00Z'
    );
    expect(mar[0].startAt).toBe('2026-03-29T08:30:00Z');
    expect(oct[0].startAt).toBe('2026-10-25T08:30:00Z');
  });

  it('applies exception overrides, skips cancelled occurrences, and surfaces moved instances', () => {
    const master: ScheduledItem = {
      id: 'standup',
      title: 'Daily Sync',
      completed: false,
      dtstartLocal: '2026-12-01T09:00:00',
      timezone: 'UTC',
      durationMinutes: 30,
      rrule: 'FREQ=DAILY',
    };

    const modifiedDec2: ScheduledItem = {
      id: 'exc-dec2',
      seriesId: 'standup',
      occurrenceKey: '2026-12-02T09:00',
      isException: true,
      title: 'Deep Sync (Extended)',
      completed: true,
      dtstartLocal: '2026-12-02T11:00:00',
      timezone: 'UTC',
      durationMinutes: 60,
    };

    const cancelledDec3: ScheduledItem = {
      id: 'exc-dec3',
      seriesId: 'standup',
      occurrenceKey: '2026-12-03',
      isException: true,
      isCancelled: true,
      title: 'Daily Sync',
      completed: false,
    };

    // Moved from Dec 4 -> Dec 5 (outside Dec 4, inside Dec 5)
    const movedDec4ToDec5: ScheduledItem = {
      id: 'exc-dec4',
      seriesId: 'standup',
      occurrenceKey: '2026-12-04T09:00',
      isException: true,
      title: 'Rescheduled Sync',
      completed: false,
      dtstartLocal: '2026-12-05T14:00:00',
      timezone: 'UTC',
      durationMinutes: 45,
    };

    const items = [master, modifiedDec2, cancelledDec3, movedDec4ToDec5];
    const expanded = expandOccurrences(
      items,
      '2026-12-01T00:00:00Z',
      '2026-12-05T00:00:00Z'
    );

    expect(expanded.map((o) => o.occurrenceKey)).toEqual([
      '2026-12-01T09:00',
      '2026-12-02T09:00',
    ]);
    expect(expanded[1].title).toBe('Deep Sync (Extended)');
    expect(expanded[1].completed).toBe(true);
    expect(expanded[1].startAt).toBe('2026-12-02T11:00:00Z');
    expect(expanded[1].durationMinutes).toBe(60);
    expect(expanded[1].isException).toBe(true);

    const dec5Only = expandOccurrences(
      items,
      '2026-12-05T00:00:00Z',
      '2026-12-06T00:00:00Z'
    );
    expect(dec5Only).toHaveLength(2);
    expect(dec5Only[0].startAt).toBe('2026-12-05T09:00:00Z');
    expect(dec5Only[1].title).toBe('Rescheduled Sync');
    expect(dec5Only[1].startAt).toBe('2026-12-05T14:00:00Z');
  });

  it('caps unbounded daily rules cleanly inside large ranges', () => {
    const master: ScheduledItem = {
      id: 'unbounded',
      title: 'Endless Habit',
      completed: false,
      dtstartLocal: '2026-01-01T07:00:00',
      timezone: 'UTC',
      durationMinutes: 15,
      rrule: 'FREQ=DAILY',
    };

    const expanded = expandOccurrences(
      [master],
      '2026-01-01T00:00:00Z',
      '2030-01-01T00:00:00Z'
    );
    expect(expanded.length).toBe(MAX_OCCURRENCES_PER_RULE);
  });

  it('builds RRULE strings, formats editorial labels, and splits series cleanly', () => {
    const weekdays = buildRRuleString({ freq: 'WEEKLY', weekdaysOnly: true });
    expect(weekdays).toBe('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR');
    expect(describeRRule(weekdays)).toBe('Every weekday');

    const mwf = buildRRuleString({ freq: 'WEEKLY', byDay: ['MO', 'WE', 'FR'] });
    expect(describeRRule(mwf)).toBe('Mon, Wed, Fri');

    const master: ScheduledItem = {
      id: 'master-1',
      title: 'Writing',
      completed: false,
      dtstartLocal: '2026-12-01T08:00:00',
      timezone: 'UTC',
      durationMinutes: 60,
      rrule: weekdays,
    };

    const thisOnly = splitSeriesHelper({
      master,
      occurrenceKey: '2026-12-03T08:00',
      occurrenceStartAt: '2026-12-03T08:00:00Z',
      patch: { title: 'Writing (Edited)' },
      mode: 'this_only',
    });
    expect(thisOnly.mode).toBe('this_only');
    if (thisOnly.mode === 'this_only') {
      expect(thisOnly.exceptionInsert.seriesId).toBe('master-1');
      expect(thisOnly.exceptionInsert.isException).toBe(true);
      expect(thisOnly.exceptionInsert.rrule).toBeNull();
    }

    const future = splitSeriesHelper({
      master,
      occurrenceKey: '2026-12-07T08:00',
      occurrenceStartAt: '2026-12-07T08:00:00Z',
      patch: { title: 'Writing v2', durationMinutes: 90 },
      mode: 'this_and_future',
    });
    expect(future.mode).toBe('this_and_future');
    if (future.mode === 'this_and_future') {
      expect(future.masterUpdate.rrule).toContain('UNTIL=20261207T075959Z');
      expect(future.newSeriesInsert.title).toBe('Writing v2');
      expect(future.newSeriesInsert.durationMinutes).toBe(90);
    }
  });
});

describe('Cadence Turn 2 Energy Budget Engine', () => {
  it('models chronological energy: morning recharge does not inflate capacity, afternoon recharge restores spent energy', () => {
    const summary = calculateDailyEnergy(
      [
        {
          id: 'morning-walk',
          startAt: '2026-12-30T08:00:00Z',
          durationMinutes: 30,
          energyLevel: 2, // +2 pts recharge at 08:00 when usedPoints = 0 -> capped at 0
        },
        {
          id: 'deep-work',
          startAt: '2026-12-30T09:00:00Z',
          durationMinutes: 120, // 4 x 30m * -3 = 12 drain
          energyLevel: -3,
        },
        {
          id: 'lunch-walk',
          startAt: '2026-12-30T13:00:00Z',
          durationMinutes: 60, // 2 x 30m * +2 = +4 recharge
          energyLevel: 2,
        },
        {
          id: 'all-day-note',
          startAt: '2026-12-30T00:00:00Z',
          durationMinutes: 1440,
          isAllDay: true,
          energyLevel: -3,
        },
      ],
      { dailyLimit: 20, warningRatio: 0.85 }
    );

    expect(summary.items[0].usedAfter).toBe(0);
    expect(summary.items[0].effectiveRecharge).toBe(0);
    expect(summary.totalDrain).toBe(12);
    expect(summary.totalRecharge).toBe(4);
    expect(summary.peakUsedPoints).toBe(12);
    expect(summary.usedPoints).toBe(8);
    expect(summary.remainingPoints).toBe(12);
    expect(summary.status).toBe('ok');
  });

  it('triggers warning and over states and respects weekday overrides', () => {
    const warningRun = calculateDailyEnergy(
      [
        {
          id: 'block-1',
          startAt: '2026-12-30T09:00:00Z',
          durationMinutes: 180,
          energyLevel: -3, // 6 x 3 = 18 drain (>= 17 warning threshold for 20)
        },
      ],
      { dailyLimit: 20, warningRatio: 0.85 }
    );
    expect(warningRun.usedPoints).toBe(18);
    expect(warningRun.status).toBe('warning');

    const overRun = calculateDailyEnergy(
      [
        {
          id: 'block-1',
          startAt: '2026-12-30T09:00:00Z',
          durationMinutes: 60,
          energyPointsOverride: -14,
        },
      ],
      { dailyLimit: 20, weekdayOverrides: { '3': 12 } },
      3
    );
    expect(overRun.dailyLimit).toBe(12);
    expect(overRun.usedPoints).toBe(14);
    expect(overRun.remainingPoints).toBe(-2);
    expect(overRun.status).toBe('over');
  });
});

describe('Cadence Turn 2 Timeline Math & Overlap Layout', () => {
  it('computes DST-aware day bounds (23h spring, 25h fall, 24h non-DST)', () => {
    expect(getDayBoundsUtc('2026-03-29', 'Europe/Zurich').durationMinutes).toBe(1380);
    expect(getDayBoundsUtc('2026-10-25', 'Europe/Zurich').durationMinutes).toBe(1500);
    expect(getDayBoundsUtc('2026-03-29', 'Africa/Accra').durationMinutes).toBe(1440);
  });

  it('keeps back-to-back touching blocks full width and splits 3-way overlaps evenly', () => {
    const positioned = layoutOverlappingBlocks([
      { id: 'b1', startAt: '2026-12-30T09:00:00Z', endAt: '2026-12-30T10:00:00Z' },
      { id: 'b2', startAt: '2026-12-30T10:00:00Z', endAt: '2026-12-30T11:00:00Z' },
      { id: 'o1', startAt: '2026-12-30T12:00:00Z', endAt: '2026-12-30T14:00:00Z' },
      { id: 'o2', startAt: '2026-12-30T12:30:00Z', endAt: '2026-12-30T13:30:00Z' },
      { id: 'o3', startAt: '2026-12-30T13:00:00Z', endAt: '2026-12-30T15:00:00Z' },
    ]);

    const byId = new Map(positioned.map((p) => [p.id, p]));
    expect(byId.get('b1')).toEqual({ id: 'b1', columnIndex: 0, columnCount: 1 });
    expect(byId.get('b2')).toEqual({ id: 'b2', columnIndex: 0, columnCount: 1 });
    expect(byId.get('o1')?.columnCount).toBe(3);
    expect(byId.get('o2')?.columnCount).toBe(3);
    expect(byId.get('o3')?.columnCount).toBe(3);
    expect(
      new Set([
        byId.get('o1')?.columnIndex,
        byId.get('o2')?.columnIndex,
        byId.get('o3')?.columnIndex,
      ])
    ).toEqual(new Set([0, 1, 2]));
  });

  it('merges overlapping busy blocks before calculating free gaps and supports scaling helpers', () => {
    const gaps = findFreeGaps(
      [
        { id: 'a', startAt: '2026-12-30T09:00:00Z', endAt: '2026-12-30T10:30:00Z' },
        { id: 'b', startAt: '2026-12-30T10:00:00Z', endAt: '2026-12-30T11:30:00Z' },
        { id: 'c', startAt: '2026-12-30T11:35:00Z', endAt: '2026-12-30T12:00:00Z' }, // 5m gap ignored (<10m)
        { id: 'd', startAt: '2026-12-30T13:00:00Z', endAt: '2026-12-30T14:00:00Z' },
      ],
      '2026-12-30T08:00:00Z',
      '2026-12-30T15:00:00Z',
      10
    );

    expect(gaps.map((g) => [g.startAt, g.endAt, g.durationMinutes])).toEqual([
      ['2026-12-30T08:00:00Z', '2026-12-30T09:00:00Z', 60],
      ['2026-12-30T12:00:00Z', '2026-12-30T13:00:00Z', 60],
      ['2026-12-30T14:00:00Z', '2026-12-30T15:00:00Z', 60],
    ]);

    expect(
      minutesFromDayStart('2026-12-30T09:30:00Z', '2026-12-30T06:00:00Z')
    ).toBe(210);
    expect(minutesToPx(90, 64)).toBe(96);
    expect(pxToMinutes(96, 64)).toBe(90);
    expect(snapMinutes(38, 15)).toBe(45);
  });
});
