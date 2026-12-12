import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';

const termSchema = z.enum(['Term 1', 'Term 2', 'Term 3']);
const lessonFields = {
  grade_level: z.string().trim().min(1).max(80),
  subject: z.string().trim().min(1).max(120),
  term: termSchema,
  week_number: z.number().int().min(1).max(13),
  lesson_number: z.number().int().min(1).max(50),
  strand: z.string().trim().min(1).max(240),
  sub_strand: z.string().trim().min(1).max(240),
  specific_learning_outcomes: z.string().trim().min(1).max(5000),
  key_inquiry_questions: z.string().max(3000),
  core_competencies: z.string().max(3000),
  values: z.string().max(3000),
  learning_resources: z.string().max(3000),
  introduction_activities: z.string().max(5000),
  lesson_development: z.string().max(10000),
  conclusion_activities: z.string().max(5000),
  reflection: z.string().max(5000),
};
const schemeEntrySchema = z.object({
  week: z.number().int().min(1).max(13),
  lesson: z.number().int().min(1).max(50),
  strand: z.string().max(240),
  sub_strand: z.string().max(240),
  outcomes: z.string().max(3000),
  learning_experiences: z.string().max(5000),
  resources: z.string().max(3000),
  assessment_methods: z.string().max(3000),
  reflection: z.string().max(3000),
});
const schemeFields = {
  grade_level: z.string().trim().min(1).max(80),
  subject: z.string().trim().min(1).max(120),
  term: termSchema,
  year: z.number().int().min(2000).max(2200),
  entries: z.array(schemeEntrySchema).min(1).max(130),
};
const recordFields = {
  grade_level: z.string().trim().min(1).max(80),
  subject: z.string().trim().min(1).max(120),
  term: termSchema,
  week_number: z.number().int().min(1).max(13),
  work_covered: z.string().trim().min(1).max(5000),
  remarks: z.string().max(3000),
};

const createSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('lesson_plan'), ...lessonFields }),
  z.object({ type: z.literal('scheme'), ...schemeFields }),
  z.object({ type: z.literal('record'), ...recordFields }),
]);
const updateSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('lesson_plan'), id: z.string().uuid(), ...lessonFields }),
  z.object({ type: z.literal('scheme'), id: z.string().uuid(), ...schemeFields }),
  z.object({ type: z.literal('record'), id: z.string().uuid(), ...recordFields }),
]);
const signOffSchema = z.object({
  action: z.literal('sign_off'),
  id: z.string().uuid(),
});
const deleteSchema = z.object({
  type: z.enum(['lesson_plan', 'scheme', 'record']),
  id: z.string().uuid(),
});

export async function GET() {
  const staff = await getStaffContext(['teacher', 'admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const queryForStaff = <T,>(query: T) => query;
  const lessonQuery = supabase
    .from('lesson_plans')
    .select('*')
    .eq('school_id', staff.schoolId)
    .order('updated_at', { ascending: false })
    .limit(1000);
  const schemeQuery = supabase
    .from('schemes_of_work')
    .select('*')
    .eq('school_id', staff.schoolId)
    .order('updated_at', { ascending: false })
    .limit(500);
  const recordQuery = supabase
    .from('records_of_work')
    .select('*')
    .eq('school_id', staff.schoolId)
    .order('created_at', { ascending: false })
    .limit(1000);

  const [lessonsResult, schemesResult, recordsResult] = await Promise.all([
    staff.role === 'teacher' ? queryForStaff(lessonQuery.eq('teacher_user_id', staff.userId)) : lessonQuery,
    staff.role === 'teacher' ? queryForStaff(schemeQuery.eq('teacher_user_id', staff.userId)) : schemeQuery,
    staff.role === 'teacher' ? queryForStaff(recordQuery.eq('teacher_user_id', staff.userId)) : recordQuery,
  ]);
  if (lessonsResult.error || schemesResult.error || recordsResult.error) {
    console.error('Teaching records load failed:', {
      lessonPlans: lessonsResult.error?.message,
      schemes: schemesResult.error?.message,
      records: recordsResult.error?.message,
    });
    return NextResponse.json({ error: 'Could not load teaching records.' }, { status: 500 });
  }

  return NextResponse.json({
    role: staff.role,
    lessonPlans: lessonsResult.data,
    schemes: schemesResult.data,
    records: recordsResult.data,
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(request: Request) {
  const staff = await getStaffContext(['teacher', 'admin', 'principal']);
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
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Teaching record is invalid.' }, { status: 400 });
  }

  const { type, ...fields } = parsed.data;
  const supabase = createSupabaseAdminClient();
  const values = { ...fields, school_id: staff.schoolId, teacher_user_id: staff.userId };
  const result = type === 'lesson_plan'
    ? await supabase.from('lesson_plans').insert(values).select('id').single()
    : type === 'scheme'
      ? await supabase.from('schemes_of_work').insert(values).select('id').single()
      : await supabase.from('records_of_work').insert(values).select('id').single();

  if (result.error) {
    console.error('Teaching record create failed:', result.error.message);
    return NextResponse.json({ error: 'Could not save this teaching record.' }, { status: 500 });
  }
  return NextResponse.json({ id: result.data.id, saved: true }, { status: 201 });
}

export async function PATCH(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const signOff = signOffSchema.safeParse(payload);
  if (signOff.success) {
    const staff = await getStaffContext(['admin', 'principal']);
    if (staff.authorized === false) {
      return NextResponse.json({ error: staff.message }, { status: staff.status });
    }
    const { data, error } = await createSupabaseAdminClient()
      .rpc('sign_off_record_of_work', { p_record_id: signOff.data.id });
    if (error) {
      console.error('Record of work sign-off failed:', error.message);
      return NextResponse.json({ error: 'Could not sign off this record.' }, { status: 409 });
    }
    return NextResponse.json({ id: data, signed: true });
  }

  const parsed = updateSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Teaching record is invalid.' }, { status: 400 });
  }
  const staff = await getStaffContext(['teacher', 'admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const { type, id, ...fields } = parsed.data;
  const supabase = createSupabaseAdminClient();
  const isAdminOrPrincipal = staff.role === 'admin' || staff.role === 'principal';
  const result = type === 'lesson_plan'
    ? await (isAdminOrPrincipal
        ? supabase.from('lesson_plans').update(fields).eq('id', id).eq('school_id', staff.schoolId).select('id').maybeSingle()
        : supabase.from('lesson_plans').update(fields).eq('id', id).eq('school_id', staff.schoolId).eq('teacher_user_id', staff.userId).select('id').maybeSingle())
    : type === 'scheme'
      ? await (isAdminOrPrincipal
          ? supabase.from('schemes_of_work').update(fields).eq('id', id).eq('school_id', staff.schoolId).select('id').maybeSingle()
          : supabase.from('schemes_of_work').update(fields).eq('id', id).eq('school_id', staff.schoolId).eq('teacher_user_id', staff.userId).select('id').maybeSingle())
      : await (isAdminOrPrincipal
          ? supabase.from('records_of_work').update(fields).eq('id', id).eq('school_id', staff.schoolId).select('id').maybeSingle()
          : supabase.from('records_of_work').update(fields).eq('id', id).eq('school_id', staff.schoolId).eq('teacher_user_id', staff.userId).is('signed_at', null).select('id').maybeSingle());

  if (result.error) {
    console.error('Teaching record update failed:', result.error.message);
    return NextResponse.json({ error: 'Could not update this teaching record.' }, { status: 500 });
  }
  if (!result.data) {
    return NextResponse.json({ error: 'Teaching record not found or no longer editable.' }, { status: 404 });
  }
  return NextResponse.json({ id: result.data.id, saved: true });
}

export async function DELETE(request: Request) {
  const staff = await getStaffContext(['teacher', 'admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = deleteSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Choose a valid teaching record.' }, { status: 400 });
  }

  const { type, id } = parsed.data;
  const supabase = createSupabaseAdminClient();
  const isAdminOrPrincipal = staff.role === 'admin' || staff.role === 'principal';
  const result = type === 'lesson_plan'
    ? await (isAdminOrPrincipal
        ? supabase.from('lesson_plans').delete().eq('id', id).eq('school_id', staff.schoolId).select('id').maybeSingle()
        : supabase.from('lesson_plans').delete().eq('id', id).eq('school_id', staff.schoolId).eq('teacher_user_id', staff.userId).select('id').maybeSingle())
    : type === 'scheme'
      ? await (isAdminOrPrincipal
          ? supabase.from('schemes_of_work').delete().eq('id', id).eq('school_id', staff.schoolId).select('id').maybeSingle()
          : supabase.from('schemes_of_work').delete().eq('id', id).eq('school_id', staff.schoolId).eq('teacher_user_id', staff.userId).select('id').maybeSingle())
      : await (isAdminOrPrincipal
          ? supabase.from('records_of_work').delete().eq('id', id).eq('school_id', staff.schoolId).select('id').maybeSingle()
          : supabase.from('records_of_work').delete().eq('id', id).eq('school_id', staff.schoolId).eq('teacher_user_id', staff.userId).is('signed_at', null).select('id').maybeSingle());

  if (result.error) {
    console.error('Teaching record delete failed:', result.error.message);
    return NextResponse.json({ error: 'Could not delete this teaching record.' }, { status: 500 });
  }
  if (!result.data) {
    return NextResponse.json({ error: 'Teaching record not found or no longer deletable.' }, { status: 404 });
  }
  return NextResponse.json({ deleted: true });
}
