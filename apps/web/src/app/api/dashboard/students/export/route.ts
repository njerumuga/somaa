import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';

function csvCell(value: string | null | undefined): string {
  const text = value ?? '';
  return `"${text.replaceAll('"', '""')}"`;
}

function relatedGrade(value: { grade_level: string } | { grade_level: string }[] | null): string {
  if (Array.isArray(value)) return value[0]?.grade_level ?? '';
  return value?.grade_level ?? '';
}

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const learners: Array<{
    id: string;
    nemis_upi: string | null;
    admission_number: string;
    first_name: string;
    last_name: string;
    gender: string | null;
    dob: string | null;
    guardian_id: string | null;
    stream: { grade_level: string } | { grade_level: string }[] | null;
  }> = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from('learners')
      .select('id, nemis_upi, admission_number, first_name, last_name, gender, dob, guardian_id, stream:streams(grade_level)')
      .eq('school_id', staff.schoolId)
      .eq('status', 'active')
      .order('admission_number')
      .range(offset, offset + 999);
    if (error) {
      console.error('NEMIS learner export failed:', error.message);
      return NextResponse.json({ error: 'Could not load learner records for export.' }, { status: 500 });
    }
    if (learners.length + data.length > 10000) {
      return NextResponse.json({ error: 'This export exceeds 10,000 learners. Contact support for a bulk export.' }, { status: 413 });
    }
    learners.push(...data);
    if (data.length < 1000) break;
  }

  const guardianIds = [...new Set(learners.flatMap((learner) => learner.guardian_id ? [learner.guardian_id] : []))];
  const { data: guardians, error: guardiansError } = guardianIds.length
    ? await supabase
        .from('guardians')
        .select('id, phone_e164')
        .eq('school_id', staff.schoolId)
        .in('id', guardianIds)
    : { data: [], error: null };
  if (guardiansError) {
    console.error('NEMIS guardian export failed:', guardiansError.message);
    return NextResponse.json({ error: 'Could not load guardian contacts for export.' }, { status: 500 });
  }

  const guardianPhones = new Map(guardians.map((guardian) => [guardian.id, guardian.phone_e164] as const));
  const rows = [
    ['UPI', 'Admission Number', 'Full Name', 'Gender', 'DOB', 'Grade', 'Guardian Phone'],
    ...learners.map((learner) => [
      learner.nemis_upi ?? '',
      learner.admission_number,
      `${learner.first_name} ${learner.last_name}`,
      learner.gender ?? '',
      learner.dob ?? '',
      relatedGrade(learner.stream),
      learner.guardian_id ? guardianPhones.get(learner.guardian_id) ?? '' : '',
    ]),
  ];
  const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="somaa-nemis-knec-learners.csv"',
      'Cache-Control': 'private, no-store',
    },
  });
}
