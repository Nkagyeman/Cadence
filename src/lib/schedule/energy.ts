import type {
  DailyEnergySummary,
  EnergyItemBreakdown,
  EnergyItemInput,
  EnergyLevel,
  EnergySettingsInput,
} from './types.js';

export const DEFAULT_DAILY_ENERGY_LIMIT = 20;
export const DEFAULT_ENERGY_WARNING_RATIO = 0.85;

/**
 * Signed energy rate per 30-minute block:
 * Negative = energy drain, Positive = energy recharge.
 */
export const ENERGY_RATE_PER_30_MIN: Record<EnergyLevel, number> = {
  [-3]: -3,
  [-2]: -2,
  [-1]: -1,
  [0]: 0,
  [1]: 1,
  [2]: 2,
};

function toMs(val: string | number): number {
  return typeof val === 'number' ? val : Date.parse(val);
}

function roundPoints(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Computes signed point delta for a single scheduled item.
 * Negative = drain, positive = recharge.
 */
export function computeItemEnergyDelta(item: EnergyItemInput): number {
  if (item.isAllDay) return 0;

  if (
    item.energyPointsOverride !== null &&
    item.energyPointsOverride !== undefined
  ) {
    return roundPoints(item.energyPointsOverride);
  }

  const level: EnergyLevel = item.energyLevel ?? 0;
  const rate = ENERGY_RATE_PER_30_MIN[level] ?? 0;
  if (rate === 0) return 0;

  let duration = item.durationMinutes ?? 0;
  if (duration <= 0 && item.endAt !== undefined) {
    duration = Math.max(0, (toMs(item.endAt) - toMs(item.startAt)) / 60000);
  }

  return roundPoints((duration / 30) * rate);
}

/**
 * Walks non-all-day items chronologically to model Cadence's daily energy budget:
 * - Draining tasks increase `usedPoints`.
 * - Recharging tasks restore `usedPoints` down toward 0 (never above dailyLimit).
 */
export function calculateDailyEnergy(
  items: EnergyItemInput[],
  settings: EnergySettingsInput = {},
  weekdayIndex0To6?: number
): DailyEnergySummary {
  const baseLimit = settings.dailyLimit ?? DEFAULT_DAILY_ENERGY_LIMIT;
  const overrideLimit =
    weekdayIndex0To6 !== undefined && settings.weekdayOverrides
      ? settings.weekdayOverrides[String(weekdayIndex0To6)]
      : undefined;
  const dailyLimit =
    typeof overrideLimit === 'number' && overrideLimit > 0
      ? overrideLimit
      : baseLimit;
  const warningRatio = settings.warningRatio ?? DEFAULT_ENERGY_WARNING_RATIO;

  const sorted = items
    .filter((item) => !item.isAllDay)
    .slice()
    .sort((a, b) => toMs(a.startAt) - toMs(b.startAt));

  let usedPoints = 0;
  let peakUsedPoints = 0;
  let totalDrain = 0;
  let totalRecharge = 0;
  const breakdowns: EnergyItemBreakdown[] = [];

  for (const item of sorted) {
    const delta = computeItemEnergyDelta(item);
    let effectiveDrain = 0;
    let effectiveRecharge = 0;

    if (delta < 0) {
      effectiveDrain = roundPoints(Math.abs(delta));
      usedPoints = roundPoints(usedPoints + effectiveDrain);
      totalDrain = roundPoints(totalDrain + effectiveDrain);
      if (usedPoints > peakUsedPoints) {
        peakUsedPoints = usedPoints;
      }
    } else if (delta > 0) {
      effectiveRecharge = roundPoints(Math.min(usedPoints, delta));
      usedPoints = roundPoints(Math.max(0, usedPoints - delta));
      totalRecharge = roundPoints(totalRecharge + effectiveRecharge);
    }

    breakdowns.push({
      id: item.id,
      deltaPoints: delta,
      effectiveDrain,
      effectiveRecharge,
      usedAfter: usedPoints,
    });
  }

  const remainingPoints = roundPoints(dailyLimit - usedPoints);
  const ratio = dailyLimit > 0 ? roundPoints(usedPoints / dailyLimit) : 0;

  let status: 'ok' | 'warning' | 'over' = 'ok';
  if (settings.enabled !== false) {
    if (usedPoints > dailyLimit) {
      status = 'over';
    } else if (usedPoints >= dailyLimit * warningRatio) {
      status = 'warning';
    }
  }

  return {
    dailyLimit,
    usedPoints,
    remainingPoints,
    peakUsedPoints,
    totalDrain,
    totalRecharge,
    ratio,
    status,
    items: breakdowns,
  };
}
