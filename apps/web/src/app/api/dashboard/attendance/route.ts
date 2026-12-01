import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
});

function kenyaToday(): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const value = new Map(parts.map((part) => [part.type, part.value]));
  return `${value.get('year')}-${value.get('month')}-${value.get('day')}`;
}

export async function GET(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'teacher']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const search = new URL(request.url).searchParams;
  const date = dateSchema.safeParse(search.get('date'));
  const streamId = search.get('streamId');
  if (!date.success || date.data > kenyaToday()) {
    return NextResponse.json({ error: 'Choose a valid attendance date that is not in the future.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: streams, error: streamsError } = await supabase
    .from('streams')
    .select('id, grade_level, stream_name')
    .eq('school_id', staff.schoolId)
    .order('grade_level')
    .order('stream_name');
  if (streamsError) {
    console.error('Attendance stream list failed:', streamsError.message);
    return NextResponse.json({ error: 'Could not load school streams.' }, { status: 500 });
  }

  if (!streamId) {
    return NextResponse.json({ schoolId: staff.schoolId, streams, learners: [], attendance: [] });
  }
  if (!streams.some((stream) => stream.id === streamId)) {
    return NextResponse.json({ error: 'The selected stream does not belong to this school.' }, { status: 400 });
  }

  const { data: learners, error: learnersError } = await supabase
    .from('learners')
    .select('id, admission_number, first_name, last_name')
    .eq('school_id', staff.schoolId)
    .eq('stream_id', streamId)
    .eq('status', 'active')
    .order('admission_number')
    .range(0, 4999);
  if (learnersError) {
    console.error('Attendance roster load failed:', learnersError.message);
    return NextResponse.json({ error: 'Could not load this stream roster.' }, { status: 500 });
  }

  const { data: attendance, error: attendanceError } = learners.length
    ? await supabase
        .from('attendance_logs')
        .select('learner_id, date, status, client_updated_at')
        .eq('school_id', staff.schoolId)
        .eq('date', date.data)
        .in('learner_id', learners.map((learner) => learner.id))
    : { data: [], error: null };
  if (attendanceError) {
    console.error('Attendance records load failed:', attendanceError.message);
    return NextResponse.json({ error: 'Could not load attendance records.' }, { status: 500 });
  }

  return NextResponse.json({
    schoolId: staff.schoolId,
    streams,
    learners,
    attendance,
  });
}
