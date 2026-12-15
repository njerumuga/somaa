import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';
import { generateCollisionFreeTimetable } from '../../../../../lib/timetable/solver';

const generateSchema = z.object({
  preserveLocked: z.boolean().default(true),
  fillFullWeek: z.boolean().default(true),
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
  const fillFullWeek = parsed.success ? parsed.data.fillFullWeek : true;

  const supabase = createSupabaseAdminClient();
  const [bellResult, loadsResult, streamsResult, teachersResult, lockedResult] = await Promise.all([
    supabase
      .from('timetable_bell_schedules')
      .select('day_of_week, period_index, start_time, end_time, label, slot_type, teacher_id, notes')
      .eq('school_id', staff.schoolId)
      .order('day_of_week')
      .order('period_index'),
    supabase
      .from('timetable_subject_loads')
      .select('id, stream_id, subject_name, teacher_id, lessons_per_week, double_lessons, preferred_room, availability_window, unavailable_days')
      .eq('school_id', staff.schoolId),
    supabase
      .from('streams')
      .select('id, grade_level, stream_name, class_teacher_id')
      .eq('school_id', staff.schoolId),
    supabase
      .from('staff_profiles')
      .select('id, full_name')
      .eq('school_id', staff.schoolId)
      .eq('is_active', true)
      .in('role', ['teacher', 'principal', 'admin']),
    preserveLocked
      ? supabase
          .from('timetable_entries')
          .select('day_of_week, period_index, stream_id, subject_name, teacher_id, room_name, is_locked')
          .eq('school_id', staff.schoolId)
          .eq('is_locked', true)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (bellResult.error || loadsResult.error || streamsResult.error || teachersResult.error || lockedResult.error) {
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

  // Inherit grade-level subject loads for streams without custom loads, balancing across available teachers
  const effectiveLoads = [...loadsResult.data];
  const streamsWithLoads = new Set(loadsResult.data.map((l) => l.stream_id));
  const assignedLessonsPerTeacher = new Map<string, number>();

  for (const t of teachersResult.data) {
    assignedLessonsPerTeacher.set(t.id, 0);
  }
  for (const l of loadsResult.data) {
    assignedLessonsPerTeacher.set(
      l.teacher_id,
      (assignedLessonsPerTeacher.get(l.teacher_id) ?? 0) + l.lessons_per_week,
    );
  }

  for (const stream of streamsResult.data) {
    if (streamsWithLoads.has(stream.id)) continue;
    const normGrade = stream.grade_level.trim().toLowerCase();
    const siblingStream = streamsResult.data.find(
      (s) => s.id !== stream.id && s.grade_level.trim().toLowerCase() === normGrade && streamsWithLoads.has(s.id),
    );
    const templateStream =
      siblingStream ?? streamsResult.data.find((s) => streamsWithLoads.has(s.id));

    if (templateStream) {
      const templateLoads = loadsResult.data.filter((l) => l.stream_id === templateStream.id);
      const usedTeachersInStream = new Set<string>();

      for (const tl of templateLoads) {
        let chosenTeacherId = tl.teacher_id;

        if (teachersResult.data.length > 0) {
          // Pick the least-loaded teacher in the school (preferring one not yet overloaded in this stream)
          const sortedStaff = [...teachersResult.data].sort((a, b) => {
            const penaltyA = usedTeachersInStream.has(a.id) ? 10 : 0;
            const penaltyB = usedTeachersInStream.has(b.id) ? 10 : 0;
            const loadA = (assignedLessonsPerTeacher.get(a.id) ?? 0) + penaltyA;
            const loadB = (assignedLessonsPerTeacher.get(b.id) ?? 0) + penaltyB;
            return loadA - loadB;
          });
          chosenTeacherId = sortedStaff[0].id;
        }

        usedTeachersInStream.add(chosenTeacherId);
        assignedLessonsPerTeacher.set(
          chosenTeacherId,
          (assignedLessonsPerTeacher.get(chosenTeacherId) ?? 0) + tl.lessons_per_week,
        );

        effectiveLoads.push({
          ...tl,
          id: `inherited-${stream.id}-${tl.id}`,
          stream_id: stream.id,
          teacher_id: chosenTeacherId,
        });
      }
    }
  }

  const result = generateCollisionFreeTimetable(
    bellResult.data,
    effectiveLoads,
    lockedResult.data ?? [],
  );

  const finalEntries = [...result.entries];

  // Fill any remaining empty teaching slots across streams so classroom wall charts have zero blank dashes
  if (fillFullWeek && teachersResult.data.length > 0) {
    const busyStreamSlot = new Set(
      finalEntries.map((e) => `${e.stream_id}:${e.day_of_week}:${e.period_index}`),
    );
    const busyTeacherSlot = new Set(
      finalEntries.map((e) => `${e.teacher_id}:${e.day_of_week}:${e.period_index}`),
    );
    for (const b of bellResult.data) {
      if (b.slot_type !== 'lesson' && b.teacher_id) {
        busyTeacherSlot.add(`${b.teacher_id}:${b.day_of_week}:${b.period_index}`);
      }
    }

    const lessonBells = bellResult.data.filter((b) => b.slot_type === 'lesson');
    const fillerSubjects = ['Library & Reading', 'Guided Prep / Study', 'Pastoral & Life Skills', 'Remedial / Practice'];

    for (const stream of streamsResult.data) {

      let fillerIdx = 0;
      for (const bell of lessonBells) {
        const sKey = `${stream.id}:${bell.day_of_week}:${bell.period_index}`;
        if (busyStreamSlot.has(sKey)) continue;

        // Prefer the stream's class teacher if free, otherwise any free teacher
        const candidateTeachers = [
          ...(stream.class_teacher_id ? [stream.class_teacher_id] : []),
          ...teachersResult.data.map((t) => t.id),
        ];
        const freeTeacherId = candidateTeachers.find(
          (tid) => !busyTeacherSlot.has(`${tid}:${bell.day_of_week}:${bell.period_index}`),
        );

        if (freeTeacherId) {
          busyStreamSlot.add(sKey);
          busyTeacherSlot.add(`${freeTeacherId}:${bell.day_of_week}:${bell.period_index}`);
          finalEntries.push({
            day_of_week: bell.day_of_week,
            period_index: bell.period_index,
            stream_id: stream.id,
            subject_name: fillerSubjects[fillerIdx % fillerSubjects.length],
            teacher_id: freeTeacherId,
            room_name: null,
            is_locked: false,
          });
          fillerIdx += 1;
        }
      }
    }
  }

  const { error: clearError } = await supabase
    .from('timetable_entries')
    .delete()
    .eq('school_id', staff.schoolId);
  if (clearError) {
    console.error('Timetable clear failed:', clearError.message);
    return NextResponse.json({ error: 'Could not reset existing timetable entries.' }, { status: 500 });
  }

  if (finalEntries.length > 0) {
    const rows = finalEntries.map((entry) => ({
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
    stats: {
      ...result.stats,
      totalPlaced: finalEntries.length,
    },
    unplaced: result.unplaced,
  });
}
