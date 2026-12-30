import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import type { Habit, Task } from '../types';
import { addDays, toDateKey } from '../utils/date';

describe('Cadence App integration', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('starts completely fresh with zero filler data and strips legacy seed items while keeping real tasks', () => {
    const today = toDateKey();
    render(<App />);
    expect(screen.queryByText('Deep Focus: Project Architecture')).not.toBeInTheDocument();
    expect(screen.queryByText('Q1 Roadmap Review')).not.toBeInTheDocument();
    expect(screen.queryByText('Inbox Zero & Client Follow-ups')).not.toBeInTheDocument();
    expect(screen.queryByText('Pick up groceries for dinner')).not.toBeInTheDocument();

    // Simulate returning browser holding legacy seed items + a real user task
    window.localStorage.clear();
    window.localStorage.setItem(
      'cadence.tasks.v1',
      JSON.stringify([
        {
          id: 'seed-task-1',
          title: 'Deep Focus: Project Architecture',
          completed: false,
          priority: 'high',
          category: 'deep',
          scheduledDate: today,
          startMinutes: 540,
          durationMinutes: 90,
          reminderMinutesBefore: 15,
          createdAt: new Date().toISOString(),
        },
        {
          id: 'user-task-1',
          title: 'My Real Task',
          completed: false,
          priority: 'normal',
          category: 'work',
          scheduledDate: today,
          startMinutes: 600,
          durationMinutes: 60,
          reminderMinutesBefore: null,
          createdAt: new Date().toISOString(),
        },
      ])
    );

    render(<App />);
    expect(screen.queryByText('Deep Focus: Project Architecture')).not.toBeInTheDocument();
    expect(screen.getByText('My Real Task')).toBeInTheDocument();
  });

  it('renders VerticalTimeline, EnergyAndAllDayStrip, and drags a block in 15m increments (90px/hr)', () => {
    Element.prototype.setPointerCapture = vi.fn();
    const today = toDateKey();
    const sampleTask: Task = {
      id: 'fixture-task-1',
      title: 'Deep Focus: Project Architecture',
      completed: false,
      priority: 'high',
      category: 'deep',
      scheduledDate: today,
      startMinutes: 9 * 60,
      durationMinutes: 90,
      reminderMinutesBefore: 15,
      energyLevel: -3,
      iconKey: 'brain',
      colorToken: 'indigo',
      createdAt: new Date().toISOString(),
    };
    window.localStorage.setItem('cadence.seed_purged.v1', '1');
    window.localStorage.setItem('cadence.tasks.v1', JSON.stringify([sampleTask]));

    render(<App />);

    expect(screen.getByRole('button', { name: /Open calendar for/i })).toBeInTheDocument();
    expect(screen.getByText('Deep Focus: Project Architecture')).toBeInTheDocument();
    expect(screen.getByLabelText(/Energy budget/i)).toBeInTheDocument();

    // At 90px/hr (1.5px/min), dragging down 90px shifts 09:00 -> 10:00
    const dragHandle = screen.getByLabelText(
      'Drag Deep Focus: Project Architecture to another time'
    );
    fireEvent.pointerDown(dragHandle, { pointerId: 1, clientY: 100 });
    fireEvent.pointerMove(dragHandle, { pointerId: 1, clientY: 190 });
    fireEvent.pointerUp(dragHandle, { pointerId: 1, clientY: 190 });

    expect(screen.getByText('10:00–11:30')).toBeInTheDocument();
    expect(screen.getByText('Moved to 10:00')).toBeInTheDocument();
  });

  it('opens DateJumpDrawer from header and switches between Month and Week tabs', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: /Open calendar for/i }));
    expect(screen.getByRole('dialog', { name: 'Jump to date' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Week' }));
    expect(screen.getByText('Tap any day column to jump')).toBeInTheDocument();
  });

  it('chains the next added task to start where the previous task ended (6-7 -> 7)', () => {
    render(<App />);

    // Open New Task sheet on Today view
    fireEvent.click(screen.getByRole('button', { name: 'New task or time block' }));
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Morning Planning' },
    });
    fireEvent.change(screen.getByLabelText('Start Time'), {
      target: { value: '06:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add Task' }));

    // Re-open Add modal: start time should automatically be 07:00
    fireEvent.click(screen.getByRole('button', { name: 'New task or time block' }));
    expect(screen.getByLabelText('Start Time')).toHaveValue('07:00');

    // Now pick 18:00 via the wheel option (18:00-19:00) and save -> next modal opens at 19:00
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Evening Review' },
    });
    fireEvent.click(screen.getByRole('option', { name: '18:00' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Task' }));

    fireEvent.click(screen.getByRole('button', { name: 'New task or time block' }));
    expect(screen.getByLabelText('Start Time')).toHaveValue('19:00');
  });

  it('automatically displays a habit with an assigned time on the vertical timeline', () => {
    render(<App />);

    fireEvent.click(screen.getAllByText('Habits')[0]);
    fireEvent.change(screen.getByLabelText('New habit title'), {
      target: { value: 'Evening Stretch' },
    });
    fireEvent.change(screen.getByLabelText('Habit timeline time'), {
      target: { value: '11:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    // Switch back to Today timeline: Evening Stretch is rendered on the vertical timeline at 11:00–11:30
    fireEvent.click(screen.getAllByText('Today')[0]);
    expect(screen.getByText('Evening Stretch')).toBeInTheDocument();
    expect(screen.getByText('11:00–11:30')).toBeInTheDocument();
  });

  it('increments habit streak when checking off a daily habit', () => {
    const today = toDateKey();
    const sampleHabit: Habit = {
      id: 'fixture-habit-1',
      title: 'Morning Hydration + Sunlight',
      category: 'health',
      targetTimeMinutes: 8 * 60,
      durationMinutes: 30,
      reminderEnabled: true,
      energyLevel: 1,
      iconKey: 'droplet',
      colorToken: 'mint',
      rrule: 'FREQ=DAILY',
      completedDates: [
        addDays(today, -6),
        addDays(today, -5),
        addDays(today, -4),
        addDays(today, -3),
        addDays(today, -2),
        addDays(today, -1),
      ],
      createdAt: new Date().toISOString(),
    };
    window.localStorage.setItem('cadence.seed_purged.v1', '1');
    window.localStorage.setItem('cadence.habits.v1', JSON.stringify([sampleHabit]));

    render(<App />);

    fireEvent.click(screen.getAllByText('Habits')[0]);

    expect(screen.getByText('6d')).toBeInTheDocument();
    expect(screen.getByText('Best 6d')).toBeInTheDocument();
    const checkBtn = screen.getByLabelText(
      'Check in Morning Hydration + Sunlight for today'
    );
    fireEvent.click(checkBtn);
    expect(screen.getByText('7d')).toBeInTheDocument();
    expect(screen.getByText('Best 7d')).toBeInTheDocument();
  });

  it('creates a new task in Tasks view and displays Test Reminder toast in Alerts', () => {
    render(<App />);

    fireEvent.click(screen.getAllByText('Tasks')[0]);
    const input = screen.getByLabelText('New task title');
    fireEvent.change(input, { target: { value: 'Call dentist' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('Call dentist')).toBeInTheDocument();

    fireEvent.click(screen.getAllByText('Alerts')[0]);
    fireEvent.click(screen.getByRole('button', { name: /Test Alert/i }));
    expect(screen.getByText('Test Reminder')).toBeInTheDocument();
  });

  it('schedules AI Intake future-dated tasks onto that future day and switches timeline view there', async () => {
    render(<App />);

    fireEvent.click(screen.getByLabelText('Open AI Intake'));
    const input = screen.getByLabelText('Brain dump text');
    fireEvent.change(input, { target: { value: 'Lunch 12:30-2:30 on new years' } });

    fireEvent.click(screen.getByRole('button', { name: /Preview Tasks/i }));

    await screen.findByText(/Add 1 Task/i);
    expect(screen.getByLabelText('Draft title')).toHaveValue('Lunch');
    expect(screen.getByText(/Fri, 1 Jan 2027 · 12:30–14:30 \(2h\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Add 1 Task/i }));

    expect(screen.getByText(/Added 1 task · Fri, 1 Jan 2027/i)).toBeInTheDocument();
    expect(screen.getByText('Lunch')).toBeInTheDocument();
  });
});
