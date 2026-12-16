import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';

const promoteSchema = z
  .object({
    fromStreamId: z.string().uuid(),
    action: z.enum(['promote', 'graduate']),
    toStreamId: z.string().uuid().optional().nullable(),
    learnerIds: z.array(z.string().uuid()).min(1, 'Select at least one learner to promote.'),
    academicYear: z.number().int().min(2020).max(2100).optional(),
  })
  .refine(
    (data) => data.action === 'graduate' || (Boolean(data.toStreamId) && data.toStreamId !== data.fromStreamId),
    { message: 'Choose a different destination stream when promoting learners.' },
  );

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

  const parsed = promoteSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Please check the promotion details.' },
      { status: 400 },
    );
  }

  const supabase = createSupabaseAdminClient();

  const { data: sourceStream, error: sourceErr } = await supabase
    .from('streams')
    .select('id, grade_level, stream_name, class_teacher_id')
    .eq('school_id', staff.schoolId)
    .eq('id', parsed.data.fromStreamId)
    .maybeSingle();

  if (sourceErr || !sourceStream) {
    return NextResponse.json({ error: 'Source class/stream was not found.' }, { status: 404 });
  }

  if (staff.role === 'teacher' && sourceStream.class_teacher_id !== staff.userId) {
    return NextResponse.json(
      { error: 'Only the assigned Class Teacher, Principal, or Admin can promote this stream.' },
      { status: 403 },
    );
  }

  let targetStream: { id: string; grade_level: string; stream_name: string } | null = null;
  if (parsed.data.action === 'promote' && parsed.data.toStreamId) {
    const { data: dest, error: destErr } = await supabase
      .from('streams')
      .select('id, grade_level, stream_name')
      .eq('school_id', staff.schoolId)
      .eq('id', parsed.data.toStreamId)
      .maybeSingle();

    if (destErr || !dest) {
      return NextResponse.json({ error: 'Destination class/stream was not found.' }, { status: 404 });
    }
    targetStream = dest;
  }

  const { data: matchingLearners, error: learnerErr } = await supabase
    .from('learners')
    .select('id')
    .eq('school_id', staff.schoolId)
    .eq('stream_id', sourceStream.id)
    .eq('status', 'active')
    .in('id', parsed.data.learnerIds);

  if (learnerErr) {
    return NextResponse.json({ error: 'Could not verify learners in this stream.' }, { status: 500 });
  }

  const validIds = (matchingLearners ?? []).map((l) => l.id);
  if (!validIds.length) {
    return NextResponse.json({ error: 'No active learners matched your selection.' }, { status: 400 });
  }

  const nowIso = new Date().toISOString();
  const academicYear = parsed.data.academicYear ?? new Date().getFullYear();

  const updatePayload =
    parsed.data.action === 'promote' && targetStream
      ? { stream_id: targetStream.id, promoted_at: nowIso }
      : { status: 'alumni', graduated_at: nowIso };

  const { error: updateErr } = await supabase
    .from('learners')
    .update(updatePayload)
    .eq('school_id', staff.schoolId)
    .in('id', validIds);

  if (updateErr) {
    console.error('Bulk learner promotion failed:', updateErr.message);
    return NextResponse.json({ error: 'Could not update learner records.' }, { status: 500 });
  }

  await supabase.from('learner_promotions').insert(
    validIds.map((learnerId) => ({
      school_id: staff.schoolId,
      learner_id: learnerId,
      from_stream_id: sourceStream.id,
      to_stream_id: targetStream?.id ?? null,
      action: parsed.data.action === 'promote' ? 'promoted' : 'graduated',
      academic_year: academicYear,
      promoted_by: staff.userId,
    })),
  );

  return NextResponse.json({
    count: validIds.length,
    action: parsed.data.action,
    targetLabel: targetStream ? `${targetStream.grade_level} · ${targetStream.stream_name}` : 'Alumni / Graduated',
  });
}
