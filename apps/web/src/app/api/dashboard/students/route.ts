import { NextResponse } from 'next/server';
import { z } from 'zod';
import { normalizeKenyanPhone } from '@somaa/shared';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';
import { normalizeLearnerRow } from '../../../../lib/learner-import';

const streamSchema = z.object({
  type: z.literal('stream'),
  grade_level: z.string().trim().min(1).max(80),
  stream_name: z.string().trim().min(1).max(80),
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
  const [streamsResult, learnersResult] = await Promise.all([
    supabase
      .from('streams')
      .select('id, school_id, grade_level, stream_name')
      .eq('school_id', staff.schoolId)
      .order('grade_level')
      .order('stream_name'),
    supabase
      .from('learners')
      .select(
        'id, school_id, admission_number, first_name, last_name, gender, stream_id, guardian_id, boarding_status, status, stream:streams(grade_level, stream_name)',
      )
      .eq('school_id', staff.schoolId)
      .order('admission_number')
      .range(0, 4999),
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
    role: staff.role,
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

  const studentPhone = parsed.data.type === 'learner' && parsed.data.student_phone
    ? normalizeKenyanPhone(parsed.data.student_phone)
    : '';
  if (parsed.data.type === 'learner' && parsed.data.student_phone && !studentPhone) {
    return NextResponse.json({ error: 'Enter a valid Kenyan student portal phone number.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  if (parsed.data.type === 'stream') {
    const { data, error } = await supabase
      .from('streams')
      .upsert(
        {
          school_id: staff.schoolId,
          grade_level: parsed.data.grade_level,
          stream_name: parsed.data.stream_name,
        },
        { onConflict: 'school_id,grade_level,stream_name' },
      )
      .select('id, school_id, grade_level, stream_name')
      .single();

    if (error) {
      console.error('Stream creation failed:', error.message);
      return NextResponse.json({ error: 'Could not save this stream.' }, { status: 500 });
    }
    return NextResponse.json({ stream: data }, { status: 201 });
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
