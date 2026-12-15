export type ExtractedSlotType = 'lesson' | 'break' | 'lunch' | 'assembly' | 'clubs' | 'games';

export interface ExtractedBellSlot {
  day_of_week: number; // 1=Mon .. 6=Sat
  period_index: number; // 1..20
  start_time: string; // HH:MM
  end_time: string; // HH:MM
  label: string;
  slot_type: ExtractedSlotType;
}

export interface ExtractedTimetableEntry {
  grade_level: string;
  stream_name: string;
  day_of_week: number; // 1=Mon .. 6=Sat
  period_index: number; // 1..20
  subject_name: string;
  teacher_name: string;
  room_name: string;
}

export interface SmartTimetableExtraction {
  bellSlots: ExtractedBellSlot[];
  entries: ExtractedTimetableEntry[];
}

const GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-3-flash-preview',
];

function normalizeTime(raw: unknown, fallback: string): string {
  const str = String(raw ?? '').trim();
  const match = str.match(/(\d{1,2})[:.](\d{2})/);
  if (!match) return fallback;
  const h = Math.min(23, Math.max(0, Number(match[1])));
  const m = Math.min(59, Math.max(0, Number(match[2])));
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function normalizeGrade(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'Grade 1';
  const match = cleaned.match(/^(grade|form|pp|class|std|standard)\s*[-:]?\s*([a-z0-9]+)$/i);
  if (match) {
    const p = match[1].toLowerCase();
    const prefix =
      p === 'pp' ? 'PP' : p === 'std' || p === 'standard' ? 'Standard' : p[0].toUpperCase() + p.slice(1);
    return `${prefix} ${match[2].toUpperCase()}`;
  }
  return cleaned;
}

function normalizeTitle(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  return cleaned || fallback;
}

export async function extractTimetableWithGemini(options: {
  fileBytes: Uint8Array;
  mimeType: string;
  fileName: string;
  defaultGrade?: string;
  defaultStream?: string;
}): Promise<SmartTimetableExtraction> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment variables.');
  }

  const { fileBytes, mimeType, fileName, defaultGrade, defaultStream } = options;
  const lowerName = fileName.toLowerCase();
  const isTextLike =
    mimeType.startsWith('text/') ||
    mimeType.includes('csv') ||
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.tsv') ||
    lowerName.endsWith('.txt');

  const parts: Array<Record<string, unknown>> = [];
  if (isTextLike) {
    const textContent = new TextDecoder('utf-8', { fatal: false }).decode(fileBytes).slice(0, 120_000);
    parts.push({ text: `File (${fileName}):\n${textContent}` });
  } else {
    const base64 = Buffer.from(fileBytes).toString('base64');
    const resolvedMime =
      mimeType && mimeType !== 'application/octet-stream'
        ? mimeType
        : lowerName.endsWith('.pdf')
          ? 'application/pdf'
          : lowerName.endsWith('.png')
            ? 'image/png'
            : lowerName.endsWith('.webp')
              ? 'image/webp'
              : 'image/jpeg';
    parts.push({
      inlineData: {
        mimeType: resolvedMime,
        data: base64,
      },
    });
  }

  const hintLines: string[] = [];
  if (defaultGrade) hintLines.push(`Default Grade/Class if not shown on document: ${defaultGrade}`);
  if (defaultStream) hintLines.push(`Default Stream if not shown on document: ${defaultStream}`);

  const prompt = [
    'Extract the Kenyan school bell schedule and class timetable lessons from this document.',
    'Rules:',
    '- activeDays: integers 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat present on the timetable.',
    '- bellTemplate: list each chronological time slot of the day ONCE with period_index (1..20), start_time (24h HH:MM), end_time (24h HH:MM), label, and slot_type ("lesson", "break", "lunch", "assembly", "clubs", or "games").',
    '- entries: list every teaching lesson cell with grade_level (e.g. "Grade 5"), stream_name (e.g. "East" or "A"), day_of_week (1..6), period_index (matching bellTemplate), subject_name, teacher_name (or ""), and room_name (or "").',
    '- Keep output concise and accurate.',
    ...hintLines,
  ].join('\n');

  const requestBody = JSON.stringify({
    contents: [
      {
        role: 'user',
        parts: [{ text: prompt }, ...parts],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      thinkingConfig: { thinkingBudget: 0 },
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          activeDays: {
            type: 'ARRAY',
            items: { type: 'INTEGER' },
          },
          bellTemplate: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                period_index: { type: 'INTEGER' },
                start_time: { type: 'STRING' },
                end_time: { type: 'STRING' },
                label: { type: 'STRING' },
                slot_type: {
                  type: 'STRING',
                  enum: ['lesson', 'break', 'lunch', 'assembly', 'clubs', 'games'],
                },
              },
              required: ['period_index', 'start_time', 'end_time', 'label', 'slot_type'],
            },
          },
          entries: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                grade_level: { type: 'STRING' },
                stream_name: { type: 'STRING' },
                day_of_week: { type: 'INTEGER' },
                period_index: { type: 'INTEGER' },
                subject_name: { type: 'STRING' },
                teacher_name: { type: 'STRING' },
                room_name: { type: 'STRING' },
              },
              required: ['grade_level', 'stream_name', 'day_of_week', 'period_index', 'subject_name'],
            },
          },
        },
        required: ['activeDays', 'bellTemplate', 'entries'],
      },
    },
  });

  let payload: Record<string, unknown> | null = null;
  let lastError = 'Gemini models are temporarily busy. Please try again in a few seconds.';

  for (const model of GEMINI_MODELS) {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
        signal: AbortSignal.timeout(45000),
      },
    );

    payload = (await response.json()) as Record<string, unknown>;
    if (response.ok) {
      lastError = '';
      break;
    }

    const errObj = payload?.error as { message?: string } | undefined;
    const apiMsg = errObj?.message || `Gemini API returned ${response.status}`;
    lastError = apiMsg;
    const isTransient =
      response.status === 429 ||
      response.status === 503 ||
      /high demand|overloaded|try again|unavailable|no longer available|not found|thinking/i.test(apiMsg);

    if (!isTransient) {
      throw new Error(`Smart scan failed: ${apiMsg}`);
    }
  }

  if (lastError) {
    throw new Error(`Smart scan failed: ${lastError}`);
  }

  const candidates = payload?.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }> | undefined;
  const rawText = candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
  let parsed: {
    activeDays?: number[];
    bellTemplate?: Array<Record<string, unknown>>;
    entries?: Array<Record<string, unknown>>;
  };
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Could not parse timetable data from the scanned document.');
  }

  const allowedTypes = new Set<ExtractedSlotType>(['lesson', 'break', 'lunch', 'assembly', 'clubs', 'games']);

  const entries: ExtractedTimetableEntry[] = (parsed.entries ?? [])
    .filter((item) => String(item.subject_name ?? '').trim().length > 0)
    .map((item, idx) => {
      const grade_level = normalizeGrade(String(item.grade_level || defaultGrade || 'Grade 1'));
      const stream_name = normalizeTitle(String(item.stream_name || defaultStream || 'A'), 'A');
      const day_of_week = Math.min(6, Math.max(1, Number(item.day_of_week) || 1));
      const period_index = Math.min(20, Math.max(1, Number(item.period_index) || idx + 1));
      return {
        grade_level,
        stream_name,
        day_of_week,
        period_index,
        subject_name: normalizeTitle(String(item.subject_name ?? ''), 'Lesson'),
        teacher_name: String(item.teacher_name ?? '').trim(),
        room_name: String(item.room_name ?? '').trim(),
      };
    })
    .sort((a, b) => a.day_of_week - b.day_of_week || a.period_index - b.period_index);

  const detectedDays = [
    ...new Set([
      ...(parsed.activeDays ?? []).map((d) => Number(d)).filter((d) => d >= 1 && d <= 6),
      ...entries.map((e) => e.day_of_week),
    ]),
  ].sort((a, b) => a - b);
  const daysToExpand = detectedDays.length > 0 ? detectedDays : [1, 2, 3, 4, 5];

  const templateSlots = (parsed.bellTemplate ?? []).map((slot, idx) => {
    const period = Math.min(20, Math.max(1, Number(slot.period_index) || idx + 1));
    const slotTypeRaw = String(slot.slot_type ?? 'lesson').toLowerCase() as ExtractedSlotType;
    const slot_type: ExtractedSlotType = allowedTypes.has(slotTypeRaw) ? slotTypeRaw : 'lesson';
    return {
      period_index: period,
      start_time: normalizeTime(slot.start_time, '08:00'),
      end_time: normalizeTime(slot.end_time, '08:40'),
      label: normalizeTitle(
        String(slot.label ?? ''),
        slot_type === 'lesson' ? `Lesson ${period}` : slot_type.toUpperCase(),
      ),
      slot_type,
    };
  });

  const bellSlots: ExtractedBellSlot[] = [];
  for (const day of daysToExpand) {
    for (const tmpl of templateSlots) {
      bellSlots.push({
        day_of_week: day,
        period_index: tmpl.period_index,
        start_time: tmpl.start_time,
        end_time: tmpl.end_time,
        label: tmpl.label,
        slot_type: tmpl.slot_type,
      });
    }
  }

  return { bellSlots, entries };
}
