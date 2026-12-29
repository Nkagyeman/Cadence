import { describe, expect, it } from 'vitest';
import type { Habit, Task } from '../types';
import { generateIcsForTasks } from '../utils/ics';
import { findDueReminders } from '../utils/reminders';
import {
  computeDraggedStartMinutes,
  computeResizedDurationMinutes,
  findNextOpenSlot,
  getChainedNextStartMinutes,
  layoutTimelineBlocks,
  type TimelineEntry,
} from '../utils/schedule';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    title: 'Sample Block',
    completed: false,
    priority: 'normal',
    category: 'work',
    scheduledDate: '2026-12-29',
    startMinutes: 540, // 9:00 AM
    durationMinutes: 60,
    reminderMinutesBefore: 15,
    createdAt: '2026-12-29T00:00:00Z',
    ...overrides,
  };
}

function makeEntry(overrides: Partial<TimelineEntry> = {}): TimelineEntry {
  return {
    kind: 'task',
    id: 'e1',
    title: 'Entry',
    category: 'work',
    completed: false,
    startMinutes: 540,
    durationMinutes: 60,
    reminderLabel: '-15m',
    ...overrides,
  };
}

describe('schedule utilities', () => {
  it('snaps dragged block start time to 15-minute increments and clamps bounds', () => {
    const shifted = computeDraggedStartMinutes(540, 32, 64, 60, 360, 1380);
    expect(shifted).toBe(570);

    const clampedTop = computeDraggedStartMinutes(390, -400, 64, 60, 360, 1380);
    expect(clampedTop).toBe(360);

    const clampedBottom = computeDraggedStartMinutes(1260, 500, 64, 60, 360, 1380);
    expect(clampedBottom).toBe(1320);
  });

  it('resizes duration in 15-minute increments at 15m zoom scale', () => {
    // At 15m zoom, pixelsPerHour = 192 -> 48px = +15m
    expect(computeResizedDurationMinutes(30, 540, 48, 192, 1380)).toBe(45);
    expect(computeResizedDurationMinutes(30, 540, -100, 192, 1380)).toBe(15);
  });

  it('assigns non-overlapping columns to overlapping tasks and habits', () => {
    const blocks = layoutTimelineBlocks([
      makeEntry({ kind: 'task', id: 'a', startMinutes: 540, durationMinutes: 60 }),
      makeEntry({ kind: 'habit', id: 'h1', startMinutes: 570, durationMinutes: 30 }),
      makeEntry({ kind: 'task', id: 'c', startMinutes: 720, durationMinutes: 30 }),
    ]);
    const a = blocks.find((b) => b.entry.id === 'a')!;
    const h = blocks.find((b) => b.entry.id === 'h1')!;
    const c = blocks.find((b) => b.entry.id === 'c')!;

    expect(a.columnCount).toBe(2);
    expect(h.columnCount).toBe(2);
    expect(a.columnIndex).not.toBe(h.columnIndex);
    expect(c.columnCount).toBe(1);
  });

  it('chains next start time directly after previously added block (6-7 -> 7)', () => {
    // User just scheduled 6:00 AM - 7:00 AM (lastEndMinutes = 420)
    const next = getChainedNextStartMinutes([], 420, 60, 360, 1380);
    expect(next).toBe(420); // 7:00 AM

    // Without a recent end, falls back to end of latest block on that day
    const fallback = getChainedNextStartMinutes(
      [makeTask({ startMinutes: 360, durationMinutes: 60 })],
      undefined,
      60,
      360,
      1380
    );
    expect(fallback).toBe(420);
  });

  it('finds next conflict-free slot avoiding both tasks and scheduled habits', () => {
    const existing = [
      makeTask({ id: 'a', startMinutes: 540, durationMinutes: 60 }), // 9:00-10:00
    ];
    const habits: Habit[] = [
      {
        id: 'h1',
        title: 'Stretch',
        category: 'health',
        targetTimeMinutes: 600, // 10:00-10:30
        durationMinutes: 30,
        reminderEnabled: true,
        completedDates: [],
        createdAt: '2026-12-29T00:00:00Z',
      },
    ];
    expect(findNextOpenSlot(existing, 540, 45, 360, 1380, habits)).toBe(630); // 10:30 AM
  });

  it('identifies due task and habit reminders accurately', () => {
    const tasks = [
      makeTask({
        id: 'due-task',
        title: 'Team Sync',
        scheduledDate: '2026-12-29',
        startMinutes: 600,
        reminderMinutesBefore: 15,
      }),
    ];
    const habits: Habit[] = [
      {
        id: 'h1',
        title: 'Hydrate',
        category: 'health',
        targetTimeMinutes: 586,
        durationMinutes: 30,
        reminderEnabled: true,
        completedDates: [],
        createdAt: '2026-12-29T00:00:00Z',
      },
    ];
    const now = new Date(2026, 11, 29, 9, 46, 0);
    const due = findDueReminders(tasks, habits, now, new Set());
    expect(due).toHaveLength(2);
    expect(due.map((d) => d.targetId)).toContain('due-task');
    expect(due.map((d) => d.targetId)).toContain('h1');
  });

  it('exports valid RFC 5545 ICS calendar events with VALARM', () => {
    const ics = generateIcsForTasks([makeTask({ title: 'Deep Work' })]);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('SUMMARY:Deep Work');
    expect(ics).toContain('BEGIN:VALARM');
    expect(ics).toContain('TRIGGER:-PT15M');
  });
});
