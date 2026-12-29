import type {
  AppSettings,
  ReminderOffsetMinutes,
  TaskCategory,
  TaskPriority,
  TimelineZoomMinutes,
} from './types';

export const CATEGORY_META: Record<
  TaskCategory,
  { label: string; color: string; tintLight: string; tintDark: string }
> = {
  work: {
    label: 'Work',
    color: '#38A3E0',
    tintLight: 'rgba(56, 163, 224, 0.13)',
    tintDark: 'rgba(56, 163, 224, 0.13)',
  },
  deep: {
    label: 'Deep Work',
    color: '#5B7CFA',
    tintLight: 'rgba(91, 124, 250, 0.13)',
    tintDark: 'rgba(91, 124, 250, 0.13)',
  },
  health: {
    label: 'Fitness',
    color: '#2FA58E',
    tintLight: 'rgba(47, 165, 142, 0.13)',
    tintDark: 'rgba(47, 165, 142, 0.13)',
  },
  errands: {
    label: 'Errands',
    color: '#D6952A',
    tintLight: 'rgba(214, 149, 42, 0.13)',
    tintDark: 'rgba(214, 149, 42, 0.13)',
  },
  personal: {
    label: 'Study',
    color: '#8673D6',
    tintLight: 'rgba(134, 115, 214, 0.13)',
    tintDark: 'rgba(134, 115, 214, 0.13)',
  },
};

export const PRIORITY_META: Record<TaskPriority, { label: string; dotColor: string }> = {
  high: { label: 'Urgent', dotColor: '#DF6E6E' },
  normal: { label: 'Normal', dotColor: '#38A3E0' },
  low: { label: 'Low', dotColor: '#8AA0B0' },
};

export const DURATION_OPTIONS = [15, 30, 45, 60, 90, 120];

export const REMINDER_OPTIONS: { value: ReminderOffsetMinutes; label: string }[] = [
  { value: null, label: 'Off' },
  { value: 0, label: 'At time' },
  { value: 5, label: '5m before' },
  { value: 15, label: '15m before' },
  { value: 30, label: '30m before' },
];

export const ZOOM_PIXELS_PER_HOUR: Record<TimelineZoomMinutes, number> = {
  60: 64,
  30: 112,
  15: 192,
};

export const DEFAULT_SETTINGS: AppSettings = {
  dayStartHour: 6,
  dayEndHour: 23,
  timelineZoomMinutes: 60,
  notificationsEnabled: false,
  soundEnabled: true,
  theme: 'light',
};
