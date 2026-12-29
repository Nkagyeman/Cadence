import type { DueReminder, Habit, Task } from '../types';
import { formatMinutes, getMinutesSinceMidnight, toDateKey } from './date';

/**
 * Checks scheduled tasks for `today` and active daily habits to identify any
 * reminders whose trigger window has arrived (within a 5-minute grace window).
 */
export function findDueReminders(
  tasks: Task[],
  habits: Habit[],
  now: Date,
  dismissedKeys: Set<string>
): DueReminder[] {
  const todayKey = toDateKey(now);
  const currentMinutes = getMinutesSinceMidnight(now);
  const due: DueReminder[] = [];

  for (const task of tasks) {
    if (
      task.completed ||
      task.scheduledDate !== todayKey ||
      task.startMinutes === null ||
      task.reminderMinutesBefore === null
    ) {
      continue;
    }
    const triggerMin = task.startMinutes - task.reminderMinutesBefore;
    if (currentMinutes >= triggerMin && currentMinutes <= task.startMinutes + 5) {
      const key = `task:${task.id}:${todayKey}:${task.startMinutes}:${task.reminderMinutesBefore}`;
      if (!dismissedKeys.has(key)) {
        const leadText =
          task.reminderMinutesBefore === 0
            ? 'Starting now'
            : `Starts in ${task.reminderMinutesBefore} min`;
        due.push({
          key,
          kind: 'task',
          targetId: task.id,
          title: task.title,
          body: `${leadText} (${formatMinutes(task.startMinutes)})`,
          scheduledLabel: formatMinutes(task.startMinutes),
          triggerMinutes: triggerMin,
        });
      }
    }
  }

  for (const habit of habits) {
    if (!habit.reminderEnabled || habit.targetTimeMinutes === null) continue;
    if (habit.completedDates.includes(todayKey)) continue;
    const triggerMin = habit.targetTimeMinutes;
    if (currentMinutes >= triggerMin && currentMinutes <= triggerMin + 5) {
      const key = `habit:${habit.id}:${todayKey}:${triggerMin}`;
      if (!dismissedKeys.has(key)) {
        due.push({
          key,
          kind: 'habit',
          targetId: habit.id,
          title: `Habit: ${habit.title}`,
          body: `Daily check-in scheduled for ${formatMinutes(triggerMin)}`,
          scheduledLabel: formatMinutes(triggerMin),
          triggerMinutes: triggerMin,
        });
      }
    }
  }

  return due.sort((a, b) => a.triggerMinutes - b.triggerMinutes);
}

/**
 * Plays a gentle two-tone chime via Web Audio API without external audio files.
 */
export function playGentleChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.12, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playTone(587.33, 0, 0.28); // D5
    playTone(880, 0.14, 0.38); // A5
    setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, 900);
  } catch {
    // Audio playback blocked before user gesture
  }
}
