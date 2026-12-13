import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';
import { extractLearnersFromFile } from '../../../../../lib/smart-learner-extract';

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Upload a photo, PDF, Word doc, or CSV file.' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: 'Choose a file or take a photo first.' }, { status: 400 });
  }
  if (file.size > 15_000_000) {
    return NextResponse.json({ error: 'Files must be smaller than 15 MB.' }, { status: 413 });
  }

  const defaultGradeLevel = String(formData.get('grade_level') ?? '').trim();
  const defaultStreamName = String(formData.get('stream_name') ?? '').trim();

  const supabase = createSupabaseAdminClient();
  const { data: existingLearners } = await supabase
    .from('learners')
    .select('admission_number')
    .eq('school_id', staff.schoolId)
    .limit(5000);

  const existingAdmSet = new Set(
    (existingLearners ?? []).map((row) => row.admission_number.trim().toUpperCase()),
  );

  try {
    const { learners, sourceType } = await extractLearnersFromFile(file, {
      gradeLevel: defaultGradeLevel || undefined,
      streamName: defaultStreamName || undefined,
      existingAdmissionNumbers: existingAdmSet,
    });

    if (learners.length === 0) {
      return NextResponse.json(
        {
          error:
            'No learner rows could be detected in that file. Try a clearer, well-lit photo or verify the file contains student names.',
        },
        { status: 422 },
      );
    }

    return NextResponse.json({
      learners,
      sourceType,
      count: learners.length,
    });
  } catch (error) {
    console.error('Smart learner scan failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Could not scan this document.' },
      { status: 400 },
    );
  }
}
