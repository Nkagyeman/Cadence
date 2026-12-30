import {
  Camera,
  Check,
  Image as ImageIcon,
  Mic,
  MicOff,
  Repeat2,
  Sparkles,
  Type,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { sanitizeAiDrafts, type SanitizedIntakeDraft } from '../../lib/ai/sanitize';
import {
  COLOR_TOKEN_STYLES,
  describeRRule,
  getIconComponent,
  minutesToHHMM,
  parseIntakeLines,
  type ExpandedOccurrence,
} from '../../lib/schedule';
import { formatDuration, fromTimeInputValue, snapMinutes, toTimeInputValue } from '../../utils/date';

interface AIIntakeSheetProps {
  isOpen: boolean;
  selectedDateKey: string;
  timezone: string;
  existingDayOccurrences: ExpandedOccurrence[];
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

export function AIIntakeSheet({
  isOpen,
  selectedDateKey,
  timezone,
  existingDayOccurrences,
  onClose,
  onSaveDrafts,
}: AIIntakeSheetProps) {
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

  const doesDraftOverlap = (draft: EditableDraft): boolean => {
    if (draft.isAllDay || draft.startTime === null || draft.date !== selectedDateKey) {
      return false;
    }
    const dStart = draft.startTime;
    const dEnd = dStart + draft.durationMinutes;
    return existingDayOccurrences.some((occ) => {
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
          baseDate: selectedDateKey,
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
      // Graceful offline / local Vite preview fallback
      if (mode === 'image') {
        setDrafts([]);
        setNotice(
          'Screenshot parsing runs when connected to Vercel with GEMINI_API_KEY or OPENAI_API_KEY configured.'
        );
      } else {
        const localLines = parseIntakeLines(activeText, {
          baseDate: selectedDateKey,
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
      <div className="sheet-panel sheet-panel-sticky" style={{ maxWidth: 560 }}>
        <div className="sheet-grab-handle" aria-hidden="true" />

        <div className="sheet-header">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Sparkles size={17} strokeWidth={1.75} style={{ color: 'var(--sky-primary)' }} />
            <h2 className="sheet-title">AI Intake</h2>
          </div>
          <button
            type="button"
            className="header-icon-btn"
            onClick={onClose}
            aria-label="Close AI Intake"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <div className="sheet-scroll-body">
          {/* 3 Input Modes */}
          <div className="segmented" role="tablist" aria-label="Intake input mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'text'}
              className={`seg-btn ${mode === 'text' ? 'active' : ''}`}
              onClick={() => setMode('text')}
            >
              <Type size={13} strokeWidth={1.75} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              Text
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'voice'}
              className={`seg-btn ${mode === 'voice' ? 'active' : ''}`}
              onClick={() => setMode('voice')}
            >
              <Mic size={13} strokeWidth={1.75} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              Voice
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'image'}
              className={`seg-btn ${mode === 'image' ? 'active' : ''}`}
              onClick={() => setMode('image')}
            >
              <ImageIcon size={13} strokeWidth={1.75} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              Image
            </button>
          </div>

          {mode === 'text' && (
            <div className="field-group">
              <textarea
                className="text-input"
                rows={4}
                placeholder={'Paste a brain dump or list:\n- German study 18:00 45m -2\n- Gym tomorrow 07:30 1h +2\n- Pay electric bill'}
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                aria-label="Brain dump text"
              />
            </div>
          )}

          {mode === 'voice' && (
            <div className="composer-well">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <button
                  type="button"
                  className={isRecording ? 'sky-btn' : 'subtle-pill-btn'}
                  disabled={!speechSupported}
                  onClick={toggleVoiceRecording}
                >
                  {isRecording ? (
                    <>
                      <MicOff size={14} strokeWidth={1.75} />
                      <span className="tnum">Stop ({recordSeconds}s)</span>
                    </>
                  ) : (
                    <>
                      <Mic size={14} strokeWidth={1.75} />
                      <span>Start dictation</span>
                    </>
                  )}
                </button>
                {!speechSupported && (
                  <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                    Voice dictation unavailable in this browser — type below.
                  </span>
                )}
              </div>
              <textarea
                className="text-input"
                rows={3}
                placeholder="Your spoken transcript appears here for review..."
                value={voiceTranscript}
                onChange={(e) => setVoiceTranscript(e.target.value)}
                aria-label="Voice transcript"
              />
            </div>
          )}

          {mode === 'image' && (
            <div className="composer-well">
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
                  className="ghost-btn"
                  style={{ width: '100%', minHeight: 54, borderStyle: 'dashed' }}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Camera size={16} strokeWidth={1.75} />
                  <span>Choose screenshot or take photo</span>
                </button>
              ) : (
                <div style={{ position: 'relative' }}>
                  <img
                    src={imagePreview}
                    alt="Uploaded schedule preview"
                    style={{
                      width: '100%',
                      maxHeight: 190,
                      objectFit: 'contain',
                      borderRadius: 10,
                      background: '#FFFFFF',
                    }}
                  />
                  <button
                    type="button"
                    className="ghost-btn"
                    style={{ marginTop: 8 }}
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

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="sky-btn"
              disabled={!canExtract || loading}
              onClick={handleExtract}
            >
              <Sparkles size={14} strokeWidth={1.75} />
              <span>{loading ? 'Extracting...' : 'Preview Tasks'}</span>
            </button>
          </div>

          {notice && (
            <div className="quiet-well" style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              {notice}
            </div>
          )}

          {/* Mandatory Preview-Before-Save Editable List */}
          {drafts.length > 0 && (
            <div className="field-group">
              <div className="section-heading" style={{ marginBottom: 4 }}>
                <span>Preview ({selectedDrafts.length} selected)</span>
                <span>Edit inline before adding</span>
              </div>

              <div className="flat-list">
                {drafts.map((draft) => {
                  const style = COLOR_TOKEN_STYLES[draft.colorToken];
                  const Icon = getIconComponent(draft.iconKey);
                  const overlaps = doesDraftOverlap(draft);

                  return (
                    <div key={draft.localId} className="ai-draft-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <button
                          type="button"
                          className={`check-ring ${draft.selected ? 'checked' : ''}`}
                          style={{ width: 20, height: 20, minWidth: 20 }}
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
                          {draft.selected && <Check size={11} strokeWidth={2.25} />}
                        </button>

                        <span
                          className="allday-circle-btn"
                          style={{
                            width: 30,
                            height: 30,
                            backgroundColor: style.wash,
                            color: style.deep,
                            cursor: 'default',
                            flexShrink: 0,
                          }}
                        >
                          <Icon size={14} strokeWidth={1.75} />
                        </span>

                        <input
                          className="text-input"
                          style={{ minHeight: 36, flex: 1 }}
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
                      </div>

                      <div className="ai-draft-controls tnum">
                        <input
                          type="date"
                          className="text-input tnum"
                          style={{ width: 132, minHeight: 32, padding: '4px 8px' }}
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
                            style={{ width: 108, minHeight: 32, padding: '4px 8px' }}
                            value={draft.startTime !== null ? toTimeInputValue(draft.startTime) : ''}
                            onChange={(e) => {
                              const parsed = fromTimeInputValue(e.target.value);
                              setDrafts((prev) =>
                                prev.map((x) =>
                                  x.localId === draft.localId
                                    ? {
                                        ...x,
                                        startTime:
                                          parsed !== null ? snapMinutes(parsed, 15) : null,
                                      }
                                    : x
                                )
                              );
                            }}
                            aria-label="Draft start time"
                          />
                        )}
                        <select
                          className="text-input tnum"
                          style={{ width: 88, minHeight: 32, padding: '4px 8px' }}
                          value={draft.durationMinutes}
                          onChange={(e) =>
                            setDrafts((prev) =>
                              prev.map((x) =>
                                x.localId === draft.localId
                                  ? { ...x, durationMinutes: Number(e.target.value) }
                                  : x
                              )
                            )
                          }
                          aria-label="Draft duration"
                        >
                          {[15, 30, 45, 60, 90, 120].map((d) => (
                            <option key={d} value={d}>
                              {formatDuration(d)}
                            </option>
                          ))}
                        </select>

                        {draft.rrule && (
                          <span className="parsed-token-pill">
                            <Repeat2 size={11} strokeWidth={1.75} style={{ marginRight: 3 }} />
                            {describeRRule(draft.rrule)}
                          </span>
                        )}

                        {draft.energyLevel !== 0 && (
                          <span className="parsed-token-pill tnum">
                            <Zap size={11} strokeWidth={1.75} style={{ marginRight: 2 }} />
                            {draft.energyLevel > 0 ? `+${draft.energyLevel}` : draft.energyLevel}
                          </span>
                        )}

                        {overlaps && (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              fontSize: 11.5,
                              fontWeight: 600,
                              color: '#D6952A',
                            }}
                          >
                            <span
                              style={{
                                width: 6,
                                height: 6,
                                borderRadius: '50%',
                                background: '#D6952A',
                              }}
                            />
                            Overlap
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="sheet-sticky-footer">
          <button type="button" className="ghost-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="sky-btn"
            disabled={selectedDrafts.length === 0}
            onClick={() => {
              onSaveDrafts(selectedDrafts);
              onClose();
            }}
          >
            Add {selectedDrafts.length} {selectedDrafts.length === 1 ? 'task' : 'tasks'}
          </button>
        </div>
      </div>
    </div>
  );
}
