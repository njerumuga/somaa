import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getPortalUser } from '../../../../lib/portal-auth';

const querySchema = z.object({
  role: z.enum(['parent', 'student']),
  learnerId: z.string().uuid().optional(),
});

export async function GET(request: Request) {
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams.entries()));
  if (!parsed.success) return NextResponse.json({ error: 'Choose a valid portal account.' }, { status: 400 });
  const { role, learnerId } = parsed.data;
  const portal = await getPortalUser(role);
  if (!portal.authorized) {
    return NextResponse.json({ error: portal.message }, { status: portal.status });
  }

  const supabase = createSupabaseAdminClient();
  const learnerQuery = supabase
    .from('learners')
    .select('id, school_id, admission_number, first_name, last_name, stream_id')
    .eq('status', 'active')
    .order('first_name')
    .limit(100);
  const learnersResult = role === 'parent'
    ? await learnerQuery.eq('guardian_user_id', portal.userId)
    : await learnerQuery.eq('student_user_id', portal.userId);
  if (learnersResult.error) {
    console.error('Portal assessment learner lookup failed:', learnersResult.error.message);
    return NextResponse.json({ error: 'Could not load linked learners.' }, { status: 500 });
  }
  const learners = learnersResult.data;
  if (learnerId && !learners.some((learner) => learner.id === learnerId)) {
    return NextResponse.json({ error: 'This learner is not linked to your account.' }, { status: 404 });
  }
  const selectedLearners = learnerId ? learners.filter((learner) => learner.id === learnerId) : learners;
  const schoolIds = [...new Set(selectedLearners.map((learner) => learner.school_id))];
  const schoolResult = schoolIds.length
    ? await supabase.from('schools').select('id, name').in('id', schoolIds)
    : { data: [], error: null };
  if (schoolResult.error) {
    console.error('Portal assessment school lookup failed:', schoolResult.error.message);
    return NextResponse.json({ error: 'Could not load school details.' }, { status: 500 });
  }
  const schoolNames = new Map((schoolResult.data ?? []).map((school) => [school.id, school.name]));

  const groups = [];
  for (const learner of selectedLearners) {
    if (!learner.stream_id) {
      groups.push({
        learnerId: learner.id,
        learnerName: `${learner.first_name} ${learner.last_name}`,
        admissionNumber: learner.admission_number,
        grade: '—',
        schoolName: schoolNames.get(learner.school_id) ?? 'School',
        assessments: [],
      });
      continue;
    }

    const { data: stream, error: streamError } = await supabase
      .from('streams')
      .select('grade_level, stream_name')
      .eq('school_id', learner.school_id)
      .eq('id', learner.stream_id)
      .maybeSingle();
    if (streamError) {
      console.error('Portal assessment stream lookup failed:', streamError.message);
      return NextResponse.json({ error: 'Could not load learner class details.' }, { status: 500 });
    }
    if (!stream) continue;

    const { data: assessmentRows, error: assessmentError } = await supabase
      .from('teacher_assessments')
      .select('id, assessment_type, title, term, grade_level, stream_id, subject, duration_minutes, total_marks, instructions, questions_json, release_marking_scheme, due_date, created_at')
      .eq('school_id', learner.school_id)
      .eq('grade_level', stream.grade_level)
      .eq('status', 'published')
      .order('due_date', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(100);
    if (assessmentError) {
      console.error('Published portal assessments load failed:', assessmentError.message);
      return NextResponse.json({ error: 'Could not load homework and revision papers.' }, { status: 500 });
    }
    const matchingAssessments = assessmentRows.filter((assessment) =>
      assessment.stream_id === null || assessment.stream_id === learner.stream_id,
    );
    const releasedIds = matchingAssessments
      .filter((assessment) => assessment.release_marking_scheme)
      .map((assessment) => assessment.id);
    const schemeResult = releasedIds.length
      ? await supabase
          .from('teacher_assessment_marking_schemes')
          .select('assessment_id, marking_scheme_json')
          .eq('school_id', learner.school_id)
          .in('assessment_id', releasedIds)
      : { data: [], error: null };
    if (schemeResult.error) {
      console.error('Released marking schemes load failed:', schemeResult.error.message);
      return NextResponse.json({ error: 'Could not load released marking schemes.' }, { status: 500 });
    }
    const schemes = new Map((schemeResult.data ?? []).map((scheme) => [scheme.assessment_id, scheme.marking_scheme_json]));

    groups.push({
      learnerId: learner.id,
      learnerName: `${learner.first_name} ${learner.last_name}`,
      admissionNumber: learner.admission_number,
      grade: `${stream.grade_level} · ${stream.stream_name}`,
      schoolName: schoolNames.get(learner.school_id) ?? 'School',
      assessments: matchingAssessments.map((assessment) => ({
        ...assessment,
        marking_scheme_json: assessment.release_marking_scheme
          ? schemes.get(assessment.id) ?? null
          : null,
      })),
    });
  }

  return NextResponse.json({ groups }, { headers: { 'Cache-Control': 'private, no-store' } });
}
