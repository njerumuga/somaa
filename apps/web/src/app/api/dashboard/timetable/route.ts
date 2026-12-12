import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';
import { buildPresetBellSlots } from '../../../../lib/timetable/solver';

const bellSlotSchema = z.object({
  day_of_week: z.number().int().min(1).max(6),
  period_index: z.number().int().min(1).max(20),
  start_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  end_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  label: z.string().trim().min(1).max(80),
  slot_type: z.enum(['lesson', 'break', 'lunch', 'assembly', 'clubs', 'games']),
  teacher_id: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(240).nullable().optional(),
});

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('apply_preset'),
    preset: z.enum(['primary', 'secondary']),
  }),
  z.object({
    action: z.literal('save_bell_slot'),
    slot: bellSlotSchema,
  }),
  z.object({
    action: z.literal('delete_bell_slot'),
    id: z.string().uuid(),
  }),
  z.object({
    action: z.literal('save_load'),
    stream_id: z.string().uuid(),
    subject_name: z.string().trim().min(1).max(100),
    teacher_id: z.string().uuid(),
    lessons_per_week: z.number().int().min(1).max(20),
    double_lessons: z.number().int().min(0).max(5).default(0),
    preferred_room: z.string().trim().max(80).nullable().optional(),
  }),
  z.object({
    action: z.literal('delete_load'),
    id: z.string().uuid(),
  }),
  z.object({
    action: z.literal('save_entry'),
    day_of_week: z.number().int().min(1).max(6),
    period_index: z.number().int().min(1).max(20),
    stream_id: z.string().uuid(),
    subject_name: z.string().trim().min(1).max(100),
    teacher_id: z.string().uuid(),
    room_name: z.string().trim().max(80).nullable().optional(),
    is_locked: z.boolean().default(true),
  }),
  z.object({
    action: z.literal('delete_entry'),
    id: z.string().uuid(),
  }),
  z.object({
    action: z.literal('toggle_lock'),
    id: z.string().uuid(),
    is_locked: z.boolean(),
  }),
]);

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal', 'teacher']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const [streamsResult, teachersResult, bellResult, loadsResult, entriesResult] = await Promise.all([
    supabase
      .from('streams')
      .select('id, grade_level, stream_name')
      .eq('school_id', staff.schoolId)
      .order('grade_level')
      .order('stream_name'),
    supabase
      .from('staff_profiles')
      .select('id, full_name, role, tsc_number')
      .eq('school_id', staff.schoolId)
      .eq('is_active', true)
      .in('role', ['teacher', 'principal', 'admin'])
      .order('full_name'),
    supabase
      .from('timetable_bell_schedules')
      .select('id, day_of_week, period_index, start_time, end_time, label, slot_type, teacher_id, notes')
      .eq('school_id', staff.schoolId)
      .order('day_of_week')
      .order('period_index'),
    supabase
      .from('timetable_subject_loads')
      .select('id, stream_id, subject_name, teacher_id, lessons_per_week, double_lessons, preferred_room')
      .eq('school_id', staff.schoolId)
      .order('subject_name'),
    supabase
      .from('timetable_entries')
      .select('id, day_of_week, period_index, stream_id, subject_name, teacher_id, room_name, is_locked')
      .eq('school_id', staff.schoolId)
      .order('day_of_week')
      .order('period_index'),
  ]);

  const failed = streamsResult.error ?? teachersResult.error ?? bellResult.error ?? loadsResult.error ?? entriesResult.error;
  if (failed) {
    console.error('Timetable workspace load failed:', failed.message);
    return NextResponse.json({ error: 'Could not load timetable data.' }, { status: 500 });
  }

  return NextResponse.json({
    canManage: staff.role === 'admin' || staff.role === 'principal',
    currentUserId: staff.userId,
    role: staff.role,
    streams: streamsResult.data,
    teachers: teachersResult.data,
    bellSlots: bellResult.data,
    loads: loadsResult.data,
    entries: entriesResult.data,
  });
}

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const parsed = actionSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid timetable input.' },
      { status: 400 },
    );
  }

  const supabase = createSupabaseAdminClient();
  const data = parsed.data;

  if (data.action === 'apply_preset') {
    const presetSlots = buildPresetBellSlots(data.preset).map((slot) => ({
      school_id: staff.schoolId,
      day_of_week: slot.day_of_week,
      period_index: slot.period_index,
      start_time: slot.start_time,
      end_time: slot.end_time,
      label: slot.label,
      slot_type: slot.slot_type,
      teacher_id: null,
      notes: null,
    }));

    const { error: deleteErr } = await supabase
      .from('timetable_bell_schedules')
      .delete()
      .eq('school_id', staff.schoolId);
    if (deleteErr) {
      return NextResponse.json({ error: 'Could not reset bell schedule.' }, { status: 500 });
    }

    const { error: insertErr } = await supabase
      .from('timetable_bell_schedules')
      .insert(presetSlots);
    if (insertErr) {
      return NextResponse.json({ error: 'Could not apply bell preset.' }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  if (data.action === 'save_bell_slot') {
    if (data.slot.end_time <= data.slot.start_time) {
      return NextResponse.json({ error: 'End time must be after start time.' }, { status: 400 });
    }
    const { error } = await supabase
      .from('timetable_bell_schedules')
      .upsert(
        {
          school_id: staff.schoolId,
          day_of_week: data.slot.day_of_week,
          period_index: data.slot.period_index,
          start_time: data.slot.start_time,
          end_time: data.slot.end_time,
          label: data.slot.label,
          slot_type: data.slot.slot_type,
          teacher_id: data.slot.teacher_id || null,
          notes: data.slot.notes || null,
        },
        { onConflict: 'school_id,day_of_week,period_index' },
      );
    if (error) {
      console.error('Bell slot save failed:', error.message);
      return NextResponse.json({ error: 'Could not save bell slot.' }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  if (data.action === 'delete_bell_slot') {
    const { error } = await supabase
      .from('timetable_bell_schedules')
      .delete()
      .eq('school_id', staff.schoolId)
      .eq('id', data.id);
    if (error) {
      return NextResponse.json({ error: 'Could not delete bell slot.' }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  if (data.action === 'save_load') {
    const { error } = await supabase
      .from('timetable_subject_loads')
      .upsert(
        {
          school_id: staff.schoolId,
          stream_id: data.stream_id,
          subject_name: data.subject_name,
          teacher_id: data.teacher_id,
          lessons_per_week: data.lessons_per_week,
          double_lessons: data.double_lessons,
          preferred_room: data.preferred_room || null,
        },
        { onConflict: 'school_id,stream_id,subject_name' },
      );
    if (error) {
      console.error('Subject load save failed:', error.message);
      return NextResponse.json({ error: 'Could not save subject load.' }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  if (data.action === 'delete_load') {
    const { error } = await supabase
      .from('timetable_subject_loads')
      .delete()
      .eq('school_id', staff.schoolId)
      .eq('id', data.id);
    if (error) {
      return NextResponse.json({ error: 'Could not delete subject load.' }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  if (data.action === 'save_entry') {
    // Check collision before saving manual entry
    const { data: conflicts } = await supabase
      .from('timetable_entries')
      .select('id, stream_id, teacher_id, subject_name')
      .eq('school_id', staff.schoolId)
      .eq('day_of_week', data.day_of_week)
      .eq('period_index', data.period_index);

    const teacherConflict = (conflicts ?? []).find(
      (c) => c.teacher_id === data.teacher_id && c.stream_id !== data.stream_id,
    );
    if (teacherConflict) {
      return NextResponse.json(
        { error: `Collision prevented: that teacher is already teaching ${teacherConflict.subject_name} in another class at this period.` },
        { status: 409 },
      );
    }

    const { error } = await supabase
      .from('timetable_entries')
      .upsert(
        {
          school_id: staff.schoolId,
          day_of_week: data.day_of_week,
          period_index: data.period_index,
          stream_id: data.stream_id,
          subject_name: data.subject_name,
          teacher_id: data.teacher_id,
          room_name: data.room_name || null,
          is_locked: data.is_locked,
        },
        { onConflict: 'school_id,stream_id,day_of_week,period_index' },
      );
    if (error) {
      console.error('Timetable entry save failed:', error.message);
      return NextResponse.json({ error: 'Collision prevented or could not save lesson slot.' }, { status: 409 });
    }
    return NextResponse.json({ ok: true });
  }

  if (data.action === 'toggle_lock') {
    const { error } = await supabase
      .from('timetable_entries')
      .update({ is_locked: data.is_locked })
      .eq('school_id', staff.schoolId)
      .eq('id', data.id);
    if (error) {
      return NextResponse.json({ error: 'Could not update slot lock.' }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  if (data.action === 'delete_entry') {
    const { error } = await supabase
      .from('timetable_entries')
      .delete()
      .eq('school_id', staff.schoolId)
      .eq('id', data.id);
    if (error) {
      return NextResponse.json({ error: 'Could not clear timetable slot.' }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
}
