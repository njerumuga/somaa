import { NextResponse } from 'next/server';
import { z } from 'zod';
import { normalizeKenyanPhone } from '@somaa/shared';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';
import { normalizeLearnerRow } from '../../../../lib/learner-import';
import { formatSeatLimitError, getSchoolSeatSummary } from '../../../../lib/seat-capacity';

const WORD_NUMBERS: Record<string, string> = {
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  eleven: '11',
  twelve: '12',
};

function toTitleCase(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : ''))
    .join(' ');
}

function normalizeGradeLevel(raw: string): string {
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
    const numRaw = match[2].toLowerCase();
    const num = WORD_NUMBERS[numRaw] ?? match[2].toUpperCase();
    return `${prefix} ${num}`;
  }
  return toTitleCase(cleaned);
}

const streamSchema = z.object({
  type: z.literal('stream'),
  grade_level: z.string().trim().min(1).max(80),
  stream_name: z.string().trim().min(1).max(80),
});

const updateStreamSchema = z.object({
  type: z.literal('update-stream'),
  id: z.string().uuid(),
  grade_level: z.string().trim().min(1).max(80),
  stream_name: z.string().trim().min(1).max(80),
  class_teacher_id: z.string().uuid().nullable().optional(),
});

const learnerSchema = z.object({
  type: z.literal('learner'),
  admission_number: z.string().trim().min(1).max(64),
  first_name: z.string().trim().min(1).max(120),
  last_name: z.string().trim().min(1).max(120),
  gender: z.string().min(1),
  grade_level: z.string().trim().min(1).max(80),
  stream_name: z.string().trim().min(1).max(80),
  boarding_status: z.string().min(1),
  guardian_name: z.string().trim().max(120).optional().default(''),
  guardian_phone: z.string().trim().max(40).optional().default(''),
  student_email: z.string().trim().email().or(z.literal('')).optional().default(''),
  student_phone: z.string().trim().max(40).optional().default(''),
});

const createSchema = z.discriminatedUnion('type', [streamSchema, learnerSchema]);

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal', 'teacher']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const [streamsResult, learnersResult, teachersResult] = await Promise.all([
    supabase
      .from('streams')
      .select('id, school_id, grade_level, stream_name, class_teacher_id')
      .eq('school_id', staff.schoolId)
      .order('grade_level')
      .order('stream_name'),
    supabase
      .from('learners')
      .select(
        'id, school_id, admission_number, nemis_upi, first_name, last_name, gender, stream_id, guardian_id, boarding_status, status, created_at, stream:streams(grade_level, stream_name)',
      )
      .eq('school_id', staff.schoolId)
      .order('admission_number')
      .range(0, 4999),
    supabase
      .from('staff_profiles')
      .select('id, full_name, role, phone')
      .eq('school_id', staff.schoolId)
      .eq('is_active', true)
      .in('role', ['teacher', 'principal', 'admin'])
      .order('full_name'),
  ]);

  if (streamsResult.error || learnersResult.error) {
    console.error('Student workspace load failed:', {
      streams: streamsResult.error?.message,
      learners: learnersResult.error?.message,
    });
    return NextResponse.json({ error: 'Could not load students and streams.' }, { status: 500 });
  }

  return NextResponse.json({
    streams: streamsResult.data,
    learners: learnersResult.data,
    teachers: teachersResult.data ?? [],
    role: staff.role,
    userId: staff.userId,
  });
}

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const parsed = createSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Please check the form and try again.' },
      { status: 400 },
    );
  }

  const supabase = createSupabaseAdminClient();
  if (parsed.data.type === 'stream') {
    const normalizedGrade = normalizeGradeLevel(parsed.data.grade_level);
    const normalizedStream = toTitleCase(parsed.data.stream_name);

    const { data: existingStreams } = await supabase
      .from('streams')
      .select('id, school_id, grade_level, stream_name')
      .eq('school_id', staff.schoolId);

    const duplicate = (existingStreams ?? []).find(
      (s) =>
        normalizeGradeLevel(s.grade_level).toLowerCase() === normalizedGrade.toLowerCase() &&
        toTitleCase(s.stream_name).toLowerCase() === normalizedStream.toLowerCase(),
    );
    if (duplicate) {
      return NextResponse.json(
        { error: `${duplicate.grade_level} · ${duplicate.stream_name} already exists.` },
        { status: 409 },
      );
    }

    const { data, error } = await supabase
      .from('streams')
      .insert({
        school_id: staff.schoolId,
        grade_level: normalizedGrade,
        stream_name: normalizedStream,
      })
      .select('id, school_id, grade_level, stream_name')
      .single();

    if (error) {
      console.error('Stream creation failed:', error.message);
      return NextResponse.json({ error: 'Could not save this stream.' }, { status: 500 });
    }
    return NextResponse.json({ stream: data }, { status: 201 });
  }

  const studentPhone = parsed.data.student_phone
    ? normalizeKenyanPhone(parsed.data.student_phone)
    : '';
  if (parsed.data.student_phone && !studentPhone) {
    return NextResponse.json({ error: 'Enter a valid Kenyan student portal phone number.' }, { status: 400 });
  }

  let learner;
  try {
    learner = normalizeLearnerRow({
      admission_number: parsed.data.admission_number,
      first_name: parsed.data.first_name,
      last_name: parsed.data.last_name,
      gender: parsed.data.gender,
      grade_level: parsed.data.grade_level,
      stream_name: parsed.data.stream_name,
      boarding_status: parsed.data.boarding_status,
      guardian_name: parsed.data.guardian_name,
      guardian_phone: parsed.data.guardian_phone,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Learner details are invalid.' },
      { status: 400 },
    );
  }

  const { data: existingLearner } = await supabase
    .from('learners')
    .select('id')
    .eq('school_id', staff.schoolId)
    .eq('admission_number', learner.admission_number)
    .maybeSingle();

  if (!existingLearner) {
    const seatSummary = await getSchoolSeatSummary(supabase, staff.schoolId);
    if (seatSummary.activeLearnerCount + 1 > seatSummary.maxAllowedLearners) {
      return NextResponse.json(
        { error: formatSeatLimitError(seatSummary, 1) },
        { status: 402 },
      );
    }
  }

  const { data, error } = await supabase.rpc('import_learners_for_school', {
    p_school_id: staff.schoolId,
    p_rows: [learner],
  });

  if (error) {
    console.error('Learner creation failed:', error.message);
    return NextResponse.json(
      { error: 'Could not add learner. Check the admission number and selected stream.' },
      { status: 400 },
    );
  }

  if (parsed.data.student_email || studentPhone) {
    const admissionNumber = parsed.data.admission_number.trim().toUpperCase();
    const { data: createdLearner, error: learnerLookupError } = await supabase
      .from('learners')
      .select('id')
      .eq('school_id', staff.schoolId)
      .eq('admission_number', admissionNumber)
      .single();
    if (learnerLookupError || !createdLearner) {
      console.error('Student portal contact learner lookup failed:', learnerLookupError?.message);
      return NextResponse.json({ error: 'Learner was created but portal contact details could not be saved.' }, { status: 500 });
    }
    const { error: contactError } = await supabase
      .from('learners')
      .update({
        student_email: parsed.data.student_email || null,
        student_phone: studentPhone || null,
      })
      .eq('school_id', staff.schoolId)
      .eq('id', createdLearner.id);
    if (contactError) {
      console.error('Student portal contact save failed:', contactError.message);
      return NextResponse.json({ error: 'Learner was created but portal contact details could not be saved.' }, { status: 500 });
    }
  }

  return NextResponse.json({ created: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const parsed = updateStreamSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Please check the stream details.' },
      { status: 400 },
    );
  }

  const normalizedGrade = normalizeGradeLevel(parsed.data.grade_level);
  const normalizedStream = toTitleCase(parsed.data.stream_name);
  const supabase = createSupabaseAdminClient();

  const { data: existingStreams } = await supabase
    .from('streams')
    .select('id, grade_level, stream_name')
    .eq('school_id', staff.schoolId)
    .neq('id', parsed.data.id);

  const duplicate = (existingStreams ?? []).find(
    (s) =>
      normalizeGradeLevel(s.grade_level).toLowerCase() === normalizedGrade.toLowerCase() &&
      toTitleCase(s.stream_name).toLowerCase() === normalizedStream.toLowerCase(),
  );
  if (duplicate) {
    return NextResponse.json(
      { error: `${duplicate.grade_level} · ${duplicate.stream_name} already exists.` },
      { status: 409 },
    );
  }

  const { data, error } = await supabase
    .from('streams')
    .update({
      grade_level: normalizedGrade,
      stream_name: normalizedStream,
      ...(parsed.data.class_teacher_id !== undefined ? { class_teacher_id: parsed.data.class_teacher_id } : {}),
    })
    .eq('school_id', staff.schoolId)
    .eq('id', parsed.data.id)
    .select('id, school_id, grade_level, stream_name, class_teacher_id')
    .single();

  if (error || !data) {
    console.error('Stream update failed:', error?.message);
    return NextResponse.json({ error: 'Could not update this stream.' }, { status: 400 });
  }

  return NextResponse.json({ stream: data });
}


export async function DELETE(request: Request) {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const url = new URL(request.url);
  const id = url.searchParams.get('id') ?? '';
  const mode = url.searchParams.get('mode') ?? 'withdraw';

  if (!id || !z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Valid learner ID is required.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: learner, error: lookupError } = await supabase
    .from('learners')
    .select('id, first_name, last_name, admission_number')
    .eq('school_id', staff.schoolId)
    .eq('id', id)
    .maybeSingle();

  if (lookupError) {
    return NextResponse.json({ error: 'Could not look up this learner.' }, { status: 500 });
  }
  if (!learner) {
    return NextResponse.json({ error: 'Learner not found.' }, { status: 404 });
  }

  if (mode === 'delete') {
    const { error: deleteError } = await supabase
      .from('learners')
      .delete()
      .eq('school_id', staff.schoolId)
      .eq('id', id);

    if (deleteError) {
      return NextResponse.json(
        { error: 'Cannot permanently delete this learner because they have fee invoices, exam marks, or attendance records. Mark them as Withdrawn/Transferred instead.' },
        { status: 409 },
      );
    }
    return NextResponse.json({ removed: true, mode: 'delete' });
  }

  const { error: updateError } = await supabase
    .from('learners')
    .update({ status: 'withdrawn' })
    .eq('school_id', staff.schoolId)
    .eq('id', id);

  if (updateError) {
    return NextResponse.json({ error: 'Could not mark this learner as withdrawn.' }, { status: 500 });
  }
  return NextResponse.json({ removed: true, mode: 'withdraw' });
}
