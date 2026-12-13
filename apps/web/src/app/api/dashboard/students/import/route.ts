import { NextResponse } from 'next/server';
import { z } from 'zod';
import { type LearnerImportRow } from '@somaa/shared';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';
import { normalizeLearnerRow, parseLearnerCsv } from '../../../../../lib/learner-import';
import { formatSeatLimitError, getSchoolSeatSummary } from '../../../../../lib/seat-capacity';

const jsonBatchSchema = z.object({
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(1000),
  autoCreateStreams: z.boolean().optional().default(true),
});

function toTitleCase(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : ''))
    .join(' ');
}

function normalizeGrade(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  const match = cleaned.match(/^(grade|form|pp|class|std|standard)\s*[-:]?\s*([a-z0-9]+)$/i);
  if (match) {
    const prefixRaw = match[1].toLowerCase();
    const prefix =
      prefixRaw === 'pp'
        ? 'PP'
        : prefixRaw === 'std' || prefixRaw === 'standard'
          ? 'Standard'
          : prefixRaw[0].toUpperCase() + prefixRaw.slice(1);
    return `${prefix} ${match[2].toUpperCase()}`;
  }
  return toTitleCase(cleaned);
}

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
  let learners: LearnerImportRow[];
  let autoCreateStreams = false;

  if (contentType.includes('application/json')) {
    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON import payload.' }, { status: 400 });
    }
    const parsed = jsonBatchSchema.safeParse(payload);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Provide at least one learner row to sync.' },
        { status: 400 },
      );
    }
    autoCreateStreams = parsed.data.autoCreateStreams;

    try {
      learners = parsed.data.rows.map((rawRow, index) => {
        const stringRecord: Record<string, string> = {};
        for (const [k, v] of Object.entries(rawRow)) {
          stringRecord[k] = v == null ? '' : String(v);
        }
        if (stringRecord.grade_level) {
          stringRecord.grade_level = normalizeGrade(stringRecord.grade_level);
        }
        if (stringRecord.stream_name) {
          stringRecord.stream_name = toTitleCase(stringRecord.stream_name);
        }
        return normalizeLearnerRow(stringRecord, index + 1);
      });
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : 'One or more rows are invalid.' },
        { status: 400 },
      );
    }
  } else {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json({ error: 'Upload a CSV file to import learners.' }, { status: 400 });
    }

    const file = formData.get('file');
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: 'Choose a CSV file to import.' }, { status: 400 });
    }
    if (file.size > 5_000_000) {
      return NextResponse.json({ error: 'CSV files must be smaller than 5 MB.' }, { status: 413 });
    }

    try {
      learners = parseLearnerCsv(await file.text());
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : 'Could not read the CSV file.' },
        { status: 400 },
      );
    }
  }

  const supabase = createSupabaseAdminClient();

  if (autoCreateStreams) {
    const { data: existingStreams } = await supabase
      .from('streams')
      .select('id, grade_level, stream_name')
      .eq('school_id', staff.schoolId);

    const streamLookup = new Map<string, { grade_level: string; stream_name: string }>();
    for (const s of existingStreams ?? []) {
      const key = `${normalizeGrade(s.grade_level).toLowerCase()}::${toTitleCase(s.stream_name).toLowerCase()}`;
      streamLookup.set(key, { grade_level: s.grade_level, stream_name: s.stream_name });
    }

    const missingStreams = new Map<string, { school_id: string; grade_level: string; stream_name: string }>();
    for (const row of learners) {
      const key = `${row.grade_level.toLowerCase()}::${row.stream_name.toLowerCase()}`;
      const matched = streamLookup.get(key);
      if (matched) {
        row.grade_level = matched.grade_level;
        row.stream_name = matched.stream_name;
      } else if (!missingStreams.has(key)) {
        missingStreams.set(key, {
          school_id: staff.schoolId,
          grade_level: row.grade_level,
          stream_name: row.stream_name,
        });
      }
    }

    if (missingStreams.size > 0) {
      const { error: createStreamsError } = await supabase
        .from('streams')
        .insert(Array.from(missingStreams.values()));
      if (createStreamsError) {
        console.error('Auto stream creation during import failed:', createStreamsError.message);
        return NextResponse.json(
          { error: 'Could not automatically create the new grade/stream for this batch.' },
          { status: 500 },
        );
      }
    }
  }

  const admissionNumbers = learners.map((row) => row.admission_number);
  const { data: existingRows } = await supabase
    .from('learners')
    .select('admission_number')
    .eq('school_id', staff.schoolId)
    .in('admission_number', admissionNumbers);

  const existingSet = new Set((existingRows ?? []).map((row) => row.admission_number));
  const netNewCount = learners.filter((row) => !existingSet.has(row.admission_number)).length;

  if (netNewCount > 0) {
    const seatSummary = await getSchoolSeatSummary(supabase, staff.schoolId);
    if (seatSummary.activeLearnerCount + netNewCount > seatSummary.maxAllowedLearners) {
      return NextResponse.json(
        { error: formatSeatLimitError(seatSummary, netNewCount) },
        { status: 402 },
      );
    }
  }

  const { data, error } = await supabase.rpc('import_learners_for_school', {
    p_school_id: staff.schoolId,
    p_rows: learners,
  });

  if (error) {
    console.error('Bulk learner import failed:', error.message);
    return NextResponse.json(
      { error: 'Import was not saved. Check that admission numbers are unique and streams exist.' },
      { status: 400 },
    );
  }

  return NextResponse.json({ created: data }, { status: 201 });
}
