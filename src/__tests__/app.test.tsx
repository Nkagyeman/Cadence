import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import App from '../App';

describe('Cadence App integration', () => {
  it('renders Today timeline, habits strip, and allows dragging a time block to shift its time', () => {
    Element.prototype.setPointerCapture = vi.fn();

    render(<App />);

    expect(screen.getByRole('button', { name: /Jump to today/i })).toBeInTheDocument();
    expect(screen.getByText('Deep Focus: Project Architecture')).toBeInTheDocument();

    // At 1h zoom (64px/hr), dragging down 64px shifts 9:00 AM -> 10:00 AM
    const dragHandle = screen.getByLabelText(
      'Drag Deep Focus: Project Architecture to another time'
    );
    fireEvent.pointerDown(dragHandle, { pointerId: 1, clientY: 100 });
    fireEvent.pointerMove(dragHandle, { pointerId: 1, clientY: 164 });
    fireEvent.pointerUp(dragHandle, { pointerId: 1, clientY: 164 });

    expect(screen.getByText('10:00 AM – 11:30 AM')).toBeInTheDocument();
  });

  it('zooms timeline from 1h to 30m and 15m intervals', () => {
    render(<App />);

    expect(screen.queryByText('6:15 AM')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '30m' }));
    expect(screen.getByText('6:30 AM')).toBeInTheDocument();
    expect(screen.queryByText('6:15 AM')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '15m' }));
    expect(screen.getByText('6:15 AM')).toBeInTheDocument();
    expect(screen.getByText('6:45 AM')).toBeInTheDocument();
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
  });

  it('automatically displays a habit with an assigned time on the daily timeline', () => {
    render(<App />);

    fireEvent.click(screen.getAllByText('Habits')[0]);
    fireEvent.change(screen.getByLabelText('New habit title'), {
      target: { value: 'Evening Stretch' },
    });
    fireEvent.change(screen.getByLabelText('Habit timeline time'), {
      target: { value: '11:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    // Switch back to Today timeline: Evening Stretch is in the habit strip AND on the timeline at 11:00 AM
    fireEvent.click(screen.getAllByText('Today')[0]);
    expect(screen.getAllByText('Evening Stretch').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('11:00 AM – 11:30 AM')).toBeInTheDocument();
  });

  it('increments habit streak when checking off a daily habit', () => {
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
});
