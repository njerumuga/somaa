import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getPortalUser } from '../../../../lib/portal-auth';

const uuidSchema = z.string().uuid();

export async function GET(request: Request) {
  const portal = await getPortalUser('student');
  if (!portal.authorized) {
    return NextResponse.json({ error: portal.message }, { status: portal.status });
  }
  const requestedStudent = new URL(request.url).searchParams.get('studentId');
  if (requestedStudent && !uuidSchema.safeParse(requestedStudent).success) {
    return NextResponse.json({ error: 'Choose a valid student account.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: learners, error: learnersError } = await supabase
    .from('learners')
    .select('id, school_id, admission_number, first_name, last_name, stream_id')
    .eq('student_user_id', portal.userId)
    .eq('status', 'active')
    .order('first_name')
    .range(0, 99);
  if (learnersError) {
    console.error('Student portal learner load failed:', learnersError.message);
    return NextResponse.json({ error: 'Could not load your learner profile.' }, { status: 500 });
  }
  if (!learners.length) return NextResponse.json({ students: [], selectedStudent: null });

  const selected = learners.find((learner) => learner.id === requestedStudent) ?? (
    requestedStudent ? null : learners[0]
  );
  if (!selected) return NextResponse.json({ error: 'This learner is not linked to your account.' }, { status: 404 });

  const [schoolResult, streamResult, assessmentsResult, attendanceResult, noticesResult, bellResult, timetableResult, teachersResult] = await Promise.all([
    supabase.from('schools').select('name').eq('id', selected.school_id).single(),
    selected.stream_id
      ? supabase.from('streams').select('grade_level, stream_name').eq('school_id', selected.school_id).eq('id', selected.stream_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from('assessments')
      .select('subject_name, raw_score, cbc_level, teacher_remarks, updated_at')
      .eq('school_id', selected.school_id)
      .eq('learner_id', selected.id)
      .order('updated_at', { ascending: false })
      .limit(50),
    supabase
      .from('attendance_logs')
      .select('date, status')
      .eq('school_id', selected.school_id)
      .eq('learner_id', selected.id)
      .order('date', { ascending: false })
      .limit(30),
    supabase
      .from('school_notices')
      .select('id, title, body, published_at')
      .eq('school_id', selected.school_id)
      .eq('is_published', true)
      .order('published_at', { ascending: false })
      .limit(20),
    supabase
      .from('timetable_bell_schedules')
      .select('day_of_week, period_index, start_time, end_time, label, slot_type, teacher_id')
      .eq('school_id', selected.school_id)
      .order('day_of_week')
      .order('period_index'),
    selected.stream_id
      ? supabase
          .from('timetable_entries')
          .select('day_of_week, period_index, subject_name, teacher_id, room_name')
          .eq('school_id', selected.school_id)
          .eq('stream_id', selected.stream_id)
          .order('day_of_week')
          .order('period_index')
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from('staff_profiles')
      .select('id, full_name')
      .eq('school_id', selected.school_id),
  ]);
  const failed = schoolResult.error ?? streamResult.error ?? assessmentsResult.error ?? attendanceResult.error ?? noticesResult.error;
  if (failed) {
    console.error('Student portal records load failed:', failed.message);
    return NextResponse.json({ error: 'Could not load your school records.' }, { status: 500 });
  }

  return NextResponse.json({
    students: learners.map((learner) => ({
      id: learner.id,
      name: `${learner.first_name} ${learner.last_name}`,
      admissionNumber: learner.admission_number,
    })),
    selectedStudent: {
      id: selected.id,
      name: `${selected.first_name} ${selected.last_name}`,
      schoolName: schoolResult.data.name,
      grade: streamResult.data ? `${streamResult.data.grade_level} · ${streamResult.data.stream_name}` : '—',
      assessments: assessmentsResult.data,
      attendance: attendanceResult.data,
      notices: noticesResult.data,
      timetable: {
        bellSlots: bellResult.data ?? [],
        entries: (timetableResult.data ?? []).map((entry) => ({
          ...entry,
          teacher_name: (teachersResult.data ?? []).find((t) => t.id === entry.teacher_id)?.full_name ?? 'Teacher',
        })),
      },
    },
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}
