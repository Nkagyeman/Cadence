export type CategoryColorToken =
  | 'sky'
  | 'indigo'
  | 'mint'
  | 'amber'
  | 'coral'
  | 'lavender';

/**
 * -3 heavy drain, -2 moderate drain, -1 light drain, 0 neutral,
 *  1 relaxing, 2 deep recharge
 */
export type EnergyLevel = -3 | -2 | -1 | 0 | 1 | 2;

export interface SubtaskItem {
  id: string;
  title: string;
  completed: boolean;
}

export interface ScheduledItem {
  id: string;
  title: string;
  notes?: string | null;
  completed: boolean;
  completedAt?: string | null;
  /** UTC ISO-8601 timestamp for non-recurring blocks or fallback start */
  startAt?: string | null;
  /** UTC ISO-8601 timestamp for non-recurring blocks or fallback end */
  endAt?: string | null;
  /** Local wall-clock anchor (YYYY-MM-DDTHH:mm[:ss]) for recurring series */
  dtstartLocal?: string | null;
  /** Explicit IANA timezone (e.g., "Europe/Zurich", "Africa/Accra") */
  timezone?: string | null;
  durationMinutes?: number | null;
  /** RFC 5545 recurrence rule string (e.g., "FREQ=WEEKLY;BYDAY=MO,WE,FR") */
  rrule?: string | null;
  seriesId?: string | null;
  /** Local date or datetime key (YYYY-MM-DD or YYYY-MM-DDTHH:mm) */
  occurrenceKey?: string | null;
  isException?: boolean;
  isCancelled?: boolean;
  isAllDay?: boolean;
  energyLevel?: EnergyLevel;
  energyPointsOverride?: number | null;
  iconKey?: string | null;
  colorToken?: CategoryColorToken;
  notificationOffsets?: number[];
  subtasks?: SubtaskItem[];
  externalProvider?: 'google' | 'apple_ics' | 'shortcut' | null;
  externalCalendarId?: string | null;
  externalEventId?: string | null;
}

export interface RecurrenceException extends ScheduledItem {
  seriesId: string;
  occurrenceKey: string;
  isException: true;
}

export interface ExpandedOccurrence {
  instanceId: string;
  sourceId: string;
  seriesId: string | null;
  occurrenceKey: string | null;
  isRecurring: boolean;
  isException: boolean;
  title: string;
  notes: string | null;
  completed: boolean;
  startAt: string;
  endAt: string;
  startMs: number;
  endMs: number;
  localStart: string;
  timezone: string;
  durationMinutes: number;
  isAllDay: boolean;
  energyLevel: EnergyLevel;
  energyPointsOverride: number | null;
  iconKey: string | null;
  colorToken: CategoryColorToken;
  notificationOffsets: number[];
  subtasks: SubtaskItem[];
  rrule: string | null;
  externalProvider?: 'google' | 'apple_ics' | 'shortcut' | null;
}

export interface TimeBlockInput {
  id: string;
  startAt: string | number;
  endAt: string | number;
}

export interface FreeGap {
  startAt: string;
  endAt: string;
  startMs: number;
  endMs: number;
  durationMinutes: number;
}

export interface PositionedBlock {
  id: string;
  columnIndex: number;
  columnCount: number;
}

export interface EnergySettingsInput {
  enabled?: boolean;
  dailyLimit?: number;
  warningRatio?: number;
  weekdayOverrides?: Record<string, number>;
}

export interface EnergyItemInput {
  id: string;
  title?: string;
  startAt: string | number;
  endAt?: string | number;
  durationMinutes?: number | null;
  isAllDay?: boolean;
  energyLevel?: EnergyLevel;
  energyPointsOverride?: number | null;
}

export interface EnergyItemBreakdown {
  id: string;
  deltaPoints: number;
  effectiveDrain: number;
  effectiveRecharge: number;
  usedAfter: number;
}

export interface DailyEnergySummary {
  dailyLimit: number;
  usedPoints: number;
  remainingPoints: number;
  peakUsedPoints: number;
  totalDrain: number;
  totalRecharge: number;
  ratio: number;
  status: 'ok' | 'warning' | 'over';
  items: EnergyItemBreakdown[];
}
