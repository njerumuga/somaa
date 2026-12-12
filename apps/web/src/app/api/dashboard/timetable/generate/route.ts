import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';
import { generateCollisionFreeTimetable } from '../../../../../lib/timetable/solver';

const generateSchema = z.object({
  preserveLocked: z.boolean().default(true),
});

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown = {};
  try {
    payload = await request.json();
  } catch {
    payload = {};
  }
  const parsed = generateSchema.safeParse(payload);
  const preserveLocked = parsed.success ? parsed.data.preserveLocked : true;

  const supabase = createSupabaseAdminClient();
  const [bellResult, loadsResult, lockedResult] = await Promise.all([
    supabase
      .from('timetable_bell_schedules')
      .select('day_of_week, period_index, start_time, end_time, label, slot_type, teacher_id, notes')
      .eq('school_id', staff.schoolId)
      .order('day_of_week')
      .order('period_index'),
    supabase
      .from('timetable_subject_loads')
      .select('id, stream_id, subject_name, teacher_id, lessons_per_week, double_lessons, preferred_room')
      .eq('school_id', staff.schoolId),
    preserveLocked
      ? supabase
          .from('timetable_entries')
          .select('day_of_week, period_index, stream_id, subject_name, teacher_id, room_name, is_locked')
          .eq('school_id', staff.schoolId)
          .eq('is_locked', true)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (bellResult.error || loadsResult.error || lockedResult.error) {
    return NextResponse.json({ error: 'Could not read timetable configuration.' }, { status: 500 });
  }

  if (!bellResult.data.length) {
    return NextResponse.json(
      { error: 'Set up your school bell schedule (lesson times, breaks, lunch & games) first.' },
      { status: 400 },
    );
  }
  if (!loadsResult.data.length) {
    return NextResponse.json(
      { error: 'Add at least one subject & teacher allocation before generating the timetable.' },
      { status: 400 },
    );
  }

  const result = generateCollisionFreeTimetable(
    bellResult.data,
    loadsResult.data,
    lockedResult.data ?? [],
  );

  const { error: clearError } = await supabase
    .from('timetable_entries')
    .delete()
    .eq('school_id', staff.schoolId);
  if (clearError) {
    console.error('Timetable clear failed:', clearError.message);
    return NextResponse.json({ error: 'Could not reset existing timetable entries.' }, { status: 500 });
  }

  if (result.entries.length > 0) {
    const rows = result.entries.map((entry) => ({
      school_id: staff.schoolId,
      day_of_week: entry.day_of_week,
      period_index: entry.period_index,
      stream_id: entry.stream_id,
      subject_name: entry.subject_name,
      teacher_id: entry.teacher_id,
      room_name: entry.room_name,
      is_locked: entry.is_locked,
    }));

    const { error: insertError } = await supabase
      .from('timetable_entries')
      .insert(rows);
    if (insertError) {
      console.error('Generated timetable insert failed:', insertError.message);
      return NextResponse.json({ error: 'Could not save generated timetable.' }, { status: 500 });
    }
  }

  return NextResponse.json({
    generated: true,
    stats: result.stats,
    unplaced: result.unplaced,
  });
}
