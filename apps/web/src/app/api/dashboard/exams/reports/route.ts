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

  const learners: Array<{
    id: string;
    admission_number: string;
    first_name: string;
    last_name: string;
    gender: string | null;
    nemis_upi: string | null;
  }> = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from('learners')
      .select('id, admission_number, first_name, last_name, gender, nemis_upi')
      .eq('school_id', staff.schoolId)
      .eq('stream_id', streamId)
      .eq('status', 'active')
      .order('admission_number')
      .range(offset, offset + 999);
    if (error) {
      console.error('Report card learner load failed:', error.message);
      return NextResponse.json({ error: 'Could not load learners for this report.' }, { status: 500 });
    }
    if (learners.length + data.length > 5000) {
      return NextResponse.json({ error: 'This stream has too many learners to print at once.' }, { status: 413 });
    }
    learners.push(...data);
    if (data.length < 1000) break;
  }
  if (learners.length === 0) {
    return NextResponse.json({ error: 'No active learners were found in this stream.' }, { status: 404 });
  }
  if (learnerId && !learners.some((learner) => learner.id === learnerId)) {
    return NextResponse.json({ error: 'The selected learner is not in this stream.' }, { status: 404 });
  }

  const learnerIds = learners.map((learner) => learner.id);
  const assessments: Array<{
    learner_id: string;
    subject_code: string;
    subject_name: string;
    raw_score: number | null;
    cbc_level: string | null;
    teacher_remarks: string | null;
  }> = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from('assessments')
      .select('learner_id, subject_code, subject_name, raw_score, cbc_level, teacher_remarks')
      .eq('school_id', staff.schoolId)
      .eq('term_id', termId)
      .eq('exam_type', 'end_term')
      .in('learner_id', learnerIds)
      .range(offset, offset + 999);
    if (error) {
      console.error('Report card marks load failed:', error.message);
      return NextResponse.json({ error: 'Could not load assessment marks.' }, { status: 500 });
    }
    if (assessments.length + data.length > 50000) {
      return NextResponse.json({ error: 'This stream has too many marks to print at once.' }, { status: 413 });
    }
    assessments.push(...data);
    if (data.length < 1000) break;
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
  const learnerAverages = [...averages.values()];
  const classAverage = learnerAverages.length > 0
    ? Math.round((learnerAverages.reduce((sum, average) => sum + average, 0) / learnerAverages.length) * 100) / 100
    : null;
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
    classAverage,
  });
}
