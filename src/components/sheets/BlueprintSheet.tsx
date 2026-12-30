import { Copy, Layers, Plus, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  COLOR_TOKEN_STYLES,
  getIconComponent,
  minutesToHHMM,
  type ExpandedOccurrence,
} from '../../lib/schedule';
import type { BlueprintItemSnapshot, DayBlueprint, Task } from '../../types';
import { addDays, formatDuration } from '../../utils/date';

interface BlueprintSheetProps {
  isOpen: boolean;
  selectedDateKey: string;
  todayKey: string;
  blueprints: DayBlueprint[];
  existingDayOccurrences: ExpandedOccurrence[];
  allTasks: Task[];
  onClose: () => void;
  onSaveBlueprint: (name: string, items: BlueprintItemSnapshot[]) => void;
  onDeleteBlueprint: (blueprintId: string) => void;
  onApplyItems: (items: BlueprintItemSnapshot[], sourceLabel: string) => void;
}

type BlueprintTab = 'blueprints' | 'duplicate';

export function BlueprintSheet({
  isOpen,
  selectedDateKey,
  todayKey,
  blueprints,
  existingDayOccurrences,
  allTasks,
  onClose,
  onSaveBlueprint,
  onDeleteBlueprint,
  onApplyItems,
}: BlueprintSheetProps) {
  const [tab, setTab] = useState<BlueprintTab>('blueprints');
  const [newName, setNewName] = useState('');
  const [selectedBlueprintId, setSelectedBlueprintId] = useState<string | null>(null);
  const [sourceDateKey, setSourceDateKey] = useState<string>(() =>
    addDays(selectedDateKey, -1)
  );

  const currentDaySnapshots = useMemo<BlueprintItemSnapshot[]>(() => {
    return existingDayOccurrences
      .filter((o) => !o.sourceId.startsWith('habit:'))
      .map((occ) => ({
        title: occ.title,
        notes: occ.notes ?? undefined,
        priority: 'normal',
        category: 'work',
        startMinutes: occ.isAllDay
          ? 0
          : Number(occ.localStart.slice(11, 13)) * 60 +
            Number(occ.localStart.slice(14, 16)),
        durationMinutes: occ.durationMinutes,
        isAllDay: occ.isAllDay,
        energyLevel: occ.energyLevel,
        iconKey: occ.iconKey,
        colorToken: occ.colorToken,
        notificationOffsets: occ.notificationOffsets,
        subtasks: occ.subtasks.map((s) => ({ ...s, completed: false })),
      }));
  }, [existingDayOccurrences]);

  const duplicateDaySnapshots = useMemo<BlueprintItemSnapshot[]>(() => {
    return allTasks
      .filter(
        (t) =>
          t.scheduledDate === sourceDateKey &&
          !t.isCancelled &&
          (t.isAllDay || t.startMinutes !== null)
      )
      .map((t) => ({
        title: t.title,
        notes: t.notes,
        priority: t.priority,
        category: t.category,
        startMinutes: t.startMinutes,
        durationMinutes: t.durationMinutes,
        isAllDay: t.isAllDay,
        energyLevel: t.energyLevel,
        iconKey: t.iconKey,
        colorToken: t.colorToken,
        notificationOffsets: t.notificationOffsets,
        subtasks: (t.subtasks ?? []).map((s) => ({ ...s, completed: false })),
      }));
  }, [allTasks, sourceDateKey]);

  const selectedBlueprint = useMemo(
    () => blueprints.find((b) => b.id === selectedBlueprintId) ?? blueprints[0] ?? null,
    [blueprints, selectedBlueprintId]
  );

  const previewItems =
    tab === 'blueprints'
      ? (selectedBlueprint?.items ?? [])
      : duplicateDaySnapshots;

  const hasOverlapWithExisting = (item: BlueprintItemSnapshot): boolean => {
    if (item.isAllDay || item.startMinutes === null) return false;
    const itemStart = item.startMinutes;
    const itemEnd = itemStart + item.durationMinutes;
    return existingDayOccurrences.some((occ) => {
      if (occ.isAllDay) return false;
      const occStart =
        Number(occ.localStart.slice(11, 13)) * 60 +
        Number(occ.localStart.slice(14, 16));
      const occEnd = occStart + occ.durationMinutes;
      return itemStart < occEnd && itemEnd > occStart;
    });
  };

  if (!isOpen) return null;

  const handleSaveCurrent = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || currentDaySnapshots.length === 0) return;
    onSaveBlueprint(trimmed, currentDaySnapshots);
    setNewName('');
  };

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Day Blueprints and Duplicate Day"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-panel sheet-panel-sticky">
        <div className="sheet-grab-handle" aria-hidden="true" />

        <div className="sheet-header">
          <div className="segmented" role="tablist" aria-label="Blueprint mode">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'blueprints'}
              className={`seg-btn ${tab === 'blueprints' ? 'active' : ''}`}
              onClick={() => setTab('blueprints')}
            >
              <Layers size={13} strokeWidth={1.75} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              Blueprints
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'duplicate'}
              className={`seg-btn ${tab === 'duplicate' ? 'active' : ''}`}
              onClick={() => setTab('duplicate')}
            >
              <Copy size={13} strokeWidth={1.75} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              Duplicate Day
            </button>
          </div>

          <button
            type="button"
            className="header-icon-btn"
            onClick={onClose}
            aria-label="Close blueprints"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <div className="sheet-scroll-body">
          {tab === 'blueprints' ? (
            <>
              <form className="composer-well" onSubmit={handleSaveCurrent}>
                <span className="field-label">Save {selectedDateKey} as Blueprint</span>
                <div className="input-row">
                  <input
                    className="text-input"
                    placeholder="e.g., Deep Work Weekday"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    aria-label="Blueprint name"
                  />
                  <button
                    type="submit"
                    className="sky-btn"
                    disabled={!newName.trim() || currentDaySnapshots.length === 0}
                  >
                    <Plus size={15} strokeWidth={2} />
                    <span>Save</span>
                  </button>
                </div>
                <span className="tnum" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                  {currentDaySnapshots.length} blocks ready to snapshot
                </span>
              </form>

              {blueprints.length > 0 ? (
                <div className="chip-row">
                  {blueprints.map((bp) => (
                    <div
                      key={bp.id}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    >
                      <button
                        type="button"
                        className={`chip-btn ${selectedBlueprint?.id === bp.id ? 'active' : ''}`}
                        style={{
                          background:
                            selectedBlueprint?.id === bp.id ? undefined : 'var(--bg-subtle)',
                        }}
                        onClick={() => setSelectedBlueprintId(bp.id)}
                      >
                        {bp.name} ({bp.items.length})
                      </button>
                      <button
                        type="button"
                        className="header-icon-btn"
                        style={{ width: 24, height: 24, color: 'var(--ink-muted)' }}
                        aria-label={`Delete blueprint ${bp.name}`}
                        onClick={() => onDeleteBlueprint(bp.id)}
                      >
                        <Trash2 size={12} strokeWidth={1.75} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                  No saved blueprints yet. Save your current day above to reuse it anytime.
                </div>
              )}
            </>
          ) : (
            <div className="composer-well">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span className="field-label">Copy blocks from date</span>
                <button
                  type="button"
                  className="subtle-pill-btn"
                  onClick={() => setSourceDateKey(addDays(todayKey, -1))}
                >
                  Yesterday
                </button>
              </div>
              <input
                type="date"
                className="text-input tnum"
                value={sourceDateKey}
                onChange={(e) => setSourceDateKey(e.target.value)}
                aria-label="Source date to duplicate"
              />
            </div>
          )}

          {/* Preview list with overlap indicator */}
          {previewItems.length > 0 ? (
            <div className="field-group">
              <div className="section-heading" style={{ marginBottom: 4 }}>
                <span>Preview ({previewItems.length} blocks)</span>
                <span>Target: {selectedDateKey}</span>
              </div>
              <div className="flat-list">
                {previewItems.map((item, idx) => {
                  const Icon = getIconComponent(item.iconKey, item.category);
                  const style = COLOR_TOKEN_STYLES[item.colorToken ?? 'sky'];
                  const overlaps = hasOverlapWithExisting(item);
                  return (
                    <div key={`${item.title}-${idx}`} className="task-row" style={{ padding: '9px 2px' }}>
                      <span
                        className="allday-circle-btn"
                        style={{
                          width: 30,
                          height: 30,
                          backgroundColor: style.wash,
                          color: style.deep,
                          cursor: 'default',
                        }}
                      >
                        <Icon size={14} strokeWidth={1.75} />
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="task-row-title" style={{ fontSize: 14 }}>
                          {item.title}
                        </div>
                        <div className="task-row-meta tnum" style={{ marginTop: 2 }}>
                          <span>
                            {item.isAllDay
                              ? 'All-day'
                              : item.startMinutes !== null
                                ? `${minutesToHHMM(item.startMinutes)} · ${formatDuration(item.durationMinutes)}`
                                : formatDuration(item.durationMinutes)}
                          </span>
                          {overlaps && (
                            <span style={{ color: '#D6952A', fontWeight: 600 }}>
                              • Overlaps existing block
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            tab === 'duplicate' && (
              <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                No scheduled blocks found on {sourceDateKey}.
              </div>
            )
          )}
        </div>

        <div className="sheet-sticky-footer">
          <button type="button" className="ghost-btn" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="sky-btn"
            disabled={previewItems.length === 0}
            onClick={() => {
              const label =
                tab === 'blueprints'
                  ? selectedBlueprint?.name ?? 'Blueprint'
                  : sourceDateKey;
              onApplyItems(previewItems, label);
              onClose();
            }}
          >
            Apply {previewItems.length} {previewItems.length === 1 ? 'block' : 'blocks'}
          </button>
        </div>
      </div>
    </div>
  );
}
