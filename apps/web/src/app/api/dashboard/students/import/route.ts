import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';
import { parseLearnerCsv } from '../../../../../lib/learner-import';
import { formatSeatLimitError, getSchoolSeatSummary } from '../../../../../lib/seat-capacity';

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Upload a CSV file to import learners.' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: 'Choose a CSV file to import.' }, { status: 400 });
  }
  if (file.size > 5_000_000) {
    return NextResponse.json({ error: 'CSV files must be smaller than 5 MB.' }, { status: 413 });
  }

  let learners;
  try {
    learners = parseLearnerCsv(await file.text());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Could not read the CSV file.' },
      { status: 400 },
    );
  }

  const supabase = createSupabaseAdminClient();
  const admissionNumbers = learners.map((row) => row.admission_number);
  const { data: existingRows } = await supabase
    .from('learners')
    .select('admission_number')
    .eq('school_id', staff.schoolId)
    .in('admission_number', admissionNumbers);

  const existingSet = new Set((existingRows ?? []).map((row) => row.admission_number));
  const netNewCount = learners.filter((row) => !existingSet.has(row.admission_number)).length;

  if (netNewCount > 0) {
    const seatSummary = await getSchoolSeatSummary(supabase, staff.schoolId);
    if (seatSummary.activeLearnerCount + netNewCount > seatSummary.maxAllowedLearners) {
      return NextResponse.json(
        { error: formatSeatLimitError(seatSummary, netNewCount) },
        { status: 402 },
      );
    }
  }

  const { data, error } = await supabase.rpc('import_learners_for_school', {
    p_school_id: staff.schoolId,
    p_rows: learners,
  });

  if (error) {
    console.error('Bulk learner import failed:', error.message);
    return NextResponse.json(
      { error: 'Import was not saved. Check that admission numbers are unique and streams exist.' },
      { status: 400 },
    );
  }

  return NextResponse.json({ created: data }, { status: 201 });
}
