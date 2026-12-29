import type { Habit, Task } from '../types';
import { addDays, toDateKey } from '../utils/date';

export function createSeedData(now: Date = new Date()): { tasks: Task[]; habits: Habit[] } {
  const today = toDateKey(now);
  const created = now.toISOString();

  const tasks: Task[] = [
    {
      id: 'seed-task-1',
      title: 'Deep Focus: Project Architecture',
      notes: 'Draft core milestones and block off distractions.',
      completed: false,
      priority: 'high',
      category: 'deep',
      scheduledDate: today,
      startMinutes: 9 * 60,
      durationMinutes: 90,
      reminderMinutesBefore: 15,
      createdAt: created,
    },
    {
      id: 'seed-task-2',
      title: 'Midday Walk & Lunch',
      notes: 'Step away from screens for 30 minutes.',
      completed: false,
      priority: 'normal',
      category: 'health',
      scheduledDate: today,
      startMinutes: 12 * 60 + 30,
      durationMinutes: 45,
      reminderMinutesBefore: 10 as never, // normalized below to 15 or 5
      createdAt: created,
    },
    {
      id: 'seed-task-3',
      title: 'Inbox Zero & Client Follow-ups',
      completed: false,
      priority: 'normal',
      category: 'work',
      scheduledDate: today,
      startMinutes: 15 * 60,
      durationMinutes: 60,
      reminderMinutesBefore: 15,
      createdAt: created,
    },
    {
      id: 'seed-task-4',
      title: 'Pick up groceries for dinner',
      completed: false,
      priority: 'low',
      category: 'errands',
      scheduledDate: null,
      startMinutes: null,
      durationMinutes: 45,
      reminderMinutesBefore: 15,
      createdAt: created,
    },
    {
      id: 'seed-task-5',
      title: 'Review weekly budget & bills',
      completed: false,
      priority: 'high',
      category: 'personal',
      scheduledDate: null,
      startMinutes: null,
      durationMinutes: 30,
      reminderMinutesBefore: 15,
      createdAt: created,
    },
  ];

  // Ensure valid reminder offset type
  tasks[1].reminderMinutesBefore = 5;

  const habits: Habit[] = [
    {
      id: 'seed-habit-1',
      title: 'Morning Hydration + Sunlight',
      category: 'health',
      targetTimeMinutes: 8 * 60,
      durationMinutes: 30,
      reminderEnabled: true,
      completedDates: [
        addDays(today, -6),
        addDays(today, -5),
        addDays(today, -4),
        addDays(today, -3),
        addDays(today, -2),
        addDays(today, -1),
      ],
      createdAt: created,
    },
    {
      id: 'seed-habit-2',
      title: '25m Movement or Workout',
      category: 'health',
      targetTimeMinutes: 17 * 60 + 30,
      durationMinutes: 30,
      reminderEnabled: true,
      completedDates: [
        addDays(today, -4),
        addDays(today, -3),
        addDays(today, -2),
        addDays(today, -1),
      ],
      createdAt: created,
    },
    {
      id: 'seed-habit-3',
      title: 'Read 15 Pages Before Bed',
      category: 'personal',
      targetTimeMinutes: 21 * 60 + 30,
      durationMinutes: 30,
      reminderEnabled: true,
      completedDates: [addDays(today, -9), addDays(today, -8), addDays(today, -2), addDays(today, -1)],
      createdAt: created,
    },
  ];

  return { tasks, habits };
}
