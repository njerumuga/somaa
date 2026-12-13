import mammoth from 'mammoth';
import { normalizeKenyanPhone } from '@somaa/shared';

export interface ExtractedLearnerDraft {
  admission_number: string;
  first_name: string;
  last_name: string;
  gender: 'M' | 'F';
  grade_level: string;
  stream_name: string;
  boarding_status: 'day' | 'boarding';
  guardian_name: string;
  guardian_phone: string;
  confidence_note?: string;
}

const GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3-flash-preview',
  'gemini-2.5-flash-lite',
];

function normalizeGender(raw: string): 'M' | 'F' {
  const val = raw.trim().toLowerCase();
  if (val === 'f' || val === 'female' || val === 'girl' || val === 'g' || val === 'w') return 'F';
  return 'M';
}

function normalizeBoarding(raw: string): 'day' | 'boarding' {
  const val = raw.trim().toLowerCase();
  if (val.startsWith('board') || val === 'b') return 'boarding';
  return 'day';
}

function splitFullName(fullName: string): { first_name: string; last_name: string } {
  const parts = fullName.trim().replace(/\s+/g, ' ').split(' ').filter(Boolean);
  if (parts.length === 0) return { first_name: '', last_name: '' };
  if (parts.length === 1) return { first_name: parts[0], last_name: parts[0] };
  return {
    first_name: parts[0],
    last_name: parts.slice(1).join(' '),
  };
}

function cleanPhone(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const digitsOnly = trimmed.replace(/[^\d+]/g, '');
  return normalizeKenyanPhone(digitsOnly) ?? '';
}

export function postProcessExtractedRows(
  rawRows: Array<Partial<ExtractedLearnerDraft> & { full_name?: string }>,
  defaults: {
    gradeLevel?: string;
    streamName?: string;
    existingAdmissionNumbers?: Set<string>;
  },
): ExtractedLearnerDraft[] {
  const usedAdm = new Set(
    Array.from(defaults.existingAdmissionNumbers ?? []).map((a) => a.trim().toUpperCase()),
  );
  const gradePrefix = (defaults.gradeLevel || 'ADM')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 6) || 'ADM';
  const yearSuffix = String(new Date().getFullYear()).slice(-2);
  let autoSeq = 1;

  const nextAutoAdm = () => {
    while (true) {
      const candidate = `${gradePrefix}-${yearSuffix}-${String(autoSeq).padStart(3, '0')}`;
      autoSeq += 1;
      if (!usedAdm.has(candidate)) {
        usedAdm.add(candidate);
        return candidate;
      }
    }
  };

  const results: ExtractedLearnerDraft[] = [];

  for (const raw of rawRows) {
    let firstName = (raw.first_name ?? '').trim();
    let lastName = (raw.last_name ?? '').trim();
    if ((!firstName || !lastName) && raw.full_name) {
      const split = splitFullName(raw.full_name);
      firstName = firstName || split.first_name;
      lastName = lastName || split.last_name;
    } else if (firstName && !lastName && firstName.includes(' ')) {
      const split = splitFullName(firstName);
      firstName = split.first_name;
      lastName = split.last_name;
    }

    if (!firstName && !lastName) continue;
    if (!lastName) lastName = firstName;
    if (!firstName) firstName = lastName;

    let adm = (raw.admission_number ?? '').trim().toUpperCase();
    let note = raw.confidence_note ?? '';
    if (!adm) {
      adm = nextAutoAdm();
      note = note ? `${note}; auto-assigned adm no.` : 'Auto-assigned adm no.';
    } else {
      usedAdm.add(adm);
    }

    const gradeLevel = (raw.grade_level ?? '').trim() || defaults.gradeLevel || 'Grade 1';
    const streamName = (raw.stream_name ?? '').trim() || defaults.streamName || 'Main';
    const guardianPhone = cleanPhone(raw.guardian_phone ?? '');
    let guardianName = (raw.guardian_name ?? '').trim();

    if (guardianPhone && !guardianName) {
      guardianName = `Parent of ${firstName}`;
    } else if (guardianName && !guardianPhone) {
      note = note ? `${note}; add guardian phone or clear name` : 'Add guardian phone or clear name';
    }

    results.push({
      admission_number: adm.slice(0, 64),
      first_name: firstName.slice(0, 120),
      last_name: lastName.slice(0, 120),
      gender: normalizeGender(raw.gender ?? 'M'),
      grade_level: gradeLevel.slice(0, 80),
      stream_name: streamName.slice(0, 80),
      boarding_status: normalizeBoarding(raw.boarding_status ?? 'day'),
      guardian_name: guardianName.slice(0, 120),
      guardian_phone: guardianPhone,
      ...(note ? { confidence_note: note } : {}),
    });
  }

  return results;
}

function parseFlexibleDelimited(text: string): Array<Partial<ExtractedLearnerDraft> & { full_name?: string }> {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const splitLine = (line: string) => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const rawHeaders = splitLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const findIdx = (candidates: string[]) =>
    rawHeaders.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const admIdx = findIdx(['admissionnumber', 'admissionno', 'admno', 'adm', 'regno', 'upi', 'nemis']);
  const firstIdx = findIdx(['firstname', 'fname', 'givenname']);
  const lastIdx = findIdx(['lastname', 'surname', 'lname', 'familyname', 'othername']);
  const fullIdx = findIdx(['fullname', 'learnername', 'studentname', 'pupilname', 'name', 'learner', 'student']);
  const genderIdx = findIdx(['gender', 'sex']);
  const gradeIdx = findIdx(['gradelevel', 'grade', 'class', 'form', 'level']);
  const streamIdx = findIdx(['streamname', 'stream', 'section']);
  const boardIdx = findIdx(['boardingstatus', 'boarding', 'status', 'residence']);
  const gNameIdx = findIdx(['guardianname', 'parentname', 'guardian', 'parent', 'contactname']);
  const gPhoneIdx = findIdx(['guardianphone', 'parentphone', 'phone', 'mobile', 'tel', 'contact']);

  if (firstIdx === -1 && fullIdx === -1) return [];

  const rows: Array<Partial<ExtractedLearnerDraft> & { full_name?: string }> = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cells = splitLine(lines[i]);
    if (cells.every((c) => !c)) continue;
    rows.push({
      admission_number: admIdx >= 0 ? cells[admIdx] : '',
      first_name: firstIdx >= 0 ? cells[firstIdx] : '',
      last_name: lastIdx >= 0 ? cells[lastIdx] : '',
      full_name: fullIdx >= 0 ? cells[fullIdx] : '',
      gender: (genderIdx >= 0 ? cells[genderIdx] : 'M') as 'M' | 'F',
      grade_level: gradeIdx >= 0 ? cells[gradeIdx] : '',
      stream_name: streamIdx >= 0 ? cells[streamIdx] : '',
      boarding_status: (boardIdx >= 0 ? cells[boardIdx] : 'day') as 'day' | 'boarding',
      guardian_name: gNameIdx >= 0 ? cells[gNameIdx] : '',
      guardian_phone: gPhoneIdx >= 0 ? cells[gPhoneIdx] : '',
    });
  }
  return rows;
}

async function extractWithGemini(
  parts: Array<Record<string, unknown>>,
  defaults: { gradeLevel?: string; streamName?: string },
): Promise<Array<Partial<ExtractedLearnerDraft> & { full_name?: string }>> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server yet. Add GEMINI_API_KEY to your environment variables to scan photos, PDFs, and Word documents.',
    );
  }

  const contextHint = [
    defaults.gradeLevel ? `Default grade/class if not written on the page: "${defaults.gradeLevel}".` : '',
    defaults.streamName ? `Default stream if not written on the page: "${defaults.streamName}".` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const prompt = [
    'You are digitizing a Kenyan school student register, class list, or admission book.',
    'Extract every single learner/student row visible in the document or photo.',
    'Rules:',
    '- Split names into first_name (given name) and last_name (surname / other names).',
    '- Normalize gender to "M" or "F" (infer from Boy/Girl, M/F, Male/Female, or Kenyan given name if unambiguous; default "M" if unclear).',
    '- Extract admission_number if present (leave empty string "" if the register has no admission numbers).',
    '- Extract grade_level (e.g. "Grade 5", "Form 2", "PP 2") and stream_name (e.g. "Blue", "East", "Main") if visible.',
    '- Normalize boarding_status to "day" or "boarding" (default "day").',
    '- Extract guardian_name and guardian_phone (Kenyan phone numbers like 07..., 01..., +254...) if present.',
    '- Ignore column headers, totals, teacher signatures, and crossed-out duplicate lines.',
    contextHint,
  ]
    .filter(Boolean)
    .join('\n');

  const requestBody = JSON.stringify({
    contents: [
      {
        role: 'user',
        parts: [{ text: prompt }, ...parts],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          learners: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                admission_number: { type: 'STRING' },
                first_name: { type: 'STRING' },
                last_name: { type: 'STRING' },
                gender: { type: 'STRING', enum: ['M', 'F'] },
                grade_level: { type: 'STRING' },
                stream_name: { type: 'STRING' },
                boarding_status: { type: 'STRING', enum: ['day', 'boarding'] },
                guardian_name: { type: 'STRING' },
                guardian_phone: { type: 'STRING' },
              },
              required: ['first_name', 'last_name', 'gender'],
            },
          },
        },
        required: ['learners'],
      },
    },
  });

  let payload: any = null;
  let lastError = 'Gemini models are temporarily busy. Please try again in a few seconds.';

  for (const model of GEMINI_MODELS) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: requestBody,
          signal: AbortSignal.timeout(45000),
        },
      );

      payload = await response.json();
      if (response.ok) {
        lastError = '';
        break;
      }

      const apiMsg: string = payload?.error?.message || `Gemini API returned ${response.status}`;
      lastError = apiMsg;
      const isTransient =
        response.status === 429 ||
        response.status === 503 ||
        /high demand|overloaded|try again|unavailable|no longer available|not found/i.test(apiMsg);

      if (!isTransient) {
        throw new Error(`Smart scan failed: ${apiMsg}`);
      }
      if (attempt === 0 && (response.status === 429 || response.status === 503)) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
      } else {
        break;
      }
    }
    if (!lastError) break;
  }

  if (lastError) {
    throw new Error(`Smart scan failed: ${lastError}`);
  }

  const rawText: string =
    payload?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{"learners":[]}';
  const parsed = JSON.parse(rawText) as {
    learners?: Array<Partial<ExtractedLearnerDraft> & { full_name?: string }>;
  };
  return Array.isArray(parsed.learners) ? parsed.learners : [];
}

export async function extractLearnersFromFile(
  file: File,
  defaults: {
    gradeLevel?: string;
    streamName?: string;
    existingAdmissionNumbers?: Set<string>;
  },
): Promise<{ learners: ExtractedLearnerDraft[]; sourceType: string }> {
  const fileName = file.name.toLowerCase();
  const mimeType = (file.type || '').toLowerCase();
  const buffer = Buffer.from(await file.arrayBuffer());

  if (
    fileName.endsWith('.csv') ||
    fileName.endsWith('.tsv') ||
    mimeType === 'text/csv' ||
    mimeType === 'text/tab-separated-values'
  ) {
    const text = buffer.toString('utf-8');
    const parsed = parseFlexibleDelimited(text);
    if (parsed.length > 0) {
      return {
        learners: postProcessExtractedRows(parsed, defaults),
        sourceType: 'CSV / Spreadsheet',
      };
    }
    const aiRows = await extractWithGemini([{ text: `CSV content:\n${text.slice(0, 80000)}` }], defaults);
    return {
      learners: postProcessExtractedRows(aiRows, defaults),
      sourceType: 'CSV / Spreadsheet',
    };
  }

  if (
    fileName.endsWith('.docx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const { value: docText } = await mammoth.extractRawText({ buffer });
    if (!docText.trim()) {
      throw new Error('This Word document appears to be empty.');
    }
    const aiRows = await extractWithGemini(
      [{ text: `Word document class list:\n${docText.slice(0, 80000)}` }],
      defaults,
    );
    return {
      learners: postProcessExtractedRows(aiRows, defaults),
      sourceType: 'Word Document (.docx)',
    };
  }

  if (fileName.endsWith('.txt') || mimeType === 'text/plain') {
    const text = buffer.toString('utf-8');
    const aiRows = await extractWithGemini([{ text: `Text roster:\n${text.slice(0, 80000)}` }], defaults);
    return {
      learners: postProcessExtractedRows(aiRows, defaults),
      sourceType: 'Text File',
    };
  }

  if (fileName.endsWith('.pdf') || mimeType === 'application/pdf') {
    const aiRows = await extractWithGemini(
      [
        {
          inlineData: {
            mimeType: 'application/pdf',
            data: buffer.toString('base64'),
          },
        },
      ],
      defaults,
    );
    return {
      learners: postProcessExtractedRows(aiRows, defaults),
      sourceType: 'PDF Document',
    };
  }

  if (
    mimeType.startsWith('image/') ||
    /\.(jpg|jpeg|png|webp|heic|heif)$/i.test(fileName)
  ) {
    const resolvedMime = mimeType.startsWith('image/')
      ? mimeType
      : fileName.endsWith('.png')
        ? 'image/png'
        : fileName.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';

    const aiRows = await extractWithGemini(
      [
        {
          inlineData: {
            mimeType: resolvedMime,
            data: buffer.toString('base64'),
          },
        },
      ],
      defaults,
    );
    return {
      learners: postProcessExtractedRows(aiRows, defaults),
      sourceType: 'Book / Register Photo',
    };
  }

  throw new Error('Unsupported file format. Upload a photo (JPG/PNG), PDF, Word (.docx), or CSV file.');
}
