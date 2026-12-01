import { NextResponse } from 'next/server';
import { normalizeKenyanPhone } from '@somaa/shared';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';
import { requestWorker, workerError } from '../../../../lib/worker-client';

const syncRecordSchema = z.discriminatedUnion('record_type', [
  z.object({
    record_type: z.literal('attendance'),
    client_record_id: z.string().uuid(),
    learner_id: z.string().uuid(),
    attendance_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    status: z.enum(['present', 'absent', 'late']),
    client_updated_at: z.string().datetime({ offset: true }),
  }),
  z.object({
    record_type: z.literal('assessment'),
    client_record_id: z.string().uuid(),
    learner_id: z.string().uuid(),
    term_id: z.string().uuid(),
    subject_code: z.string().trim().min(1).max(24),
    subject_name: z.string().trim().min(1).max(120),
    score: z.number().min(0).max(100).nullable(),
    teacher_remarks: z.string().max(1000),
    client_updated_at: z.string().datetime({ offset: true }),
  }),
]);

const requestSchema = z.object({
  records: z.array(syncRecordSchema).min(1).max(500),
});

interface AttendanceOutbox {
  id: string;
  attendance_id: string;
}

interface AttendanceRow {
  id: string;
  learner_id: string;
  date: string;
}

interface LearnerRow {
  id: string;
  guardian_id: string | null;
  first_name: string;
  last_name: string;
}

async function enqueuePendingAbsenceAlerts(schoolId: string): Promise<number> {
  const supabase = createSupabaseAdminClient();
  const { data: outbox, error: outboxError } = await supabase
    .from('attendance_sms_outbox')
    .select('id, attendance_id')
    .eq('school_id', schoolId)
    .eq('status', 'pending')
    .order('created_at')
    .limit(500);
  if (outboxError) throw new Error(`Could not load absence notifications: ${outboxError.message}`);
  if (!outbox.length) return 0;

  const attendanceIds = [...new Set(outbox.map((item: AttendanceOutbox) => item.attendance_id))];
  const { data: attendance, error: attendanceError } = await supabase
    .from('attendance_logs')
    .select('id, learner_id, date')
    .eq('school_id', schoolId)
    .eq('status', 'absent')
    .in('id', attendanceIds);
  if (attendanceError) throw new Error(`Could not load absence details: ${attendanceError.message}`);

  const learnerIds = [...new Set(attendance.map((item: AttendanceRow) => item.learner_id))];
  const { data: learners, error: learnersError } = learnerIds.length
    ? await supabase
        .from('learners')
        .select('id, guardian_id, first_name, last_name')
        .eq('school_id', schoolId)
        .in('id', learnerIds)
    : { data: [], error: null };
  if (learnersError) throw new Error(`Could not load learner contacts: ${learnersError.message}`);

  const guardianIds = [...new Set(learners.flatMap((learner: LearnerRow) => learner.guardian_id ? [learner.guardian_id] : []))];
  const { data: guardians, error: guardiansError } = guardianIds.length
    ? await supabase
        .from('guardians')
        .select('id, phone_e164')
        .eq('school_id', schoolId)
        .in('id', guardianIds)
    : { data: [], error: null };
  if (guardiansError) throw new Error(`Could not load guardian contacts: ${guardiansError.message}`);

  const { data: school, error: schoolError } = await supabase
    .from('schools')
    .select('name')
    .eq('id', schoolId)
    .single();
  if (schoolError) throw new Error(`Could not load school name: ${schoolError.message}`);

  const learnerById = new Map(learners.map((learner: LearnerRow) => [learner.id, learner] as const));
  const guardianById = new Map(guardians.map((guardian) => [guardian.id, guardian] as const));
  const attendanceById = new Map(attendance.map((row: AttendanceRow) => [row.id, row] as const));
  const messages = outbox.flatMap((item: AttendanceOutbox) => {
    const row = attendanceById.get(item.attendance_id);
    const learner = row ? learnerById.get(row.learner_id) : undefined;
    const guardian = learner?.guardian_id ? guardianById.get(learner.guardian_id) : undefined;
    const recipientPhone = guardian ? normalizeKenyanPhone(guardian.phone_e164) : null;
    if (!row || !learner || !recipientPhone) return [];
    return [{
      schoolId,
      recipientPhone,
      purpose: 'attendance_absence_alert',
      dedupeKey: `absence:${item.id}`,
      message: `${school.name}: ${learner.first_name} ${learner.last_name} was marked absent on ${row.date}. Please contact the school if you need assistance.`,
      outboxId: item.id,
    }];
  });

  const notifyIds = new Set(messages.map((message) => message.outboxId));
  const skippedIds = outbox
    .map((item: AttendanceOutbox) => item.id)
    .filter((id) => !notifyIds.has(id));

  if (messages.length) {
    const result = await requestWorker(
      '/internal/sms/bulk',
      { messages: messages.map(({ outboxId: _outboxId, ...message }) => message) },
      60000,
    );
    if (!result.ok) throw new Error(workerError(result.body));
    const { error: updateError } = await supabase
      .from('attendance_sms_outbox')
      .update({ status: 'enqueued' })
      .eq('school_id', schoolId)
      .in('id', messages.map((message) => message.outboxId))
      .eq('status', 'pending');
    if (updateError) throw new Error(`SMS jobs were queued but notification status could not be saved: ${updateError.message}`);
  }

  if (skippedIds.length) {
    const { error: updateError } = await supabase
      .from('attendance_sms_outbox')
      .update({ status: 'skipped' })
      .eq('school_id', schoolId)
      .in('id', skippedIds)
      .eq('status', 'pending');
    if (updateError) throw new Error(`Notifications without guardian contacts could not be marked: ${updateError.message}`);
  }

  return messages.length;
}

export async function POST(request: Request) {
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
  const parsed = requestSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Classroom sync data is invalid.' }, { status: 400 });
  }

  const records = parsed.data.records.map((record) => ({
    ...record,
    client_record_id: record.client_record_id,
    learner_id: record.learner_id,
    ...(record.record_type === 'attendance'
      ? { attendance_date: record.attendance_date }
      : {}),
  }));
  const { data, error } = await createSupabaseAdminClient().rpc('sync_classroom_records', {
    p_school_id: staff.schoolId,
    p_user_id: staff.userId,
    p_records: records,
  });
  if (error) {
    console.error('Classroom sync failed:', error.message);
    return NextResponse.json({ error: 'Could not synchronize classroom records.' }, { status: 400 });
  }

  try {
    const absenceAlertsQueued = await enqueuePendingAbsenceAlerts(staff.schoolId);
    return NextResponse.json({
      records: data,
      synced: data?.length ?? 0,
      absenceAlertsQueued,
    });
  } catch (syncError: unknown) {
    console.error('Classroom notification enqueue failed:', syncError instanceof Error ? syncError.message : 'unknown error');
    return NextResponse.json({
      error: 'Classroom records synced, but absence alerts remain pending. Retry sync to queue them.',
    }, { status: 503 });
  }
}
