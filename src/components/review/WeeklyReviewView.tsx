import { ArrowRight, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { FocusSessionLog } from '../../lib/focus/timer';
import {
  computeWeeklyReview,
  formatMinutesHours,
  getWeekStartMonday,
} from '../../lib/review/weekly';
import { COLOR_TOKEN_STYLES, type ScheduledItem } from '../../lib/schedule';
import type { EnergySettingsState, Habit } from '../../types';
import { addDays, parseDateKey } from '../../utils/date';

interface WeeklyReviewViewProps {
  selectedDateKey: string;
  todayKey: string;
  timezone: string;
  scheduledItems: ScheduledItem[];
  habits: Habit[];
  focusLogs: FocusSessionLog[];
  energySettings: EnergySettingsState;
  onOpenReplan?: () => void;
  onOpenHabits?: () => void;
}

function formatWeekRangeTitle(startKey: string, endKey: string): string {
  const start = parseDateKey(startKey);
  const end = parseDateKey(endKey);
  const sStr = start.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
  const eStr = end.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
  return `${sStr} – ${eStr}`;
}

export function WeeklyReviewView({
  selectedDateKey,
  todayKey,
  timezone,
  scheduledItems,
  habits,
  focusLogs,
  energySettings,
  onOpenReplan,
  onOpenHabits,
}: WeeklyReviewViewProps) {
  const currentWeekMonday = useMemo(
    () => getWeekStartMonday(todayKey),
    [todayKey]
  );

  const [weekStartKey, setWeekStartKey] = useState<string>(() =>
    getWeekStartMonday(selectedDateKey)
  );
  const [selectedDayIdx, setSelectedDayIdx] = useState<number | null>(null);

  const review = useMemo(
    () =>
      computeWeeklyReview({
        weekStartDateKey: weekStartKey,
        timezone,
        scheduledItems,
        habits,
        focusLogs,
        energySettings,
      }),
    [weekStartKey, timezone, scheduledItems, habits, focusLogs, energySettings]
  );

  const maxMinutesScale = useMemo(() => {
    const peak = Math.max(60, ...review.days.map((d) => d.plannedMinutes));
    return Math.ceil(peak / 60) * 60;
  }, [review.days]);

  const maxEnergyScale = useMemo(() => {
    const peak = Math.max(
      energySettings.dailyLimit || 20,
      ...review.days.map((d) => d.energyUsed),
      ...review.days.map((d) => d.energyLimit)
    );
    return Math.max(20, Math.ceil(peak / 5) * 5);
  }, [review.days, energySettings.dailyLimit]);

  const activeDayMetric =
    selectedDayIdx !== null ? review.days[selectedDayIdx] ?? null : null;

  return (
    <div className="review-screen">
      {/* Week Header Controls */}
      <div className="review-week-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="week-nav-btn"
            aria-label="Previous week"
            onClick={() => {
              setWeekStartKey((k) => addDays(k, -7));
              setSelectedDayIdx(null);
            }}
          >
            <ChevronLeft size={16} strokeWidth={1.75} />
          </button>
          <span className="review-week-range tnum">
            {formatWeekRangeTitle(review.weekStartDateKey, review.weekEndDateKey)}
          </span>
          <button
            type="button"
            className="week-nav-btn"
            aria-label="Next week"
            onClick={() => {
              setWeekStartKey((k) => addDays(k, 7));
              setSelectedDayIdx(null);
            }}
          >
            <ChevronRight size={16} strokeWidth={1.75} />
          </button>
        </div>

        {weekStartKey !== currentWeekMonday && (
          <button
            type="button"
            className="today-pill-btn"
            onClick={() => {
              setWeekStartKey(currentWeekMonday);
              setSelectedDayIdx(null);
            }}
          >
            This week
          </button>
        )}
      </div>

      {/* Inline Tabular Summary Strip (No KPI Card Grids) */}
      <div className="review-inline-stats">
        <div className="review-stat-col">
          <span className="review-stat-value tnum">
            {formatMinutesHours(review.totals.plannedMinutes)}
          </span>
          <span className="review-stat-label">Planned</span>
        </div>
        <div className="review-stat-col">
          <span className="review-stat-value tnum" style={{ color: 'var(--sky-deep)' }}>
            {formatMinutesHours(review.totals.completedMinutes)}
          </span>
          <span className="review-stat-label">Completed</span>
        </div>
        <div className="review-stat-col">
          <span className="review-stat-value tnum">
            {review.totals.completionRate}%
          </span>
          <span className="review-stat-label">Completion</span>
        </div>
        <div className="review-stat-col">
          <span className="review-stat-value tnum">
            {formatMinutesHours(review.totals.totalFocusMinutes)}
          </span>
          <span className="review-stat-label">Focus</span>
        </div>
      </div>

      {/* Daily Hours SVG Chart */}
      <section className="review-section">
        <div className="review-section-head">
          <span className="settings-section-kicker">Daily Hours (Planned vs Completed)</span>
          {activeDayMetric && (
            <span className="review-hover-readout tnum">
              {activeDayMetric.weekdayLabel}:{' '}
              {formatMinutesHours(activeDayMetric.completedMinutes)} /{' '}
              {formatMinutesHours(activeDayMetric.plannedMinutes)}
            </span>
          )}
        </div>

        <div className="review-chart-wrap">
          <svg
            viewBox="0 0 350 132"
            className="review-svg-chart"
            role="img"
            aria-label="Daily planned and completed hours bar chart"
          >
            {[0.25, 0.5, 0.75, 1].map((frac) => {
              const y = 104 - frac * 84;
              return (
                <line
                  key={frac}
                  x1="10"
                  x2="340"
                  y1={y}
                  y2={y}
                  stroke="#DCEAF4"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
              );
            })}

            {review.days.map((day, idx) => {
              const colX = 18 + idx * 46;
              const barW = 28;
              const plannedH = (day.plannedMinutes / maxMinutesScale) * 84;
              const completedH = (day.completedMinutes / maxMinutesScale) * 84;
              const isSelected = selectedDayIdx === idx;

              return (
                <g
                  key={day.dateKey}
                  style={{ cursor: 'pointer' }}
                  onClick={() =>
                    setSelectedDayIdx((prev) => (prev === idx ? null : idx))
                  }
                >
                  <rect
                    x={colX}
                    y={104 - Math.max(2, plannedH)}
                    width={barW}
                    height={Math.max(2, plannedH)}
                    rx={6}
                    fill="#E8F4FC"
                  />
                  {completedH > 0 && (
                    <rect
                      x={colX}
                      y={104 - completedH}
                      width={barW}
                      height={completedH}
                      rx={6}
                      fill={isSelected ? '#1D7CB8' : '#38A3E0'}
                    />
                  )}
                  <text
                    x={colX + barW / 2}
                    y={122}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight={isSelected ? '700' : '500'}
                    fill={isSelected ? '#1D7CB8' : '#5B7384'}
                  >
                    {day.weekdayLabel}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>

      {/* Daily Energy Balance SVG Chart */}
      <section className="review-section">
        <div className="review-section-head">
          <span className="settings-section-kicker">Daily Energy Balance</span>
          <span className="review-hover-readout tnum">
            Avg {review.totals.avgEnergyUsed} / {energySettings.dailyLimit} pts
          </span>
        </div>

        <div className="review-chart-wrap">
          <svg
            viewBox="0 0 350 126"
            className="review-svg-chart"
            role="img"
            aria-label="Daily energy usage against daily budget chart"
          >
            {(() => {
              const limitRatio = Math.min(
                1,
                (energySettings.dailyLimit || 20) / maxEnergyScale
              );
              const limitY = 98 - limitRatio * 78;
              return (
                <>
                  <line
                    x1="10"
                    x2="340"
                    y1={limitY}
                    y2={limitY}
                    stroke="#8AA0B0"
                    strokeWidth="1"
                    strokeDasharray="4 3"
                  />
                  <text
                    x="338"
                    y={Math.max(12, limitY - 4)}
                    textAnchor="end"
                    fontSize="9.5"
                    fill="#5B7384"
                  >
                    Limit {energySettings.dailyLimit}
                  </text>
                </>
              );
            })()}

            {review.days.map((day, idx) => {
              const colX = 20 + idx * 46;
              const barW = 24;
              const ratio = Math.min(1, day.energyUsed / maxEnergyScale);
              const barH = Math.max(day.energyUsed > 0 ? 4 : 2, ratio * 78);
              const fill =
                day.energyStatus === 'over'
                  ? '#DF6E6E'
                  : day.energyStatus === 'warning'
                    ? '#D6952A'
                    : day.energyUsed > 0
                      ? '#38A3E0'
                      : '#E8F4FC';

              return (
                <g key={day.dateKey}>
                  <rect
                    x={colX}
                    y={98 - barH}
                    width={barW}
                    height={barH}
                    rx={6}
                    fill={fill}
                  />
                  <text
                    x={colX + barW / 2}
                    y={116}
                    textAnchor="middle"
                    fontSize="10.5"
                    fill="#5B7384"
                  >
                    {day.weekdayLabel}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>

      {/* Category Time Breakdown */}
      <section className="review-section">
        <span className="settings-section-kicker">Category Time Breakdown</span>
        {review.categoryBreakdown.length === 0 ? (
          <div className="settings-muted-meta">No scheduled minutes in this week.</div>
        ) : (
          <>
            <div className="review-stacked-bar" aria-label="Category share bar">
              {review.categoryBreakdown.map((cat) => (
                <div
                  key={cat.colorToken}
                  style={{
                    width: `${Math.max(4, cat.pct)}%`,
                    backgroundColor: cat.color,
                  }}
                  title={`${cat.label}: ${cat.pct}%`}
                />
              ))}
            </div>

            <div className="flat-list">
              {review.categoryBreakdown.map((cat) => (
                <div key={cat.colorToken} className="review-legend-row">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <span
                      className="review-legend-dot"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span style={{ fontSize: 13.5, fontWeight: 500 }}>{cat.label}</span>
                  </span>
                  <span className="tnum settings-muted-meta">
                    {formatMinutesHours(cat.minutes)} · {cat.pct}%
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Habit Adherence Summary */}
      <section className="review-section">
        <div className="review-section-head">
          <span className="settings-section-kicker">
            Habit Adherence ({review.totals.habitAdherenceRate}%)
          </span>
          {onOpenHabits && (
            <button type="button" className="settings-text-btn" onClick={onOpenHabits}>
              <span>View Habits</span>
              <ArrowRight size={13} strokeWidth={1.75} />
            </button>
          )}
        </div>

        {review.habitSummaries.length === 0 ? (
          <div className="settings-muted-meta">No habits tracked yet.</div>
        ) : (
          <div className="flat-list">
            {review.habitSummaries.slice(0, 5).map((h) => {
              const style = COLOR_TOKEN_STYLES[h.colorToken];
              return (
                <div key={h.id} className="review-legend-row">
                  <span style={{ fontSize: 13.5, fontWeight: 500 }}>{h.title}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <span className="review-habit-dots">
                      {h.weekDays.map((wd) => (
                        <span
                          key={wd.dateKey}
                          className="review-habit-dot"
                          style={{
                            backgroundColor: wd.done
                              ? style.solid
                              : wd.scheduled
                                ? '#E8F4FC'
                                : '#F4F9FD',
                          }}
                        />
                      ))}
                    </span>
                    <span
                      className="tnum"
                      style={{
                        fontSize: 12.5,
                        fontWeight: 600,
                        color: 'var(--ink-secondary)',
                        minWidth: 34,
                        textAlign: 'right',
                      }}
                    >
                      {h.adherencePct}%
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Factual Observations & Replan CTA */}
      <section className="review-section" style={{ borderBottom: 'none' }}>
        <span className="settings-section-kicker">Observations</span>
        <div className="flat-list">
          {review.insights.map((line) => (
            <div key={line} className="review-insight-row">
              {line}
            </div>
          ))}
        </div>

        {review.totals.unfinishedCount > 0 && onOpenReplan && (
          <div style={{ paddingTop: 6 }}>
            <button type="button" className="sky-btn" onClick={onOpenReplan}>
              <RotateCcw size={14} strokeWidth={1.75} />
              <span className="tnum">
                Replan {review.totals.unfinishedCount} unfinished
              </span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
