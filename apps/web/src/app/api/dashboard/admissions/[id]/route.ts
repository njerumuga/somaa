import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';

const reviewSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve'), streamId: z.string().uuid().optional() }),
  z.object({ action: z.literal('reject') }),
]);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const staff = await getStaffContext(['admin', 'principal'], 'online_admissions');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid application.' }, { status: 400 });
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = reviewSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Choose a valid application action.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: application, error: applicationError } = await supabase
    .from('admissions_applications')
    .select('id, target_grade, target_stream_id, status')
    .eq('school_id', staff.schoolId)
    .eq('id', id)
    .maybeSingle();
  if (applicationError) {
    console.error('Admission review lookup failed:', applicationError.message);
    return NextResponse.json({ error: 'Could not load this application.' }, { status: 500 });
  }
  if (!application) return NextResponse.json({ error: 'Application not found.' }, { status: 404 });
  if (application.status !== 'pending') {
    return NextResponse.json({ error: 'This application has already been reviewed.' }, { status: 409 });
  }

  if (parsed.data.action === 'reject') {
    const { error } = await supabase
      .from('admissions_applications')
      .update({ status: 'rejected', reviewed_at: new Date().toISOString() })
      .eq('school_id', staff.schoolId)
      .eq('id', id)
      .eq('status', 'pending');
    if (error) {
      console.error('Admission rejection failed:', error.message);
      return NextResponse.json({ error: 'Could not reject this application.' }, { status: 500 });
    }
    return NextResponse.json({ status: 'rejected' });
  }

  const streamId = parsed.data.streamId ?? application.target_stream_id;
  if (streamId) {
    const { data: stream, error } = await supabase
      .from('streams')
      .select('id, grade_level')
      .eq('school_id', staff.schoolId)
      .eq('id', streamId)
      .maybeSingle();
    if (error) {
      console.error('Admission stream validation failed:', error.message);
      return NextResponse.json({ error: 'Could not validate the selected stream.' }, { status: 500 });
    }
    if (!stream || stream.grade_level.trim().toLowerCase() !== application.target_grade.trim().toLowerCase()) {
      return NextResponse.json({ error: 'Choose a stream in the applicant’s target grade.' }, { status: 400 });
    }

    const { error: streamUpdateError } = await supabase
      .from('admissions_applications')
      .update({ target_stream_id: stream.id, target_grade: stream.grade_level })
      .eq('school_id', staff.schoolId)
      .eq('id', id)
      .eq('status', 'pending');
    if (streamUpdateError) {
      console.error('Admission stream assignment failed:', streamUpdateError.message);
      return NextResponse.json({ error: 'Could not assign the selected stream.' }, { status: 500 });
    }
  } else {
    const { data: matchingStreams } = await supabase
      .from('streams')
      .select('id, grade_level')
      .eq('school_id', staff.schoolId);
    const matched = (matchingStreams ?? []).find(
      (s) => s.grade_level.trim().toLowerCase() === application.target_grade.trim().toLowerCase(),
    );
    if (matched && matched.grade_level !== application.target_grade) {
      await supabase
        .from('admissions_applications')
        .update({ target_grade: matched.grade_level })
        .eq('school_id', staff.schoolId)
        .eq('id', id)
        .eq('status', 'pending');
    }
  }

  const { data, error } = await supabase.rpc('approve_admission', {
    p_application_id: id,
  });
  if (error) {
    console.error('Admission approval failed:', error.message);
    const knownMessages = [
      'Create or select a stream',
      'The school does not have an active academic term',
      'Set a day-learner fee structure',
      'Guardian phone number is invalid',
    ];
    const specificMessage = knownMessages.find((prefix) => error.message.includes(prefix))
      ? error.message
      : 'Could not enroll this applicant. Ensure a matching grade stream, active term, and day fee structure exist.';
    return NextResponse.json({ error: specificMessage }, { status: 409 });
  }

  const enrollment = Array.isArray(data) ? data[0] : null;
  return NextResponse.json({ status: 'approved', enrollment });
}
