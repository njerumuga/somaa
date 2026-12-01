import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';

const querySchema = z.object({
  termId: z.string().uuid(),
  streamId: z.string().uuid(),
  learnerId: z.string().uuid().optional(),
});

export async function GET(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'teacher']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const parsed = querySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams.entries()),
  );
  if (!parsed.success) {
    return NextResponse.json({ error: 'Choose a term and stream to generate report cards.' }, { status: 400 });
  }

  const { termId, streamId, learnerId } = parsed.data;
  const supabase = createSupabaseAdminClient();
  const [schoolResult, termResult, streamResult] = await Promise.all([
    supabase
      .from('schools')
      .select('name, motto, logo_url, theme_colors, county')
      .eq('id', staff.schoolId)
      .single(),
    supabase
      .from('academic_terms')
      .select('id, academic_year, term_number, start_date, end_date')
      .eq('school_id', staff.schoolId)
      .eq('id', termId)
      .maybeSingle(),
    supabase
      .from('streams')
      .select('id, grade_level, stream_name, class_teacher_id')
      .eq('school_id', staff.schoolId)
      .eq('id', streamId)
      .maybeSingle(),
  ]);

  if (schoolResult.error || termResult.error || streamResult.error) {
    console.error('Report card context load failed:', {
      school: schoolResult.error?.message,
      term: termResult.error?.message,
      stream: streamResult.error?.message,
    });
    return NextResponse.json({ error: 'Could not load report card details.' }, { status: 500 });
  }
  if (!schoolResult.data || !termResult.data || !streamResult.data) {
    return NextResponse.json({ error: 'The selected term or stream is unavailable.' }, { status: 404 });
  }

  const { data: learners, error: learnerError } = await supabase
    .from('learners')
    .select('id, admission_number, first_name, last_name, gender')
    .eq('school_id', staff.schoolId)
    .eq('stream_id', streamId)
    .eq('status', 'active')
    .order('admission_number')
    .range(0, 1999);
  if (learnerError) {
    console.error('Report card learner load failed:', learnerError.message);
    return NextResponse.json({ error: 'Could not load learners for this report.' }, { status: 500 });
  }
  if (learners.length === 0) {
    return NextResponse.json({ error: 'No active learners were found in this stream.' }, { status: 404 });
  }
  if (learnerId && !learners.some((learner) => learner.id === learnerId)) {
    return NextResponse.json({ error: 'The selected learner is not in this stream.' }, { status: 404 });
  }

  const learnerIds = learners.map((learner) => learner.id);
  const { data: assessments, error: assessmentsError } = await supabase
    .from('assessments')
    .select('learner_id, subject_code, subject_name, raw_score, cbc_level, teacher_remarks')
    .eq('school_id', staff.schoolId)
    .eq('term_id', termId)
    .eq('exam_type', 'end_term')
    .in('learner_id', learnerIds);

  if (assessmentsError) {
    console.error('Report card marks load failed:', assessmentsError.message);
    return NextResponse.json({ error: 'Could not load assessment marks.' }, { status: 500 });
  }

  const scoreTotals = new Map<string, { total: number; count: number }>();
  for (const assessment of assessments) {
    if (assessment.raw_score === null) continue;
    const current = scoreTotals.get(assessment.learner_id) ?? { total: 0, count: 0 };
    current.total += Number(assessment.raw_score);
    current.count += 1;
    scoreTotals.set(assessment.learner_id, current);
  }

  const averages = new Map(
    [...scoreTotals.entries()].map(([id, total]) => [
      id,
      Math.round((total.total / total.count) * 100) / 100,
    ]),
  );
  const rankedLearners = learners
    .map((learner) => ({ id: learner.id, average: averages.get(learner.id) ?? null }))
    .filter((learner) => learner.average !== null)
    .sort((left, right) => (right.average ?? 0) - (left.average ?? 0));

  const positions = new Map<string, number>();
  let previousAverage: number | null = null;
  let previousPosition = 0;
  rankedLearners.forEach((learner, index) => {
    if (learner.average !== previousAverage) previousPosition = index + 1;
    positions.set(learner.id, previousPosition);
    previousAverage = learner.average;
  });

  const marksByLearner = new Map<string, typeof assessments>();
  for (const assessment of assessments) {
    const learnerMarks = marksByLearner.get(assessment.learner_id) ?? [];
    learnerMarks.push(assessment);
    marksByLearner.set(assessment.learner_id, learnerMarks);
  }

  const resultLearners = learnerId
    ? learners.filter((learner) => learner.id === learnerId)
    : learners;
  return NextResponse.json({
    school: schoolResult.data,
    term: termResult.data,
    stream: streamResult.data,
    learners: resultLearners.map((learner) => ({
      ...learner,
      position: positions.get(learner.id) ?? null,
      average: averages.get(learner.id) ?? null,
      assessments: marksByLearner.get(learner.id) ?? [],
    })),
    streamSize: learners.length,
  });
}
