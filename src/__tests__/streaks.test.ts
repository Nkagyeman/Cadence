import { describe, expect, it } from 'vitest';
import { computeHabitStreak, toggleHabitDate } from '../utils/streaks';

describe('computeHabitStreak', () => {
  it('counts consecutive days including today', () => {
    const summary = computeHabitStreak(
      ['2026-12-27', '2026-12-28', '2026-12-29'],
      '2026-12-29'
    );
    expect(summary.completedToday).toBe(true);
    expect(summary.currentStreak).toBe(3);
    expect(summary.bestStreak).toBe(3);
  });

  it('keeps streak alive if yesterday was completed and today is pending', () => {
    const summary = computeHabitStreak(
      ['2026-12-26', '2026-12-27', '2026-12-28'],
      '2026-12-29'
    );
    expect(summary.completedToday).toBe(false);
    expect(summary.currentStreak).toBe(3);
    expect(summary.bestStreak).toBe(3);
  });

  it('resets currentStreak to 0 when both today and yesterday are missed while preserving bestStreak', () => {
    const summary = computeHabitStreak(
      ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-27'],
      '2026-12-29'
    );
    expect(summary.currentStreak).toBe(0);
    expect(summary.bestStreak).toBe(4);
  });

  it('toggles dates cleanly without duplicates', () => {
    const added = toggleHabitDate(['2026-12-28'], '2026-12-29');
    expect(added).toEqual(['2026-12-28', '2026-12-29']);
    const removed = toggleHabitDate(added, '2026-12-28');
    expect(removed).toEqual(['2026-12-29']);
  });
});
