import type {
  CategoryColorToken,
  EnergyLevel,
  SubtaskItem,
} from './lib/schedule/types';

export type TaskCategory = 'deep' | 'work' | 'personal' | 'health' | 'errands';

export type TaskPriority = 'high' | 'normal' | 'low';

export type ReminderOffsetMinutes = null | 0 | 5 | 15 | 30;

export type TimelineZoomMinutes = 60 | 30 | 15;

export interface Task {
  id: string;
  title: string;
  notes?: string;
  completed: boolean;
  completedAt?: string;
  priority: TaskPriority;
  category: TaskCategory;
  /** Local YYYY-MM-DD date string, or null if in unscheduled inbox */
  scheduledDate: string | null;
  /** Minutes since midnight (0..1439), or null if unscheduled */
  startMinutes: number | null;
  /** Duration in minutes (snapped to 15m increments) */
  durationMinutes: number;
  /** Minutes before startMinutes to trigger reminder, or null for off */
  reminderMinutesBefore: ReminderOffsetMinutes;
  createdAt: string;
  // Turn 2 / Turn 3 Structured Pro metadata (all optional for backwards compatibility)
  rrule?: string | null;
  dtstartLocal?: string | null;
  timezone?: string;
  seriesId?: string | null;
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

export interface Habit {
  id: string;
  title: string;
  category: TaskCategory;
  /** Assigned timeline/reminder time in minutes since midnight, or null */
  targetTimeMinutes: number | null;
  /** Duration on the daily timeline in minutes (default 30) */
  durationMinutes?: number;
  reminderEnabled: boolean;
  /** Deduplicated local YYYY-MM-DD completion dates */
  completedDates: string[];
  createdAt: string;
  rrule?: string | null;
  /** Optional weekday schedule (0=Sun..6=Sat); omitted or empty means daily */
  weekdays?: number[] | null;
  timezone?: string;
  energyLevel?: EnergyLevel;
  colorToken?: CategoryColorToken;
  iconKey?: string | null;
}

export interface AppSettings {
  dayStartHour: number;
  dayEndHour: number;
  timelineZoomMinutes: TimelineZoomMinutes;
  notificationsEnabled: boolean;
  soundEnabled: boolean;
  theme: 'light' | 'dark';
  timezone?: string;
}

export interface EnergySettingsState {
  enabled: boolean;
  dailyLimit: number;
  warningRatio: number;
  weekdayOverrides: Record<string, number>;
}

export interface ActiveFocusSession {
  taskId: string;
  taskTitle: string;
  totalSeconds: number;
  remainingSeconds: number;
  running: boolean;
}

export type AppTab = 'today' | 'tasks' | 'habits' | 'focus' | 'review' | 'alerts';

export interface DueReminder {
  key: string;
  kind: 'task' | 'habit';
  targetId: string;
  title: string;
  body: string;
  scheduledLabel: string;
  triggerMinutes: number;
}

export interface CreateRequestPayload {
  date: string;
  startTime: number | null;
  durationMinutes: number;
  isAllDay?: boolean;
}

export interface UndoToastItem {
  id: string;
  message: string;
  onUndo: () => void;
}

export interface BlueprintItemSnapshot {
  title: string;
  notes?: string;
  priority: TaskPriority;
  category: TaskCategory;
  startMinutes: number | null;
  durationMinutes: number;
  isAllDay?: boolean;
  energyLevel?: EnergyLevel;
  iconKey?: string | null;
  colorToken?: CategoryColorToken;
  notificationOffsets?: number[];
  subtasks?: SubtaskItem[];
  externalProvider?: 'google' | 'apple_ics' | 'shortcut' | null;
  externalCalendarId?: string | null;
  externalEventId?: string | null;
}

export interface DayBlueprint {
  id: string;
  name: string;
  items: BlueprintItemSnapshot[];
  createdAt: string;
}
