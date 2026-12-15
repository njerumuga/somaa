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
    availability_window: z.enum(['any', 'morning_only', 'afternoon_only']).default('any'),
    unavailable_days: z.array(z.number().int().min(1).max(6)).default([]),
  }),
  z.object({
    action: z.literal('delete_load'),
    id: z.string().uuid(),
  }),
  z.object({
    action: z.literal('quick_add_teacher'),
    full_name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(160),
    phone: z.string().trim().min(7).max(25),
    tsc_number: z.string().trim().max(40).nullable().optional(),
  }),
  z.object({
    action: z.literal('toggle_lock'),
    id: z.string().uuid(),
    is_locked: z.boolean(),
  }),
  z.object({
    action: z.literal('save_entry'),
    stream_id: z.string().uuid(),
    day_of_week: z.number().int().min(1).max(6),
    period_index: z.number().int().min(1).max(20),
    subject_name: z.string().trim().min(1).max(100),
    teacher_id: z.string().uuid(),
    room_name: z.string().trim().max(80).nullable().optional(),
    is_locked: z.boolean().optional().default(true),
  }),
  z.object({
    action: z.literal('delete_entry'),
    id: z.string().uuid(),
  }),
]);

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal', 'teacher']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const [schoolResult, streamsResult, teachersResult, bellResult, loadsResult, entriesResult] = await Promise.all([
    supabase
      .from('schools')
      .select('name')
      .eq('id', staff.schoolId)
      .single(),
    supabase
      .from('streams')
      .select('id, grade_level, stream_name, class_teacher_id')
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
      .select('id, stream_id, subject_name, teacher_id, lessons_per_week, double_lessons, preferred_room, availability_window, unavailable_days')
      .eq('school_id', staff.schoolId)
      .order('subject_name'),
    supabase
      .from('timetable_entries')
      .select('id, day_of_week, period_index, stream_id, subject_name, teacher_id, room_name, is_locked')
      .eq('school_id', staff.schoolId)
      .order('day_of_week')
      .order('period_index'),
  ]);

  const failed = schoolResult.error ?? streamsResult.error ?? teachersResult.error ?? bellResult.error ?? loadsResult.error ?? entriesResult.error;
  if (failed) {
    console.error('Timetable workspace load failed:', failed.message);
    return NextResponse.json({ error: 'Could not load timetable data.' }, { status: 500 });
  }

  return NextResponse.json({
    schoolName: schoolResult.data.name,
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
          availability_window: data.availability_window,
          unavailable_days: data.unavailable_days,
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

  if (data.action === 'quick_add_teacher') {
    const tempPassword = `Somaa${Math.floor(100000 + Math.random() * 900000)}!`;
    const { data: createdAuth, error: authErr } = await supabase.auth.admin.createUser({
      email: data.email.toLowerCase(),
      password: tempPassword,
      email_confirm: true,
      app_metadata: {
        school_id: staff.schoolId,
        role: 'teacher',
      },
      user_metadata: {
        full_name: data.full_name,
      },
    });

    if (authErr || !createdAuth.user) {
      return NextResponse.json(
        { error: authErr?.message || 'Could not create teacher account (email may already exist).' },
        { status: 400 },
      );
    }

    const { error: profileErr } = await supabase.from('staff_profiles').insert({
      id: createdAuth.user.id,
      school_id: staff.schoolId,
      full_name: data.full_name,
      email: data.email.toLowerCase(),
      phone: data.phone,
      role: 'teacher',
      tsc_number: data.tsc_number || null,
      is_active: true,
    });

    if (profileErr) {
      await supabase.auth.admin.deleteUser(createdAuth.user.id);
      return NextResponse.json({ error: 'Could not save teacher profile.' }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      teacherId: createdAuth.user.id,
      tempPassword,
    });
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

  if (data.action === 'save_entry') {
    const { error } = await supabase
      .from('timetable_entries')
      .upsert(
        {
          school_id: staff.schoolId,
          stream_id: data.stream_id,
          day_of_week: data.day_of_week,
          period_index: data.period_index,
          subject_name: data.subject_name,
          teacher_id: data.teacher_id,
          room_name: data.room_name || null,
          is_locked: data.is_locked,
        },
        { onConflict: 'school_id,stream_id,day_of_week,period_index' },
      );
    if (error) {
      console.error('Manual cell save failed:', error.message);
      return NextResponse.json({ error: 'Could not save timetable cell.' }, { status: 500 });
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
