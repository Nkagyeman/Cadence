import { sanitizeAiDrafts, type SanitizedIntakeDraft } from '../../src/lib/ai/sanitize.js';
import { parseIntakeLines, type ParsedQuickAdd } from '../../src/lib/schedule/quick-parse.js';

function getEnv(): Record<string, string | undefined> {
  const g = globalThis as unknown as {
    process?: { env?: Record<string, string | undefined> };
  };
  return g.process?.env ?? {};
}

const MAX_BODY_BYTES = 2_500_000;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;

// In-memory sliding-window rate limiter; note that serverless cold starts and
// multiple concurrent instances reset or isolate this per-instance counter.
const rateBuckets = new Map<string, number[]>();

function checkRateLimit(key: string, nowMs = Date.now()): boolean {
  const prev = rateBuckets.get(key) ?? [];
  const recent = prev.filter((ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    rateBuckets.set(key, recent);
    return false;
  }
  recent.push(nowMs);
  rateBuckets.set(key, recent);
  return true;
}

interface IntakeRequestBody {
  mode?: 'text' | 'voice' | 'image';
  text?: string;
  imageDataUrl?: string;
  mimeType?: string;
  baseDate?: string;
  defaultDate?: string;
  timezone?: string;
  busyRanges?: Array<{ date: string; start: string; end: string; title: string }>;
}

async function verifySupabaseAuthIfConfigured(
  request: Request
): Promise<{ ok: true; userId: string } | { ok: false; status: number; error: string }> {
  const env = getEnv();
  const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const supabaseAnonKey =
    env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    // Local / pre-auth deployment phase: identify caller safely for rate limiting
    const fallbackId =
      request.headers.get('x-cadence-client-id') ||
      request.headers.get('x-forwarded-for') ||
      'local-client';
    return { ok: true, userId: fallbackId };
  }

  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Authentication required' };
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return { ok: false, status: 401, error: 'Authentication required' };
  }

  try {
    const res = await fetch(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnonKey,
      },
    });
    if (!res.ok) {
      return { ok: false, status: 401, error: 'Invalid session token' };
    }
    const user = (await res.json()) as { id?: string };
    return { ok: true, userId: user.id || 'authenticated-user' };
  } catch {
    return { ok: false, status: 401, error: 'Unable to verify session' };
  }
}

function buildSystemPrompt(body: IntakeRequestBody): string {
  const busySummary = (body.busyRanges ?? [])
    .slice(0, 30)
    .map((b) => `- ${b.date} ${b.start}-${b.end}: ${b.title}`)
    .join('\n');

  return [
    'You extract structured daily schedule tasks from user text, voice transcripts, or calendar/notes screenshots.',
    `Today's local date: ${body.baseDate || '2026-12-30'}.`,
    body.defaultDate && body.defaultDate !== body.baseDate
      ? `Currently viewed date (use when no date is specified): ${body.defaultDate}.`
      : '',
    `User IANA timezone: ${body.timezone || 'UTC'}.`,
    busySummary ? `Existing busy blocks (avoid overlaps when picking times):\n${busySummary}` : '',
    'Resolve relative dates ("in two days", "next week", "2 weeks from now", "tomorrow"), named holidays ("New Years" -> Jan 1, "New Year\'s Eve" -> Dec 31, "Christmas" -> Dec 25), and calendar dates ("Jan 15") accurately forward from today\'s local date.',
    'When a date is given without a specific clock time, infer meal/time-of-day context if clear (e.g. lunch -> 12:30 60m, dinner -> 19:00 60m) or set isAllDay: true so the task appears on that future date instead of an undated Inbox.',
    'When the user gives a time range such as "12:30-2:30" or "6-7", infer natural AM/PM end hour when omitted (e.g. 12:30 to 14:30 = 120 durationMinutes) and compute durationMinutes from the full range.',
    'Return ONLY a JSON object: {"drafts": [...]}. Each draft item supports:',
    '{ title, notes, date (YYYY-MM-DD or null), startTime ("HH:MM" 24h or null), durationMinutes (15..720 integer), isAllDay (boolean), rrule (RFC 5545 string without RRULE: prefix or null), energyLevel (-3..2 integer), colorToken ("sky"|"indigo"|"mint"|"amber"|"coral"|"lavender"), iconKey (lucide slug), notificationOffsets (integer minutes array), subtasks (string array) }.',
  ]
    .filter(Boolean)
    .join('\n');
}

async function callGemini(
  apiKey: string,
  body: IntakeRequestBody
): Promise<unknown> {
  const model = getEnv().AI_INTAKE_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const parts: Array<Record<string, unknown>> = [
    { text: buildSystemPrompt(body) },
  ];

  if (body.text) {
    parts.push({ text: `Input:\n${body.text}` });
  }

  if (body.mode === 'image' && body.imageDataUrl) {
    const commaIdx = body.imageDataUrl.indexOf(',');
    const base64Data =
      commaIdx >= 0 ? body.imageDataUrl.slice(commaIdx + 1) : body.imageDataUrl;
    parts.push({
      inlineData: {
        mimeType: body.mimeType || 'image/jpeg',
        data: base64Data,
      },
    });
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.2,
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini request failed (${res.status})`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  const parsed = JSON.parse(rawText) as { drafts?: unknown };
  return parsed.drafts ?? parsed;
}

async function callOpenAI(
  apiKey: string,
  body: IntakeRequestBody
): Promise<unknown> {
  const model = getEnv().AI_INTAKE_MODEL || 'gpt-4o-mini';
  const content: Array<Record<string, unknown>> = [
    { type: 'text', text: body.text || 'Extract all schedule items from this image.' },
  ];

  if (body.mode === 'image' && body.imageDataUrl) {
    content.push({
      type: 'image_url',
      image_url: { url: body.imageDataUrl },
    });
  }

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: buildSystemPrompt(body) },
        { role: 'user', content },
      ],
    }),
  });

  if (!res.ok) {
    throw new Error(`OpenAI request failed (${res.status})`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawText = json.choices?.[0]?.message?.content || '{}';
  const parsed = JSON.parse(rawText) as { drafts?: unknown };
  return parsed.drafts ?? parsed;
}

export async function handleIntakePost(request: Request): Promise<Response> {
  const auth = await verifySupabaseAuthIfConfigured(request);
  if (!auth.ok) {
    return Response.json({ error: auth.error }, { status: auth.status });
  }

  if (!checkRateLimit(auth.userId)) {
    return Response.json(
      { error: 'Rate limit exceeded. Please wait a minute and try again.' },
      { status: 429 }
    );
  }

  const rawText = await request.text();
  if (rawText.length > MAX_BODY_BYTES) {
    return Response.json(
      { error: 'Payload too large. Compress images below 1.5MB before uploading.' },
      { status: 413 }
    );
  }

  let body: IntakeRequestBody;
  try {
    body = JSON.parse(rawText) as IntakeRequestBody;
  } catch {
    return Response.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }

  const mode = body.mode ?? 'text';
  const baseDate = body.baseDate || new Date().toISOString().slice(0, 10);
  const defaultDate = body.defaultDate || baseDate;
  const timezone = body.timezone || 'UTC';

  if (mode === 'image') {
    if (!body.imageDataUrl || !body.mimeType || !ALLOWED_IMAGE_MIMES.has(body.mimeType)) {
      return Response.json(
        { error: 'Image mode requires image/jpeg, image/png, or image/webp.' },
        { status: 400 }
      );
    }
  }

  const env = getEnv();
  const geminiKey =
    env.GEMINI_API_KEY || env.GOOGLE_GENERATIVE_AI_API_KEY;
  const openAiKey = env.OPENAI_API_KEY;

  if (geminiKey) {
    try {
      const rawDrafts = await callGemini(geminiKey, body);
      const drafts: SanitizedIntakeDraft[] = sanitizeAiDrafts(rawDrafts, {
        baseDate: defaultDate,
        timezone,
      });
      return Response.json({ mode: 'gemini', drafts });
    } catch {
      // Fall through to deterministic fallback if text/voice was provided
    }
  } else if (openAiKey) {
    try {
      const rawDrafts = await callOpenAI(openAiKey, body);
      const drafts: SanitizedIntakeDraft[] = sanitizeAiDrafts(rawDrafts, {
        baseDate: defaultDate,
        timezone,
      });
      return Response.json({ mode: 'openai', drafts });
    } catch {
      // Fall through cleanly
    }
  }

  if (mode === 'image') {
    return Response.json({
      mode: 'local_fallback',
      drafts: [],
      notice:
        'Screenshot parsing requires GEMINI_API_KEY or OPENAI_API_KEY in Vercel environment variables.',
    });
  }

  const parsedLines = parseIntakeLines(body.text || '', {
    baseDate,
    defaultDate,
    timezone,
  });
  const drafts = sanitizeAiDrafts(
    parsedLines.map((p: ParsedQuickAdd) => ({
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
    { baseDate: defaultDate, timezone }
  );

  return Response.json({
    mode: 'local_fallback',
    drafts,
    notice:
      'Parsed with local quick-parser (add GEMINI_API_KEY or OPENAI_API_KEY in Vercel for full AI extraction).',
  });
}

export async function POST(request: Request): Promise<Response> {
  return handleIntakePost(request);
}
