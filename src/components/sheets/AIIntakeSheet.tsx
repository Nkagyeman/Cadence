import {
  Camera,
  Check,
  ChevronDown,
  Image as ImageIcon,
  Mic,
  MicOff,
  Repeat2,
  Sparkles,
  Type,
  X,
  Zap,
} from 'lucide-react';
import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import { sanitizeAiDrafts, type SanitizedIntakeDraft } from '../../lib/ai/sanitize';
import {
  COLOR_TOKEN_STYLES,
  describeRRule,
  expandOccurrences,
  getDayBoundsUtc,
  getIconComponent,
  minutesToHHMM,
  parseIntakeLines,
  type ExpandedOccurrence,
  type ScheduledItem,
} from '../../lib/schedule';
import {
  addDays,
  formatDuration,
  fromTimeInputValue,
  parseDateKey,
  snapMinutes,
  toTimeInputValue,
} from '../../utils/date';

interface AIIntakeSheetProps {
  isOpen: boolean;
  selectedDateKey: string;
  todayKey?: string;
  timezone: string;
  existingDayOccurrences: ExpandedOccurrence[];
  allScheduledItems?: ScheduledItem[];
  onClose: () => void;
  onSaveDrafts: (drafts: SanitizedIntakeDraft[]) => void;
}

type IntakeMode = 'text' | 'voice' | 'image';

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface EditableDraft extends SanitizedIntakeDraft {
  localId: string;
  selected: boolean;
}

const QUICK_SAMPLE_CHIPS = [
  'Lunch 12:30-2:30 on new years',
  'Dinner in two days',
  'Gym tomorrow 7am 1h +2',
];

const DURATION_PILLS: Array<{ value: number; label: string }> = [
  { value: 15, label: '15' },
  { value: 30, label: '30m' },
  { value: 45, label: '45' },
  { value: 60, label: '1h' },
  { value: 90, label: '1.5h' },
  { value: 120, label: '2h' },
];

async function compressImageToJpegDataUrl(
  file: File
): Promise<{ dataUrl: string; mimeType: 'image/jpeg' }> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = bitmapUrl;
    });

    const maxEdge = 1280;
    const scale = Math.min(1, maxEdge / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    if (dataUrl.length > 1_500_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.62);
    }
    return { dataUrl, mimeType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

function formatShortDate(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return 'Today';
  if (dateKey === addDays(todayKey, 1)) return 'Tomorrow';
  try {
    const includeYear = dateKey.slice(0, 4) !== todayKey.slice(0, 4);
    return parseDateKey(dateKey).toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      ...(includeYear ? { year: 'numeric' } : {}),
    });
  } catch {
    return dateKey;
  }
}

export function AIIntakeSheet({
  isOpen,
  selectedDateKey,
  todayKey,
  timezone,
  existingDayOccurrences,
  allScheduledItems,
  onClose,
  onSaveDrafts,
}: AIIntakeSheetProps) {
  const anchorToday = todayKey ?? selectedDateKey;
  const [mode, setMode] = useState<IntakeMode>('text');
  const [textInput, setTextInput] = useState('');
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageMime, setImageMime] = useState<string>('image/jpeg');
  const [imageError, setImageError] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<EditableDraft[]>([]);
  const [expandedDraftId, setExpandedDraftId] = useState<string | null>(null);
  const [keyboardInset, setKeyboardInset] = useState(0);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const speechSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  }, []);

  useEffect(() => {
    if (!isRecording) return;
    const timer = window.setInterval(() => {
      setRecordSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const sync = () => {
      setKeyboardInset(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    };
    sync();
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    return () => {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
    };
  }, []);

  const toggleVoiceRecording = () => {
    if (isRecording) {
      recognitionRef.current?.stop();
      setIsRecording(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    rec.onresult = (ev) => {
      const parts: string[] = [];
      for (let i = 0; i < ev.results.length; i += 1) {
        parts.push(ev.results[i][0]?.transcript ?? '');
      }
      setVoiceTranscript(parts.join(' ').trim());
    };
    rec.onerror = () => setIsRecording(false);
    rec.onend = () => setIsRecording(false);

    recognitionRef.current = rec;
    setRecordSeconds(0);
    setIsRecording(true);
    rec.start();
  };

  const handleImagePick = async (file: File) => {
    setImageError(null);
    try {
      const compressed = await compressImageToJpegDataUrl(file);
      setImagePreview(compressed.dataUrl);
      setImageMime(compressed.mimeType);
    } catch {
      setImageError('Could not read that image. Try another JPEG/PNG photo.');
    }
  };

  const occurrencesByDate = useMemo(() => {
    const map = new Map<string, ExpandedOccurrence[]>();
    map.set(selectedDateKey, existingDayOccurrences);
    if (!allScheduledItems) return map;

    for (const draft of drafts) {
      if (!draft.date || map.has(draft.date)) continue;
      const bounds = getDayBoundsUtc(draft.date, timezone);
      map.set(
        draft.date,
        expandOccurrences(allScheduledItems, bounds.startAt, bounds.endAt, timezone)
      );
    }
    return map;
  }, [allScheduledItems, drafts, existingDayOccurrences, selectedDateKey, timezone]);

  const doesDraftOverlap = (draft: EditableDraft): boolean => {
    if (draft.isAllDay || draft.startTime === null || !draft.date) {
      return false;
    }
    const dayOccs = occurrencesByDate.get(draft.date) ?? [];
    const dStart = draft.startTime;
    const dEnd = dStart + draft.durationMinutes;
    return dayOccs.some((occ) => {
      if (occ.isAllDay) return false;
      const occStart =
        Number(occ.localStart.slice(11, 13)) * 60 +
        Number(occ.localStart.slice(14, 16));
      const occEnd = occStart + occ.durationMinutes;
      return dStart < occEnd && dEnd > occStart;
    });
  };

  const handleExtract = async () => {
    setLoading(true);
    setNotice(null);

    const activeText = mode === 'voice' ? voiceTranscript : textInput;
    const busyRanges = existingDayOccurrences
      .filter((o) => !o.isAllDay)
      .map((o) => ({
        date: o.localStart.slice(0, 10),
        start: o.localStart.slice(11, 16),
        end: minutesToHHMM(
          (Number(o.localStart.slice(11, 13)) * 60 +
            Number(o.localStart.slice(14, 16)) +
            o.durationMinutes) %
            1440
        ),
        title: o.title,
      }));

    try {
      const res = await fetch('/api/ai/intake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          text: mode === 'image' ? undefined : activeText,
          imageDataUrl: mode === 'image' ? imagePreview : undefined,
          mimeType: mode === 'image' ? imageMime : undefined,
          baseDate: anchorToday,
          defaultDate: selectedDateKey,
          timezone,
          busyRanges,
        }),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = (await res.json()) as {
        mode?: string;
        drafts?: SanitizedIntakeDraft[];
        notice?: string;
      };
      const sanitized = sanitizeAiDrafts(data.drafts ?? [], {
        baseDate: selectedDateKey,
        timezone,
      });
      setDrafts(
        sanitized.map((d, i) => ({
          ...d,
          localId: `ai-draft-${Date.now()}-${i}`,
          selected: true,
        }))
      );
      if (data.notice) setNotice(data.notice);
    } catch {
      if (mode === 'image') {
        setDrafts([]);
        setNotice(
          'Screenshot parsing runs when connected to Vercel with GEMINI_API_KEY or OPENAI_API_KEY configured.'
        );
      } else {
        const localLines = parseIntakeLines(activeText, {
          baseDate: anchorToday,
          defaultDate: selectedDateKey,
          timezone,
        });
        const sanitized = sanitizeAiDrafts(
          localLines.map((p) => ({
            title: p.cleanTitle,
            date: p.date,
            startTime: p.startTime,
            durationMinutes: p.durationMinutes ?? 30,
            isAllDay: p.isAllDay,
            rrule: p.rrule,
            energyLevel: p.energyLevel ?? 0,
            colorToken: p.colorToken,
            iconKey: p.iconKey,
            notificationOffsets: p.notificationOffsets,
            subtasks: [],
          })),
          { baseDate: selectedDateKey, timezone }
        );
        setDrafts(
          sanitized.map((d, i) => ({
            ...d,
            localId: `ai-draft-${Date.now()}-${i}`,
            selected: true,
          }))
        );
        setNotice(
          'Parsed locally on device — add GEMINI_API_KEY or OPENAI_API_KEY in Vercel for AI extraction.'
        );
      }
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const selectedDrafts = drafts.filter((d) => d.selected);
  const canExtract =
    mode === 'image'
      ? Boolean(imagePreview)
      : mode === 'voice'
        ? Boolean(voiceTranscript.trim())
        : Boolean(textInput.trim());

  const activeHeroColor =
    drafts.length > 0
      ? COLOR_TOKEN_STYLES[drafts[0].colorToken].solid
      : '#38A3E0';

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="AI Intake"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sheet-panel ts-sheet-panel"
        style={{
          maxHeight:
            keyboardInset > 0 ? `calc(100dvh - ${keyboardInset + 16}px)` : undefined,
        }}
      >
        {/* Full-Bleed Sky Blue Hero Header matching TaskSheet */}
        <div
          className="ts-hero-band"
          style={{ backgroundColor: activeHeroColor }}
        >
          <div className="ts-hero-top-bar">
            <button
              type="button"
              className="ts-hero-icon-btn"
              onClick={onClose}
              aria-label="Close AI Intake"
            >
              <X size={18} strokeWidth={2} />
            </button>

            <div className="ai-hero-mode-pills" role="tablist" aria-label="Intake input mode">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'text'}
                className={`ai-hero-mode-btn ${mode === 'text' ? 'active' : ''}`}
                onClick={() => setMode('text')}
              >
                <Type size={12} strokeWidth={1.85} />
                <span>Text</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'voice'}
                className={`ai-hero-mode-btn ${mode === 'voice' ? 'active' : ''}`}
                onClick={() => setMode('voice')}
              >
                <Mic size={12} strokeWidth={1.85} />
                <span>Voice</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'image'}
                className={`ai-hero-mode-btn ${mode === 'image' ? 'active' : ''}`}
                onClick={() => setMode('image')}
              >
                <ImageIcon size={12} strokeWidth={1.85} />
                <span>Image</span>
              </button>
            </div>
          </div>

          <div className="ts-hero-main">
            <div className="ts-hero-avatar" aria-hidden="true">
              {mode === 'voice' ? (
                <Mic size={24} strokeWidth={1.75} />
              ) : mode === 'image' ? (
                <Camera size={24} strokeWidth={1.75} />
              ) : (
                <Sparkles size={24} strokeWidth={1.75} />
              )}
            </div>

            <div className="ts-hero-title-col">
              <div className="ts-hero-time-meta tnum">
                {drafts.length > 0
                  ? `${selectedDrafts.length} of ${drafts.length} blocks ready`
                  : 'Type, speak, or snap a schedule'}
              </div>
              <div className="ai-hero-heading">
                {drafts.length > 0 ? 'Review Drafts' : 'AI Intake'}
              </div>
            </div>
          </div>
        </div>

        {/* Phone-First Scrollable Body */}
        <div className="ts-body">
          {mode === 'text' && (
            <div className="ai-input-well">
              <textarea
                className="ai-brain-textarea"
                rows={drafts.length > 0 ? 2 : 4}
                placeholder={'Drop plans in plain words:\nLunch 12:30-2:30\nGym tomorrow 7am 1h +2'}
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                aria-label="Brain dump text"
              />
              {drafts.length === 0 && (
                <div className="ai-sample-chips">
                  {QUICK_SAMPLE_CHIPS.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      className="ai-sample-chip"
                      onClick={() =>
                        setTextInput((prev) => (prev.trim() ? `${prev.trim()}\n${sample}` : sample))
                      }
                    >
                      + {sample}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {mode === 'voice' && (
            <div className="ai-input-well" style={{ alignItems: 'center' }}>
              <button
                type="button"
                className={`ai-mic-circle ${isRecording ? 'recording' : ''}`}
                disabled={!speechSupported}
                onClick={toggleVoiceRecording}
                aria-label={isRecording ? 'Stop dictation' : 'Start dictation'}
              >
                {isRecording ? (
                  <MicOff size={24} strokeWidth={1.85} />
                ) : (
                  <Mic size={24} strokeWidth={1.85} />
                )}
              </button>
              <span className="tnum" style={{ fontSize: 12.5, color: 'var(--ink-secondary)', fontWeight: 600 }}>
                {isRecording
                  ? `Listening… ${recordSeconds}s (tap to stop)`
                  : speechSupported
                    ? 'Tap microphone to dictate tasks'
                    : 'Voice unavailable here — type below'}
              </span>
              <textarea
                className="ai-brain-textarea"
                rows={3}
                placeholder="Your spoken transcript appears here for review..."
                value={voiceTranscript}
                onChange={(e) => setVoiceTranscript(e.target.value)}
                aria-label="Voice transcript"
              />
            </div>
          )}

          {mode === 'image' && (
            <div className="ai-input-well">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleImagePick(file);
                  e.target.value = '';
                }}
              />
              {!imagePreview ? (
                <button
                  type="button"
                  className="ai-image-drop"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Camera size={22} strokeWidth={1.75} style={{ color: 'var(--sky-primary)' }} />
                  <span>Choose screenshot or take photo</span>
                </button>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <img
                    src={imagePreview}
                    alt="Uploaded schedule preview"
                    style={{
                      width: '100%',
                      maxHeight: 180,
                      objectFit: 'contain',
                      borderRadius: 12,
                      background: '#FFFFFF',
                    }}
                  />
                  <button
                    type="button"
                    className="subtle-pill-btn"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={() => setImagePreview(null)}
                  >
                    Remove image
                  </button>
                </div>
              )}
              {imageError && (
                <span style={{ fontSize: 12.5, color: '#DF6E6E' }}>{imageError}</span>
              )}
            </div>
          )}

          {notice && (
            <div className="ai-notice-pill">{notice}</div>
          )}

          {/* Extracted Draft Cards in Clean Structured Capsule Style */}
          {drafts.length > 0 && (
            <div className="ai-draft-list">
              {drafts.map((draft) => {
                const style = COLOR_TOKEN_STYLES[draft.colorToken];
                const isExpanded = expandedDraftId === draft.localId;
                const overlaps = doesDraftOverlap(draft);
                const endMin =
                  draft.startTime !== null
                    ? (draft.startTime + draft.durationMinutes) % 1440
                    : null;

                const scheduleSummary = draft.isAllDay
                  ? `${formatShortDate(draft.date ?? selectedDateKey, anchorToday)} · All-Day`
                  : draft.startTime !== null && endMin !== null
                    ? `${formatShortDate(draft.date ?? selectedDateKey, anchorToday)} · ${minutesToHHMM(draft.startTime)}–${minutesToHHMM(endMin)} (${formatDuration(draft.durationMinutes)})`
                    : draft.date
                      ? `${formatShortDate(draft.date, anchorToday)} · ${formatDuration(draft.durationMinutes)}`
                      : `Inbox · ${formatDuration(draft.durationMinutes)}`;

                return (
                  <div
                    key={draft.localId}
                    className={`ai-draft-card ${draft.selected ? 'selected' : 'muted'}`}
                  >
                    <div className="ai-draft-top">
                      <span
                        className="ai-draft-icon"
                        style={{
                          backgroundColor: style.solid,
                          color: '#FFFFFF',
                        }}
                      >
                        {createElement(getIconComponent(draft.iconKey), {
                          size: 16,
                          strokeWidth: 1.85,
                        })}
                      </span>

                      <div className="ai-draft-content">
                        <input
                          className="ai-draft-title-input"
                          value={draft.title}
                          onChange={(e) =>
                            setDrafts((prev) =>
                              prev.map((x) =>
                                x.localId === draft.localId
                                  ? { ...x, title: e.target.value }
                                  : x
                              )
                            )
                          }
                          aria-label="Draft title"
                        />

                        <button
                          type="button"
                          className="ai-draft-meta-btn tnum"
                          onClick={() =>
                            setExpandedDraftId((curr) =>
                              curr === draft.localId ? null : draft.localId
                            )
                          }
                        >
                          <span>{scheduleSummary}</span>
                          <ChevronDown
                            size={13}
                            strokeWidth={1.75}
                            style={{
                              transform: isExpanded ? 'rotate(180deg)' : 'none',
                              transition: 'transform 150ms ease-out',
                            }}
                          />
                        </button>

                        {(draft.rrule || draft.energyLevel !== 0 || overlaps) && (
                          <div className="ai-draft-badges tnum">
                            {draft.rrule && (
                              <span className="parsed-token-pill">
                                <Repeat2 size={11} strokeWidth={1.75} style={{ marginRight: 3 }} />
                                {describeRRule(draft.rrule)}
                              </span>
                            )}
                            {draft.energyLevel !== 0 && (
                              <span className="parsed-token-pill">
                                <Zap size={11} strokeWidth={1.75} style={{ marginRight: 2 }} />
                                {draft.energyLevel > 0 ? `+${draft.energyLevel}` : draft.energyLevel}
                              </span>
                            )}
                            {overlaps && (
                              <span className="ai-overlap-tag">Overlap</span>
                            )}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        className="vtl-check-hitbox"
                        aria-label={`Select draft ${draft.title}`}
                        onClick={() =>
                          setDrafts((prev) =>
                            prev.map((x) =>
                              x.localId === draft.localId
                                ? { ...x, selected: !x.selected }
                                : x
                            )
                          )
                        }
                      >
                        <span
                          className={`check-ring ${draft.selected ? 'checked' : ''}`}
                          style={{
                            borderColor: style.solid,
                            backgroundColor: draft.selected ? style.solid : 'transparent',
                          }}
                        >
                          {draft.selected && <Check size={12} strokeWidth={2.25} />}
                        </span>
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="ai-draft-editor">
                        <div className="ts-date-quick-row">
                          <input
                            type="date"
                            className="text-input tnum"
                            style={{ flex: 1, minHeight: 38, padding: '6px 10px' }}
                            value={draft.date ?? selectedDateKey}
                            onChange={(e) =>
                              setDrafts((prev) =>
                                prev.map((x) =>
                                  x.localId === draft.localId
                                    ? { ...x, date: e.target.value || null }
                                    : x
                                )
                              )
                            }
                            aria-label="Draft date"
                          />
                          {!draft.isAllDay && (
                            <input
                              type="time"
                              step={900}
                              className="text-input tnum"
                              style={{ flex: 1, minHeight: 38, padding: '6px 10px' }}
                              value={
                                draft.startTime !== null
                                  ? toTimeInputValue(draft.startTime)
                                  : ''
                              }
                              onChange={(e) => {
                                const parsed = fromTimeInputValue(e.target.value);
                                setDrafts((prev) =>
                                  prev.map((x) =>
                                    x.localId === draft.localId
                                      ? {
                                          ...x,
                                          startTime:
                                            parsed !== null
                                              ? snapMinutes(parsed, 15)
                                              : null,
                                        }
                                      : x
                                  )
                                );
                              }}
                              aria-label="Draft start time"
                            />
                          )}
                        </div>

                        <div className="ts-duration-track">
                          {DURATION_PILLS.map((opt) => {
                            const active = draft.durationMinutes === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                className={`ts-duration-pill tnum ${active ? 'active' : ''}`}
                                style={
                                  active ? { backgroundColor: style.solid } : undefined
                                }
                                onClick={() =>
                                  setDrafts((prev) =>
                                    prev.map((x) =>
                                      x.localId === draft.localId
                                        ? { ...x, durationMinutes: opt.value }
                                        : x
                                    )
                                  )
                                }
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Full-Width Primary Pill Footer */}
        <div className="ts-footer" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {drafts.length > 0 && canExtract && (
            <button
              type="button"
              className="settings-text-btn"
              style={{ alignSelf: 'center', fontSize: 13 }}
              disabled={loading}
              onClick={handleExtract}
            >
              {loading ? 'Refreshing...' : 'Re-extract from input'}
            </button>
          )}

          {drafts.length === 0 ? (
            <button
              type="button"
              className="ts-submit-pill"
              style={{
                backgroundColor: activeHeroColor,
                opacity: !canExtract || loading ? 0.55 : 1,
              }}
              disabled={!canExtract || loading}
              onClick={handleExtract}
            >
              {loading ? 'Extracting...' : 'Preview Tasks'}
            </button>
          ) : (
            <button
              type="button"
              className="ts-submit-pill"
              style={{
                backgroundColor: activeHeroColor,
                opacity: selectedDrafts.length === 0 ? 0.55 : 1,
              }}
              disabled={selectedDrafts.length === 0}
              onClick={() => {
                onSaveDrafts(selectedDrafts);
                onClose();
              }}
            >
              Add {selectedDrafts.length} {selectedDrafts.length === 1 ? 'Task' : 'Tasks'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
