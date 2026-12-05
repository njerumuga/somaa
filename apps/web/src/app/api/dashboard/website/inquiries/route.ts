import { NextResponse } from 'next/server';
import { getStaffContext } from '../../../../../lib/staff-auth';
import { createServerSupabaseClient } from '../../../../../lib/supabase-server';

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal'], null);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from('admission_inquiries')
    .select(
      'id, parent_name, parent_phone, parent_email, student_name, grade_applying_for, message, status, created_at',
    )
    .eq('school_id', staff.schoolId)
    .order('created_at', { ascending: false })
    .range(0, 499);

  if (error) {
    console.error('Admission inquiry load failed:', error.message);
    return NextResponse.json({ error: 'Could not load admission inquiries.' }, { status: 500 });
  }

  return NextResponse.json({ inquiries: data });
}
