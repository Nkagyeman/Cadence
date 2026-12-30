import { describe, expect, it } from 'vitest';
import {
  buildRecurringExceptionPayload,
  capGapDefaultDuration,
  computeActiveBlockProgress,
  computeAdaptiveTimelineLayout,
  computeVisualBlockSlots,
  formatDurationEditorial,
  getIconComponent,
  resolveColorTokenStyle,
} from '../lib/schedule';
import type { Task } from '../types';

describe('Turn 3 Timeline Helpers & Visual Registry', () => {
  it('computes active block elapsed ratio and remaining minutes accurately', () => {
    const startMs = Date.parse('2026-12-30T09:00:00Z');
    const endMs = Date.parse('2026-12-30T10:00:00Z');

    const before = computeActiveBlockProgress(startMs, endMs, startMs - 60000);
    expect(before.isActive).toBe(false);
    expect(before.elapsedRatio).toBe(0);

    const mid = computeActiveBlockProgress(
      startMs,
      endMs,
      Date.parse('2026-12-30T09:15:00Z')
    );
    expect(mid.isActive).toBe(true);
    expect(mid.elapsedRatio).toBe(0.25);
    expect(mid.remainingMinutes).toBe(45);

    const after = computeActiveBlockProgress(startMs, endMs, endMs);
    expect(after.isActive).toBe(false);
    expect(after.elapsedRatio).toBe(1);
  });

  it('enforces minimum visual height and micro-nudges colliding consecutive short blocks', () => {
    const dayStartMs = Date.parse('2026-12-30T00:00:00Z');
    const slots = computeVisualBlockSlots([
      {
        id: 'short-1',
        startMs: Date.parse('2026-12-30T09:00:00Z'),
        endMs: Date.parse('2026-12-30T09:15:00Z'), // 15m -> 22.5px proportional, boosted to 52px
        columnIndex: 0,
        columnCount: 1,
      },
      {
        id: 'short-2',
        startMs: Date.parse('2026-12-30T09:15:00Z'),
        endMs: Date.parse('2026-12-30T09:30:00Z'),
        columnIndex: 0,
        columnCount: 1,
      },
    ], dayStartMs);

    expect(slots[0].visualHeight).toBe(52);
    expect(slots[1].visualTop).toBeGreaterThanOrEqual(slots[0].visualTop + 52 + 3);
  });

  it('caps free-time gap default durations cleanly in 15m increments', () => {
    expect(capGapDefaultDuration(120, 60)).toBe(60);
    expect(capGapDefaultDuration(47, 60)).toBe(45);
    expect(capGapDefaultDuration(15, 60)).toBe(15);
    expect(capGapDefaultDuration(10, 60)).toBe(15);
  });

  it('builds recurring single-occurrence exception payload without mutating master rule', () => {
    const master: Task = {
      id: 'series-1',
      title: 'Daily Planning',
      completed: false,
      priority: 'normal',
      category: 'deep',
      scheduledDate: '2026-12-01',
      startMinutes: 540,
      durationMinutes: 30,
      reminderMinutesBefore: 15,
      rrule: 'FREQ=DAILY',
      createdAt: '2026-12-01T00:00:00Z',
    };

    const payload = buildRecurringExceptionPayload({
      sourceTask: master,
      occurrenceKey: '2026-12-30T09:00',
      targetDateKey: '2026-12-30',
      patch: { startMinutes: 600, completed: true },
    });

    expect(payload.rrule).toBeNull();
    expect(payload.seriesId).toBe('series-1');
    expect(payload.occurrenceKey).toBe('2026-12-30T09:00');
    expect(payload.isException).toBe(true);
    expect(payload.dtstartLocal).toBe('2026-12-30T10:00:00');
    expect(payload.completed).toBe(true);
  });

  it('resolves category colors, fallback icons, and editorial durations', () => {
    expect(resolveColorTokenStyle('mint').solid).toBe('#2FA58E');
    expect(resolveColorTokenStyle(null, 'deep').solid).toBe('#5B7CFA');
    expect(getIconComponent('brain')).toBeDefined();
    expect(getIconComponent('non-existent-key', 'health')).toBeDefined();
    expect(formatDurationEditorial(60)).toBe('1 hr');
    expect(formatDurationEditorial(90)).toBe('1 hr 30m');
    expect(formatDurationEditorial(45)).toBe('45m');
  });

  it('keeps an empty day compact between start and end anchors and expands proportionally as tasks are added', () => {
    const dayStartMs = Date.parse('2026-12-30T00:00:00Z');
    const emptyLayout = computeAdaptiveTimelineLayout({
      blocks: [],
      dayStartMs,
      dayDurationMinutes: 1440,
      dayStartHour: 6,
      dayEndHour: 23,
    });

    expect(emptyLayout.windowStartMin).toBe(6 * 60);
    expect(emptyLayout.windowEndMin).toBe(23 * 60);
    expect(emptyLayout.gaps).toHaveLength(1);
    expect(emptyLayout.totalHeight).toBeLessThan(300);

    // Adding a 90-minute task expands totalHeight proportionally around the block
    const oneTaskLayout = computeAdaptiveTimelineLayout({
      blocks: [
        {
          id: 'eat',
          startMs: Date.parse('2026-12-30T20:30:00Z'),
          endMs: Date.parse('2026-12-30T21:30:00Z'),
          columnIndex: 0,
          columnCount: 1,
        },
      ],
      dayStartMs,
      dayDurationMinutes: 1440,
      dayStartHour: 6,
      dayEndHour: 23,
    });

    expect(oneTaskLayout.gaps).toHaveLength(2);
    expect(oneTaskLayout.totalHeight).toBeGreaterThan(emptyLayout.totalHeight + 60);

    // Verify monotonic mapping and exact 90px -> +60m conversion inside the added task
    const yStart = oneTaskLayout.minutesToY(20 * 60 + 30);
    expect(Math.round(oneTaskLayout.yToMinutes(yStart + 45))).toBe(21 * 60);
  });
});
