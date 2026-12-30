import { Check, ChevronDown, ChevronUp, Minus, Plus, Zap } from 'lucide-react';
import { useState } from 'react';
import {
  getIconComponent,
  resolveColorTokenStyle,
  type DailyEnergySummary,
  type ExpandedOccurrence,
} from '../../lib/schedule';
import type { CreateRequestPayload, EnergySettingsState, Habit } from '../../types';

interface EnergyAndAllDayStripProps {
  selectedDateKey: string;
  energySummary: DailyEnergySummary;
  energySettings: EnergySettingsState;
  allDayOccurrences: ExpandedOccurrence[];
  anytimeHabits: Habit[];
  onUpdateEnergySettings: (patch: Partial<EnergySettingsState>) => void;
  onToggleOccurrenceComplete: (occ: ExpandedOccurrence) => void;
  onOpenOccurrence: (occ: ExpandedOccurrence) => void;
  onToggleAnytimeHabit: (habitId: string, dateKey: string) => void;
  onEditAnytimeHabit: (habit: Habit) => void;
  onRequestCreate: (payload: CreateRequestPayload) => void;
}

const STATUS_COLOR: Record<DailyEnergySummary['status'], string> = {
  ok: '#38A3E0',
  warning: '#D6952A',
  over: '#DF6E6E',
};

export function EnergyAndAllDayStrip({
  selectedDateKey,
  energySummary,
  energySettings,
  allDayOccurrences,
  anytimeHabits,
  onUpdateEnergySettings,
  onToggleOccurrenceComplete,
  onOpenOccurrence,
  onToggleAnytimeHabit,
  onEditAnytimeHabit,
  onRequestCreate,
}: EnergyAndAllDayStripProps) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [expandedAllDay, setExpandedAllDay] = useState(false);

  const ringSize = 44;
  const strokeWidth = 3.5;
  const radius = (ringSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clampedRatio = energySettings.enabled
    ? Math.min(1, Math.max(0, energySummary.ratio))
    : 0;
  const dashOffset = circumference * (1 - clampedRatio);
  const strokeColor = energySettings.enabled
    ? STATUS_COLOR[energySummary.status]
    : '#8AA0B0';

  const totalChipCount = allDayOccurrences.length + anytimeHabits.length;
  const visibleLimit = 4;
  const hasOverflow = totalChipCount > visibleLimit;

  const combinedItems: Array<
    | { kind: 'occ'; occ: ExpandedOccurrence }
    | { kind: 'habit'; habit: Habit }
  > = [
    ...allDayOccurrences.map((occ) => ({ kind: 'occ' as const, occ })),
    ...anytimeHabits.map((habit) => ({ kind: 'habit' as const, habit })),
  ];

  const visibleItems =
    hasOverflow && !expandedAllDay
      ? combinedItems.slice(0, visibleLimit)
      : combinedItems;

  return (
    <section className="energy-allday-strip" aria-label="Daily energy and all-day items">
      {/* Left Anchor: Energy Level Ring */}
      <div className="energy-anchor-wrap">
        <button
          type="button"
          className="energy-ring-btn"
          onClick={() => setPopoverOpen((v) => !v)}
          aria-expanded={popoverOpen}
          aria-label={`Energy budget ${energySummary.usedPoints} of ${energySummary.dailyLimit}`}
        >
          <svg
            width={ringSize}
            height={ringSize}
            viewBox={`0 0 ${ringSize} ${ringSize}`}
            aria-hidden="true"
          >
            <circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={radius}
              fill="none"
              stroke="#E8F4FC"
              strokeWidth={strokeWidth}
            />
            <circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={radius}
              fill="none"
              stroke={strokeColor}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
              style={{ transition: 'stroke-dashoffset 200ms ease-out, stroke 200ms ease-out' }}
            />
            <text
              x="50%"
              y="52%"
              dominantBaseline="middle"
              textAnchor="middle"
              className="tnum"
              style={{
                fontSize: 11,
                fontWeight: 700,
                fill: energySettings.enabled ? '#10202C' : '#8AA0B0',
              }}
            >
              {energySettings.enabled ? Math.round(energySummary.usedPoints) : 'Off'}
            </text>
          </svg>
          <span className="energy-ring-caption tnum">
            {energySettings.enabled
              ? `${Math.round(energySummary.usedPoints)}/${energySummary.dailyLimit}`
              : 'Energy'}
          </span>
        </button>

        {popoverOpen && (
          <>
            <div
              className="popover-clickaway"
              onClick={() => setPopoverOpen(false)}
              aria-hidden="true"
            />
            <div className="energy-popover" role="dialog" aria-label="Energy settings">
              <div className="energy-popover-head">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13.5 }}>
                  <Zap size={14} strokeWidth={1.75} style={{ color: strokeColor }} />
                  Energy Budget
                </span>
                <button
                  type="button"
                  className={`subtle-pill-btn`}
                  style={{ minHeight: 26, padding: '0 10px', fontSize: 11.5 }}
                  onClick={() =>
                    onUpdateEnergySettings({ enabled: !energySettings.enabled })
                  }
                >
                  {energySettings.enabled ? 'Enabled' : 'Paused'}
                </button>
              </div>

              <div className="energy-metrics-row tnum">
                <div>
                  <div className="energy-metric-val" style={{ color: '#DF6E6E' }}>
                    -{energySummary.totalDrain}
                  </div>
                  <div className="energy-metric-lbl">Drain</div>
                </div>
                <div>
                  <div className="energy-metric-val" style={{ color: '#2FA58E' }}>
                    +{energySummary.totalRecharge}
                  </div>
                  <div className="energy-metric-lbl">Recharge</div>
                </div>
                <div>
                  <div className="energy-metric-val" style={{ color: '#10202C' }}>
                    {energySummary.peakUsedPoints}
                  </div>
                  <div className="energy-metric-lbl">Peak</div>
                </div>
              </div>

              <div className="energy-limit-row">
                <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)', fontWeight: 500 }}>
                  Daily Limit
                </span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    className="zoom-step-btn"
                    aria-label="Decrease daily energy limit"
                    onClick={() =>
                      onUpdateEnergySettings({
                        dailyLimit: Math.max(1, energySettings.dailyLimit - 2),
                      })
                    }
                  >
                    <Minus size={13} strokeWidth={1.75} />
                  </button>
                  <span className="tnum" style={{ fontWeight: 700, fontSize: 14, minWidth: 26, textAlign: 'center' }}>
                    {energySettings.dailyLimit}
                  </span>
                  <button
                    type="button"
                    className="zoom-step-btn"
                    aria-label="Increase daily energy limit"
                    onClick={() =>
                      onUpdateEnergySettings({
                        dailyLimit: Math.min(200, energySettings.dailyLimit + 2),
                      })
                    }
                  >
                    <Plus size={13} strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Right Scroll Strip: All-Day Blocks & Anytime Habits */}
      <div className="allday-scroll-col">
        <div className={`allday-items-row ${expandedAllDay ? 'expanded' : ''}`}>
          {visibleItems.map((entry) => {
            if (entry.kind === 'occ') {
              const { occ } = entry;
              const style = resolveColorTokenStyle(occ.colorToken);
              const Icon = getIconComponent(occ.iconKey);
              return (
                <div key={occ.instanceId} className="allday-chip-item">
                  <button
                    type="button"
                    className="allday-circle-btn"
                    style={{
                      backgroundColor: occ.completed ? style.solid : style.wash,
                      color: occ.completed ? '#FFFFFF' : style.deep,
                    }}
                    onClick={() => onToggleOccurrenceComplete(occ)}
                    aria-label={`Toggle all-day ${occ.title}`}
                  >
                    {occ.completed ? (
                      <Check size={15} strokeWidth={2.25} />
                    ) : (
                      <Icon size={15} strokeWidth={1.75} />
                    )}
                  </button>
                  <button
                    type="button"
                    className={`allday-chip-label ${occ.completed ? 'done' : ''}`}
                    onClick={() => onOpenOccurrence(occ)}
                  >
                    {occ.title}
                  </button>
                </div>
              );
            }

            const { habit } = entry;
            const done = habit.completedDates.includes(selectedDateKey);
            const style = resolveColorTokenStyle(habit.colorToken, habit.category);
            const Icon = getIconComponent(habit.iconKey, habit.category);

            return (
              <div key={`anytime-${habit.id}`} className="allday-chip-item">
                <button
                  type="button"
                  className="allday-circle-btn"
                  style={{
                    backgroundColor: done ? style.solid : style.wash,
                    color: done ? '#FFFFFF' : style.deep,
                  }}
                  onClick={() => onToggleAnytimeHabit(habit.id, selectedDateKey)}
                  aria-label={`Toggle habit ${habit.title}`}
                >
                  {done ? (
                    <Check size={15} strokeWidth={2.25} />
                  ) : (
                    <Icon size={15} strokeWidth={1.75} />
                  )}
                </button>
                <button
                  type="button"
                  className={`allday-chip-label ${done ? 'done' : ''}`}
                  onClick={() => onEditAnytimeHabit(habit)}
                >
                  {habit.title}
                </button>
              </div>
            );
          })}

          <div className="allday-chip-item">
            <button
              type="button"
              className="allday-circle-btn allday-add-circle"
              onClick={() =>
                onRequestCreate({
                  date: selectedDateKey,
                  startTime: null,
                  durationMinutes: 60,
                  isAllDay: true,
                })
              }
              aria-label="Add all-day item"
            >
              <Plus size={15} strokeWidth={1.75} />
            </button>
            <span className="allday-chip-label" style={{ color: 'var(--ink-muted)' }}>
              All-day
            </span>
          </div>
        </div>

        {hasOverflow && (
          <button
            type="button"
            className="allday-collapse-btn"
            onClick={() => setExpandedAllDay((v) => !v)}
          >
            {expandedAllDay ? (
              <>
                <ChevronUp size={12} strokeWidth={1.75} />
                <span>Less</span>
              </>
            ) : (
              <>
                <ChevronDown size={12} strokeWidth={1.75} />
                <span className="tnum">+{totalChipCount - visibleLimit}</span>
              </>
            )}
          </button>
        )}
      </div>
    </section>
  );
}
