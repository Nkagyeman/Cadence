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
}

export interface AppSettings {
  dayStartHour: number;
  dayEndHour: number;
  timelineZoomMinutes: TimelineZoomMinutes;
  notificationsEnabled: boolean;
  soundEnabled: boolean;
  theme: 'light' | 'dark';
}

export interface ActiveFocusSession {
  taskId: string;
  taskTitle: string;
  totalSeconds: number;
  remainingSeconds: number;
  running: boolean;
}

export type AppTab = 'today' | 'tasks' | 'habits' | 'alerts';

export interface DueReminder {
  key: string;
  kind: 'task' | 'habit';
  targetId: string;
  title: string;
  body: string;
  scheduledLabel: string;
  triggerMinutes: number;
}
