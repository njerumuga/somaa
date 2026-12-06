import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';

const questionSchema = z.object({
  number: z.number().int().min(1).max(100),
  prompt: z.string().trim().min(1).max(5000),
  marks: z.number().int().min(1).max(1000),
  cognitive_level: z.enum(['recall', 'application', 'critical_thinking']),
});
const rubricSchema = z.object({
  EE: z.string().max(1500),
  ME: z.string().max(1500),
  AE: z.string().max(1500),
  BE: z.string().max(1500),
});
const markingItemSchema = z.object({
  question_number: z.number().int().min(1).max(100),
  expected_answer: z.string().max(5000),
  rubric: rubricSchema,
});
const fields = {
  grade_level: z.string().trim().min(1).max(80),
  stream_id: z.string().uuid().nullable(),
  subject: z.string().trim().min(1).max(120),
  term: z.enum(['Term 1', 'Term 2', 'Term 3']),
  assessment_type: z.enum(['exam', 'quiz', 'homework', 'project']),
  title: z.string().trim().min(1).max(200),
  duration_minutes: z.number().int().min(1).max(600),
  total_marks: z.number().int().min(1).max(1000),
  instructions: z.string().max(5000),
  questions: z.array(questionSchema).min(1).max(100),
  marking_scheme: z.array(markingItemSchema).min(1).max(100),
  status: z.enum(['draft', 'published']),
  release_marking_scheme: z.boolean(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
};

const assessmentValuesSchema = z.object(fields);
type AssessmentValues = z.infer<typeof assessmentValuesSchema>;

function validateAssessment(assessment: AssessmentValues, context: z.RefinementCtx) {
  const questionMarks = assessment.questions.reduce((total, question) => total + question.marks, 0);
  if (questionMarks !== assessment.total_marks) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['total_marks'],
      message: 'Question marks must add up to the assessment total.',
    });
  }
  const questionNumbers = new Set(assessment.questions.map((question) => question.number));
  if (questionNumbers.size !== assessment.questions.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['questions'],
      message: 'Question numbers must be unique.',
    });
  }
  const markingNumbers = new Set(assessment.marking_scheme.map((item) => item.question_number));
  if (
    assessment.marking_scheme.length !== assessment.questions.length
    || markingNumbers.size !== assessment.marking_scheme.length
    || [...questionNumbers].some((number) => !markingNumbers.has(number))
  ) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['marking_scheme'],
      message: 'Provide one marking-scheme item for every question.',
    });
  }
  if (assessment.release_marking_scheme && assessment.status !== 'published') {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['release_marking_scheme'],
      message: 'Publish the assessment before releasing its marking scheme.',
    });
  }
}

const createSchema = assessmentValuesSchema.superRefine(validateAssessment);
const updateSchema = z.object({ id: z.string().uuid(), ...fields }).superRefine(validateAssessment);
const quickStatusSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['draft', 'published']),
  release_marking_scheme: z.boolean().optional(),
}).strict();
const deleteSchema = z.object({ id: z.string().uuid() });

async function validateStream(schoolId: string, gradeLevel: string, streamId: string | null) {
  if (!streamId) return true;
  const { data, error } = await createSupabaseAdminClient()
    .from('streams')
    .select('id, grade_level')
    .eq('school_id', schoolId)
    .eq('id', streamId)
    .maybeSingle();
  if (error) {
    console.error('Assessment stream validation failed:', error.message);
    throw new Error('Could not validate the selected stream.');
  }
  return Boolean(data && data.grade_level === gradeLevel);
}

export async function GET() {
  const staff = await getStaffContext(['teacher', 'admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
  const baseQuery = supabase
    .from('teacher_assessments')
    .select('id, school_id, teacher_user_id, grade_level, stream_id, subject, term, assessment_type, title, duration_minutes, total_marks, instructions, questions_json, status, release_marking_scheme, due_date, created_at, updated_at')
    .eq('school_id', staff.schoolId)
    .order('created_at', { ascending: false })
    .limit(500);
  const [assessmentsResult, schoolResult, usageResult] = await Promise.all([
    staff.role === 'teacher' ? baseQuery.eq('teacher_user_id', staff.userId) : baseQuery,
    supabase.from('schools').select('name, logo_url').eq('id', staff.schoolId).single(),
    supabase
      .from('ai_generation_logs')
      .select('id', { count: 'exact', head: true })
      .eq('school_id', staff.schoolId)
      .gte('created_at', monthStart)
      .lt('created_at', monthEnd),
  ]);
  if (assessmentsResult.error || schoolResult.error || usageResult.error) {
    console.error('Teacher assessments or school details load failed:', {
      assessments: assessmentsResult.error?.message,
      school: schoolResult.error?.message,
      usage: usageResult.error?.message,
    });
    return NextResponse.json({ error: 'Could not load assessments.' }, { status: 500 });
  }

  const assessmentIds = assessmentsResult.data.map((assessment) => assessment.id);
  const schemesResult = assessmentIds.length
    ? await supabase
        .from('teacher_assessment_marking_schemes')
        .select('assessment_id, marking_scheme_json')
        .eq('school_id', staff.schoolId)
        .in('assessment_id', assessmentIds)
    : { data: [], error: null };
  if (schemesResult.error) {
    console.error('Assessment marking schemes load failed:', schemesResult.error.message);
    return NextResponse.json({ error: 'Could not load marking schemes.' }, { status: 500 });
  }
  const schemes = new Map<string, unknown>(
    schemesResult.data.map((scheme) => [scheme.assessment_id, scheme.marking_scheme_json] as const),
  );
  return NextResponse.json({
    role: staff.role,
    school: schoolResult.data,
    monthlyUsage: usageResult.count ?? 0,
    assessments: assessmentsResult.data.map((assessment) => ({
      ...assessment,
      marking_scheme_json: schemes.get(assessment.id) ?? { items: [] },
    })),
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
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Assessment details are invalid.' }, { status: 400 });
  }
  const input = parsed.data;
  try {
    if (!await validateStream(staff.schoolId, input.grade_level, input.stream_id)) {
      return NextResponse.json({ error: 'The selected stream does not match this grade in your school.' }, { status: 400 });
    }
  } catch (validationError: unknown) {
    return NextResponse.json({ error: validationError instanceof Error ? validationError.message : 'Could not validate the stream.' }, { status: 503 });
  }

  const supabase = createSupabaseAdminClient();
  const { questions, marking_scheme, ...assessmentFields } = input;
  const { data: created, error: createError } = await supabase
    .from('teacher_assessments')
    .insert({
      ...assessmentFields,
      school_id: staff.schoolId,
      teacher_user_id: staff.userId,
      questions_json: { questions },
    })
    .select('id')
    .single();
  if (createError) {
    console.error('Teacher assessment create failed:', createError.message);
    return NextResponse.json({ error: 'Could not save this assessment.' }, { status: 500 });
  }
  const { error: schemeError } = await supabase
    .from('teacher_assessment_marking_schemes')
    .insert({
      assessment_id: created.id,
      school_id: staff.schoolId,
      marking_scheme_json: { items: marking_scheme },
    });
  if (schemeError) {
    console.error('Assessment marking scheme create failed:', schemeError.message);
    const { error: cleanupError } = await supabase
      .from('teacher_assessments')
      .delete()
      .eq('school_id', staff.schoolId)
      .eq('id', created.id);
    if (cleanupError) console.error('Incomplete assessment cleanup failed:', cleanupError.message);
    return NextResponse.json({ error: 'Could not save the assessment marking scheme.' }, { status: 500 });
  }
  return NextResponse.json({ id: created.id, saved: true }, { status: 201 });
}

export async function PATCH(request: Request) {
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

  const supabase = createSupabaseAdminClient();
  const quickParsed = quickStatusSchema.safeParse(payload);
  if (quickParsed.success) {
    const quick = quickParsed.data;
    const releaseMarkingScheme = quick.status === 'published'
      ? (quick.release_marking_scheme ?? false)
      : false;
    let query = supabase
      .from('teacher_assessments')
      .update({
        status: quick.status,
        release_marking_scheme: releaseMarkingScheme,
      })
      .eq('id', quick.id)
      .eq('school_id', staff.schoolId);
    if (staff.role === 'teacher') query = query.eq('teacher_user_id', staff.userId);
    const { data: updated, error: updateError } = await query.select('id, status, release_marking_scheme').maybeSingle();
    if (updateError) {
      console.error('Teacher assessment status update failed:', updateError.message);
      return NextResponse.json({ error: 'Could not update publication status.' }, { status: 500 });
    }
    if (!updated) return NextResponse.json({ error: 'Assessment not found or not editable.' }, { status: 404 });
    return NextResponse.json({
      id: updated.id,
      status: updated.status,
      release_marking_scheme: updated.release_marking_scheme,
      saved: true,
    });
  }

  const parsed = updateSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Assessment details are invalid.' }, { status: 400 });
  }
  const input = parsed.data;
  try {
    if (!await validateStream(staff.schoolId, input.grade_level, input.stream_id)) {
      return NextResponse.json({ error: 'The selected stream does not match this grade in your school.' }, { status: 400 });
    }
  } catch (validationError: unknown) {
    return NextResponse.json({ error: validationError instanceof Error ? validationError.message : 'Could not validate the stream.' }, { status: 503 });
  }

  let query = supabase
    .from('teacher_assessments')
    .update({
      grade_level: input.grade_level,
      stream_id: input.stream_id,
      subject: input.subject,
      term: input.term,
      assessment_type: input.assessment_type,
      title: input.title,
      duration_minutes: input.duration_minutes,
      total_marks: input.total_marks,
      instructions: input.instructions,
      questions_json: { questions: input.questions },
      status: input.status,
      release_marking_scheme: input.release_marking_scheme,
      due_date: input.due_date,
    })
    .eq('id', input.id)
    .eq('school_id', staff.schoolId);
  if (staff.role === 'teacher') query = query.eq('teacher_user_id', staff.userId);
  const { data: updated, error: updateError } = await query.select('id').maybeSingle();
  if (updateError) {
    console.error('Teacher assessment update failed:', updateError.message);
    return NextResponse.json({ error: 'Could not update this assessment.' }, { status: 500 });
  }
  if (!updated) return NextResponse.json({ error: 'Assessment not found or not editable.' }, { status: 404 });

  const { error: schemeError } = await supabase
    .from('teacher_assessment_marking_schemes')
    .upsert({
      assessment_id: input.id,
      school_id: staff.schoolId,
      marking_scheme_json: { items: input.marking_scheme },
      updated_at: new Date().toISOString(),
    }, { onConflict: 'assessment_id' });
  if (schemeError) {
    console.error('Assessment marking scheme update failed:', schemeError.message);
    return NextResponse.json({ error: 'Assessment saved, but its marking scheme could not be updated.' }, { status: 500 });
  }
  return NextResponse.json({ id: input.id, saved: true });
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
  if (!parsed.success) return NextResponse.json({ error: 'Choose a valid assessment.' }, { status: 400 });
  let query = createSupabaseAdminClient()
    .from('teacher_assessments')
    .delete()
    .eq('id', parsed.data.id)
    .eq('school_id', staff.schoolId);
  if (staff.role === 'teacher') query = query.eq('teacher_user_id', staff.userId);
  const { data, error } = await query.select('id').maybeSingle();
  if (error) {
    console.error('Teacher assessment delete failed:', error.message);
    return NextResponse.json({ error: 'Could not delete this assessment.' }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: 'Assessment not found or not editable.' }, { status: 404 });
  return NextResponse.json({ deleted: true });
}