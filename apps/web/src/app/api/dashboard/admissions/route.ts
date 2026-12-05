import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal', 'bursar'], 'online_admissions');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const [applicationsResult, streamsResult] = await Promise.all([
    supabase
      .from('admissions_applications')
      .select('id, applicant_first_name, applicant_last_name, dob, gender, target_grade, target_stream_id, guardian_name, guardian_phone, previous_school, birth_cert_url, consent_given, status, created_at')
      .eq('school_id', staff.schoolId)
      .order('created_at', { ascending: false })
      .range(0, 999),
    supabase
      .from('streams')
      .select('id, grade_level, stream_name')
      .eq('school_id', staff.schoolId)
      .order('grade_level')
      .order('stream_name'),
  ]);
  if (applicationsResult.error || streamsResult.error) {
    console.error('Admission queue load failed:', {
      applications: applicationsResult.error?.message,
      streams: streamsResult.error?.message,
    });
    return NextResponse.json({ error: 'Could not load admissions.' }, { status: 500 });
  }

  return NextResponse.json({
    applications: applicationsResult.data,
    streams: streamsResult.data,
    canApprove: staff.role === 'admin' || staff.role === 'principal',
  });
}
