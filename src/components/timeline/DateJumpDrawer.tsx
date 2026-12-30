import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  expandOccurrences,
  getDayBoundsUtc,
  resolveColorTokenStyle,
  type ScheduledItem,
} from '../../lib/schedule';
import { addDays, getWeekDays, parseDateKey, toDateKey } from '../../utils/date';

interface DateJumpDrawerProps {
  isOpen: boolean;
  selectedDateKey: string;
  todayKey: string;
  timezone: string;
  scheduledItems: ScheduledItem[];
  onSelectDate: (dateKey: string) => void;
  onClose: () => void;
}

type JumpTab = 'month' | 'week';

const WEEKDAY_HEADERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export function DateJumpDrawer({
  isOpen,
  selectedDateKey,
  todayKey,
  timezone,
  scheduledItems,
  onSelectDate,
  onClose,
}: DateJumpDrawerProps) {
  const [tab, setTab] = useState<JumpTab>('month');
  const [viewMonthAnchor, setViewMonthAnchor] = useState<string>(
    () => `${selectedDateKey.slice(0, 7)}-01`
  );

  const monthGrid = useMemo(() => {
    const anchor = parseDateKey(viewMonthAnchor);
    const year = anchor.getFullYear();
    const monthIdx = anchor.getMonth();
    const firstOfMonth = new Date(year, monthIdx, 1, 12, 0, 0, 0);
    const jsDay = firstOfMonth.getDay();
    const leadDays = jsDay === 0 ? 6 : jsDay - 1;
    const gridStart = new Date(firstOfMonth);
    gridStart.setDate(firstOfMonth.getDate() - leadDays);

    const cells: Array<{
      dateKey: string;
      dayNum: number;
      inCurrentMonth: boolean;
    }> = [];
    for (let i = 0; i < 42; i += 1) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      cells.push({
        dateKey: toDateKey(d),
        dayNum: d.getDate(),
        inCurrentMonth: d.getMonth() === monthIdx,
      });
    }

    const labelMonth = firstOfMonth.toLocaleDateString('en-US', { month: 'long' });
    const labelYear = String(year);
    return { cells, labelMonth, labelYear };
  }, [viewMonthAnchor]);

  const monthOccurrencesByDate = useMemo(() => {
    if (!isOpen) return new Map<string, string[]>();
    const firstKey = monthGrid.cells[0]?.dateKey ?? selectedDateKey;
    const lastKey = monthGrid.cells[monthGrid.cells.length - 1]?.dateKey ?? selectedDateKey;
    const startBounds = getDayBoundsUtc(firstKey, timezone);
    const endBounds = getDayBoundsUtc(lastKey, timezone);
    const expanded = expandOccurrences(
      scheduledItems,
      startBounds.startAt,
      endBounds.endAt,
      timezone
    );

    const byDate = new Map<string, string[]>();
    for (const occ of expanded) {
      const dateKey = occ.localStart.slice(0, 10);
      const color = resolveColorTokenStyle(occ.colorToken).solid;
      const list = byDate.get(dateKey) ?? [];
      if (list.length < 3 && !list.includes(color)) {
        byDate.set(dateKey, [...list, color]);
      }
    }
    return byDate;
  }, [isOpen, monthGrid.cells, scheduledItems, selectedDateKey, timezone]);

  const weekOverviewDays = useMemo(() => {
    if (!isOpen || tab !== 'week') return [];
    const days = getWeekDays(selectedDateKey);
    return days.map((day) => {
      const bounds = getDayBoundsUtc(day.dateKey, timezone);
      const occs = expandOccurrences(
        scheduledItems,
        bounds.startAt,
        bounds.endAt,
        timezone
      ).filter((o) => !o.isAllDay);
      return {
        ...day,
        dayStartMs: bounds.startMs,
        dayDurationMin: bounds.durationMinutes,
        occs,
      };
    });
  }, [isOpen, tab, selectedDateKey, scheduledItems, timezone]);

  if (!isOpen) return null;

  const shiftMonth = (delta: number) => {
    const anchor = parseDateKey(viewMonthAnchor);
    const next = new Date(anchor.getFullYear(), anchor.getMonth() + delta, 1, 12, 0, 0, 0);
    setViewMonthAnchor(toDateKey(next));
  };

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Jump to date"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-panel date-jump-panel">
        <div className="sheet-header">
          <div className="segmented" role="tablist" aria-label="Calendar view mode">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'month'}
              className={`seg-btn ${tab === 'month' ? 'active' : ''}`}
              onClick={() => setTab('month')}
            >
              Month
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'week'}
              className={`seg-btn ${tab === 'week' ? 'active' : ''}`}
              onClick={() => setTab('week')}
            >
              Week
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="today-pill-btn"
              onClick={() => {
                onSelectDate(todayKey);
                onClose();
              }}
            >
              Today
            </button>
            <button
              type="button"
              className="header-icon-btn"
              onClick={onClose}
              aria-label="Close calendar"
            >
              <X size={18} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {tab === 'month' ? (
          <div>
            <div className="jump-month-bar">
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                <span style={{ fontSize: 18, fontWeight: 700, color: 'var(--ink-primary)' }}>
                  {monthGrid.labelMonth}
                </span>
                <span className="tnum" style={{ fontSize: 18, fontWeight: 700, color: 'var(--sky-primary)' }}>
                  {monthGrid.labelYear}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="header-icon-btn"
                  aria-label="Previous month"
                  onClick={() => shiftMonth(-1)}
                >
                  <ChevronLeft size={17} strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  className="header-icon-btn"
                  aria-label="Next month"
                  onClick={() => shiftMonth(1)}
                >
                  <ChevronRight size={17} strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div className="jump-weekday-row">
              {WEEKDAY_HEADERS.map((lbl, idx) => (
                <div key={idx} className="jump-weekday-cell">
                  {lbl}
                </div>
              ))}
            </div>

            <div className="jump-month-grid">
              {monthGrid.cells.map((cell) => {
                const isSelected = cell.dateKey === selectedDateKey;
                const isToday = cell.dateKey === todayKey;
                const dots = monthOccurrencesByDate.get(cell.dateKey) ?? [];
                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    className={`jump-day-cell ${isSelected ? 'selected' : ''} ${
                      isToday ? 'today' : ''
                    } ${!cell.inCurrentMonth ? 'outside' : ''}`}
                    onClick={() => {
                      onSelectDate(cell.dateKey);
                      onClose();
                    }}
                  >
                    <span className="jump-day-num tnum">{cell.dayNum}</span>
                    <span className="jump-day-dots" aria-hidden="true">
                      {dots.map((c) => (
                        <span
                          key={c}
                          className="week-day-dot"
                          style={{ backgroundColor: isSelected ? '#FFFFFF' : c }}
                        />
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div>
            <div className="jump-month-bar">
              <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                Tap any day column to jump
              </span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="header-icon-btn"
                  aria-label="Previous week overview"
                  onClick={() => onSelectDate(addDays(selectedDateKey, -7))}
                >
                  <ChevronLeft size={17} strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  className="header-icon-btn"
                  aria-label="Next week overview"
                  onClick={() => onSelectDate(addDays(selectedDateKey, 7))}
                >
                  <ChevronRight size={17} strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div className="week-overview-grid">
              {weekOverviewDays.map((day) => {
                const isSelected = day.dateKey === selectedDateKey;
                const isToday = day.dateKey === todayKey;
                return (
                  <button
                    key={day.dateKey}
                    type="button"
                    className={`week-overview-col ${isSelected ? 'selected' : ''}`}
                    onClick={() => {
                      onSelectDate(day.dateKey);
                      onClose();
                    }}
                  >
                    <div className="week-overview-head">
                      <span className="week-day-name">{day.shortLabel}</span>
                      <span
                        className={`week-overview-num tnum ${isSelected ? 'selected' : ''} ${
                          isToday ? 'today' : ''
                        }`}
                      >
                        {day.dayNumber}
                      </span>
                    </div>
                    <div className="week-overview-track">
                      {day.occs.map((occ) => {
                        const startMin = Math.max(
                          360,
                          (occ.startMs - day.dayStartMs) / 60000
                        );
                        const durMin = Math.max(20, occ.durationMinutes);
                        const topPct = Math.min(
                          95,
                          Math.max(0, ((startMin - 360) / (18 * 60)) * 100)
                        );
                        const heightPct = Math.max(
                          4,
                          Math.min(100 - topPct, (durMin / (18 * 60)) * 100)
                        );
                        const style = resolveColorTokenStyle(occ.colorToken);
                        return (
                          <div
                            key={occ.instanceId}
                            className="week-mini-capsule"
                            title={occ.title}
                            style={{
                              top: `${topPct}%`,
                              height: `${heightPct}%`,
                              backgroundColor: style.wash,
                              borderLeft: `2.5px solid ${style.solid}`,
                            }}
                          />
                        );
                      })}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
