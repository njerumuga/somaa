import { NextResponse } from 'next/server';
import { scoreToCBCLevel, subjectCodeFromName } from '@somaa/shared';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';

const marksSchema = z.object({
  termId: z.string().uuid(),
  streamId: z.string().uuid(),
  subjectName: z.string().trim().min(1).max(120),
  marks: z
    .array(
      z.object({
        learnerId: z.string().uuid(),
        score: z.number().min(0).max(100).nullable(),
        teacherRemarks: z.string().trim().max(1000),
      }),
    )
    .min(1)
    .max(1000),
});

export async function GET(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'teacher']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const url = new URL(request.url);
  const termId = url.searchParams.get('termId');
  const streamId = url.searchParams.get('streamId');
  const examType = (url.searchParams.get('examType') ?? 'end_term').trim();
  if (!examType || examType.length > 80) {
    return NextResponse.json({ error: 'Choose a valid exam or assessment.' }, { status: 400 });
  }
  const supabase = createSupabaseAdminClient();
  const [termsResult, streamsResult] = await Promise.all([
    supabase
      .from('academic_terms')
      .select('id, academic_year, term_number, start_date, end_date, is_current')
      .eq('school_id', staff.schoolId)
      .order('academic_year', { ascending: false })
      .order('term_number'),
    supabase
      .from('streams')
      .select('id, grade_level, stream_name')
      .eq('school_id', staff.schoolId)
      .order('grade_level')
      .order('stream_name'),
  ]);

  if (termsResult.error || streamsResult.error) {
    console.error('Assessment workspace filters failed:', {
      terms: termsResult.error?.message,
      streams: streamsResult.error?.message,
    });
    return NextResponse.json({ error: 'Could not load assessment filters.' }, { status: 500 });
  }

  if (!termId || !streamId) {
    return NextResponse.json({
      schoolId: staff.schoolId,
      terms: termsResult.data,
      streams: streamsResult.data,
      learners: [],
      assessments: [],
      examTypes: ['end_term'],
    });
  }

  const selectedTerm = termsResult.data.find((term) => term.id === termId);
  const selectedStream = streamsResult.data.find((stream) => stream.id === streamId);
  if (!selectedTerm || !selectedStream) {
    return NextResponse.json({ error: 'Choose a term and stream from this school.' }, { status: 400 });
  }

  const { data: learners, error: learnerError } = await supabase
    .from('learners')
    .select('id, admission_number, first_name, last_name, nemis_upi')
    .eq('school_id', staff.schoolId)
    .eq('stream_id', streamId)
    .eq('status', 'active')
    .order('admission_number')
    .range(0, 4999);

  if (learnerError) {
    console.error('Assessment learner roster load failed:', learnerError.message);
    return NextResponse.json({ error: 'Could not load this stream roster.' }, { status: 500 });
  }

  const learnerIds = learners.map((learner) => learner.id);
  const allAssessments: Array<{
    learner_id: string;
    subject_code: string;
    subject_name: string;
    exam_type: string;
    raw_score: number | null;
    cbc_level: string | null;
    teacher_remarks: string | null;
    client_updated_at: string;
  }> = [];

  if (learnerIds.length > 0) {
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase
        .from('assessments')
        .select('learner_id, subject_code, subject_name, exam_type, raw_score, cbc_level, teacher_remarks, client_updated_at')
        .eq('school_id', staff.schoolId)
        .eq('term_id', termId)
        .in('learner_id', learnerIds)
        .range(offset, offset + 999);

      if (error) {
        console.error('Assessment marks load failed:', error.message);
        return NextResponse.json({ error: 'Could not load assessment marks.' }, { status: 500 });
      }
      if (allAssessments.length + data.length > 50000) {
        return NextResponse.json({ error: 'This class has too many marks to load at once.' }, { status: 413 });
      }
      allAssessments.push(...data);
      if (data.length < 1000) break;
    }
  }

  const examTypes = [...new Set(['end_term', ...allAssessments.map((assessment) => assessment.exam_type)])];
  return NextResponse.json({
    schoolId: staff.schoolId,
    terms: termsResult.data,
    streams: streamsResult.data,
    learners,
    assessments: allAssessments.filter((assessment) => assessment.exam_type === examType),
    examTypes,
  });
}

export async function PUT(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'teacher']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const parsed = marksSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Assessment data is invalid.' },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const subjectCode = subjectCodeFromName(input.subjectName);
  if (!subjectCode) {
    return NextResponse.json({ error: 'Enter a subject name containing letters or numbers.' }, { status: 400 });
  }
  const learnerIds = [...new Set(input.marks.map((mark) => mark.learnerId))];
  if (learnerIds.length !== input.marks.length) {
    return NextResponse.json({ error: 'A learner can only appear once per subject grid.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const [termResult, streamResult, learnersResult] = await Promise.all([
    supabase
      .from('academic_terms')
      .select('id')
      .eq('school_id', staff.schoolId)
      .eq('id', input.termId)
      .maybeSingle(),
    supabase
      .from('streams')
      .select('id')
      .eq('school_id', staff.schoolId)
      .eq('id', input.streamId)
      .maybeSingle(),
    supabase
      .from('learners')
      .select('id')
      .eq('school_id', staff.schoolId)
      .eq('stream_id', input.streamId)
      .eq('status', 'active')
      .in('id', learnerIds),
  ]);

  if (termResult.error || streamResult.error || learnersResult.error) {
    console.error('Assessment save authorization failed:', {
      term: termResult.error?.message,
      stream: streamResult.error?.message,
      learners: learnersResult.error?.message,
    });
    return NextResponse.json({ error: 'Could not validate this assessment grid.' }, { status: 500 });
  }

  if (!termResult.data || !streamResult.data || learnersResult.data.length !== learnerIds.length) {
    return NextResponse.json({ error: 'The selected term, stream, or learner does not belong to this school.' }, { status: 400 });
  }

  const updatedAt = new Date().toISOString();
  const assessmentRows = input.marks.map((mark) => ({
    school_id: staff.schoolId,
    term_id: input.termId,
    learner_id: mark.learnerId,
    subject_code: subjectCode,
    subject_name: input.subjectName,
    exam_type: 'end_term',
    raw_score: mark.score,
    cbc_level: mark.score === null ? null : scoreToCBCLevel(mark.score),
    teacher_remarks: mark.teacherRemarks || null,
    recorded_by: staff.userId,
    updated_at: updatedAt,
    client_updated_at: updatedAt,
  }));

  const { error } = await supabase.from('assessments').upsert(assessmentRows, {
    onConflict: 'school_id,term_id,learner_id,subject_code,exam_type',
  });

  if (error) {
    console.error('Assessment marks save failed:', error.message);
    return NextResponse.json({ error: 'Could not save assessment marks.' }, { status: 500 });
  }

  return NextResponse.json({ saved: assessmentRows.length });
}
