import type { HabitHeatmapCell } from '../../lib/habits/streaks';

interface HabitHeatmapProps {
  cells: HabitHeatmapCell[];
  accentColor: string;
  onToggleDate?: (dateKey: string) => void;
}

/**
 * 12-week (84-day) sky-blue dot-matrix consistency heatmap.
 * Groups chronological cells into columns of 7 days (oldest left -> newest right).
 */
export function HabitHeatmap({
  cells,
  accentColor,
  onToggleDate,
}: HabitHeatmapProps) {
  const columns: HabitHeatmapCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    columns.push(cells.slice(i, i + 7));
  }

  return (
    <div
      className="habit-heatmap-grid"
      role="grid"
      aria-label={`${cells.length}-day consistency matrix`}
    >
      {columns.map((week, colIdx) => (
        <div key={colIdx} className="habit-heatmap-col">
          {week.map((cell) => {
            const isCompleted = cell.status === 'completed';
            const isTodayPending = cell.status === 'today_pending';
            const isUnscheduled = cell.status === 'unscheduled';

            const bg = isCompleted
              ? accentColor
              : isUnscheduled
                ? '#F4F9FD'
                : '#E8F4FC';

            const border = isTodayPending
              ? `1.5px solid ${accentColor}`
              : isCompleted
                ? `1px solid ${accentColor}`
                : '1px solid transparent';

            return (
              <button
                key={cell.dateKey}
                type="button"
                className="habit-heatmap-dot"
                style={{
                  backgroundColor: bg,
                  border,
                  opacity: isUnscheduled ? 0.45 : 1,
                }}
                title={`${cell.dateKey}: ${cell.status.replace('_', ' ')}`}
                aria-label={`${cell.dateKey}: ${cell.status.replace('_', ' ')}`}
                onClick={() => onToggleDate?.(cell.dateKey)}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}
