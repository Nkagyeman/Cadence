import { Calendar, Check, Clock, Inbox, Sparkles, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  computeAutoFitPlan,
  getIconComponent,
  minutesToHHMM,
  resolveColorTokenStyle,
  type OverdueOccurrenceItem,
  type TimeBlockInput,
} from '../../lib/schedule';
import { formatDuration } from '../../utils/date';

interface ReplanSheetProps {
  isOpen: boolean;
  todayKey: string;
  timezone: string;
  overdueItems: OverdueOccurrenceItem[];
  todayBusyBlocks: TimeBlockInput[];
  dayStartHour: number;
  dayEndHour: number;
  onClose: () => void;
  onAutoFitSingle: (item: OverdueOccurrenceItem, startMinutes: number) => void;
  onAutoFitAll: (
    assignments: Array<{ item: OverdueOccurrenceItem; startMinutes: number }>
  ) => void;
  onPickTime: (item: OverdueOccurrenceItem) => void;
  onMoveTomorrow: (item: OverdueOccurrenceItem) => void;
  onMoveToInbox: (item: OverdueOccurrenceItem) => void;
  onDoneOrSkip: (item: OverdueOccurrenceItem) => void;
}

export function ReplanSheet({
  isOpen,
  todayKey,
  timezone,
  overdueItems,
  todayBusyBlocks,
  dayStartHour,
  dayEndHour,
  onClose,
  onAutoFitSingle,
  onAutoFitAll,
  onPickTime,
  onMoveTomorrow,
  onMoveToInbox,
  onDoneOrSkip,
}: ReplanSheetProps) {
  const [previewAll, setPreviewAll] = useState(false);

  const proposals = useMemo(() => {
    if (!isOpen || overdueItems.length === 0) return new Map<string, number | null>();
    const plan = computeAutoFitPlan(
      overdueItems.map((o) => ({ key: o.key, durationMinutes: o.durationMinutes })),
      todayBusyBlocks,
      todayKey,
      timezone,
      dayStartHour,
      dayEndHour
    );
    return new Map(plan.map((p) => [p.key, p.proposedStartMinutes]));
  }, [isOpen, overdueItems, todayBusyBlocks, todayKey, timezone, dayStartHour, dayEndHour]);

  if (!isOpen) return null;

  const readyAssignments = overdueItems
    .map((item) => ({
      item,
      startMinutes: proposals.get(item.key) ?? null,
    }))
    .filter((x): x is { item: OverdueOccurrenceItem; startMinutes: number } => x.startMinutes !== null);

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Replan unfinished tasks"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-panel sheet-panel-sticky">
        <div className="sheet-grab-handle" aria-hidden="true" />

        <div className="sheet-header">
          <div>
            <h2 className="sheet-title">Replan</h2>
            <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              {overdueItems.length} unfinished from earlier
            </div>
          </div>
          <button
            type="button"
            className="header-icon-btn"
            onClick={onClose}
            aria-label="Close replan"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <div className="sheet-scroll-body">
          {overdueItems.length === 0 ? (
            <div className="empty-state">
              <span>All caught up — zero overdue tasks.</span>
            </div>
          ) : (
            <div className="flat-list">
              {overdueItems.map((item) => {
                const style = resolveColorTokenStyle(
                  item.task.colorToken,
                  item.task.category
                );
                const Icon = getIconComponent(item.task.iconKey, item.task.category);
                const proposedMin = proposals.get(item.key) ?? null;

                return (
                  <div key={item.key} className="replan-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span
                        className="allday-circle-btn"
                        style={{
                          width: 32,
                          height: 32,
                          backgroundColor: style.wash,
                          color: style.deep,
                          cursor: 'default',
                          flexShrink: 0,
                        }}
                      >
                        <Icon size={15} strokeWidth={1.75} />
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="task-row-title" style={{ fontSize: 14.5 }}>
                          {item.task.title}
                        </div>
                        <div className="task-row-meta tnum" style={{ marginTop: 2 }}>
                          <span>
                            From {item.scheduledDate} · {minutesToHHMM(item.startMinutes)}
                          </span>
                          <span>· {formatDuration(item.durationMinutes)}</span>
                          {previewAll && proposedMin !== null && (
                            <span style={{ color: 'var(--sky-deep)', fontWeight: 600 }}>
                              → Today {minutesToHHMM(proposedMin)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="chip-row">
                      {proposedMin !== null && (
                        <button
                          type="button"
                          className="subtle-pill-btn tnum"
                          onClick={() => onAutoFitSingle(item, proposedMin)}
                        >
                          <Sparkles size={12} strokeWidth={1.75} />
                          <span>Auto-fit → {minutesToHHMM(proposedMin)}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="chip-btn"
                        style={{ background: 'var(--bg-subtle)' }}
                        onClick={() => onPickTime(item)}
                      >
                        <Clock size={12} strokeWidth={1.75} />
                        <span>Pick time</span>
                      </button>
                      <button
                        type="button"
                        className="chip-btn"
                        style={{ background: 'var(--bg-subtle)' }}
                        onClick={() => onMoveTomorrow(item)}
                      >
                        <Calendar size={12} strokeWidth={1.75} />
                        <span>Tomorrow</span>
                      </button>
                      <button
                        type="button"
                        className="chip-btn"
                        style={{ background: 'var(--bg-subtle)' }}
                        onClick={() => onMoveToInbox(item)}
                      >
                        <Inbox size={12} strokeWidth={1.75} />
                        <span>Inbox</span>
                      </button>
                      <button
                        type="button"
                        className="chip-btn"
                        style={{ background: 'var(--bg-subtle)' }}
                        onClick={() => onDoneOrSkip(item)}
                      >
                        <Check size={12} strokeWidth={1.75} />
                        <span>{item.task.rrule ? 'Skip' : 'Done'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="sheet-sticky-footer">
          <button type="button" className="ghost-btn" onClick={onClose}>
            Close
          </button>

          {readyAssignments.length > 0 && (
            previewAll ? (
              <button
                type="button"
                className="sky-btn"
                onClick={() => {
                  onAutoFitAll(readyAssignments);
                  onClose();
                }}
              >
                Confirm {readyAssignments.length} slots
              </button>
            ) : (
              <button
                type="button"
                className="sky-btn"
                onClick={() => setPreviewAll(true)}
              >
                Auto-fit all remaining
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
}
