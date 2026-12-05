import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';

const querySchema = z.object({ streamId: z.string().uuid() });

export async function GET(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'teacher']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams.entries()));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Choose a valid class stream.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const [streamResult, schoolResult] = await Promise.all([
    supabase
      .from('streams')
      .select('id, grade_level, stream_name, class_teacher_id')
      .eq('school_id', staff.schoolId)
      .eq('id', parsed.data.streamId)
      .maybeSingle(),
    supabase
      .from('schools')
      .select('name, motto, logo_url')
      .eq('id', staff.schoolId)
      .single(),
  ]);
  if (streamResult.error || schoolResult.error) {
    console.error('Class roster context load failed:', streamResult.error?.message ?? schoolResult.error?.message);
    return NextResponse.json({ error: 'Could not load this class roster.' }, { status: 500 });
  }
  if (!streamResult.data || !schoolResult.data) {
    return NextResponse.json({ error: 'The selected class stream was not found.' }, { status: 404 });
  }

  const includeGuardian =
    staff.role === 'admin' ||
    staff.role === 'principal' ||
    (staff.role === 'teacher' && streamResult.data.class_teacher_id === staff.userId);

  const { data: learners, error: learnersError } = await supabase
    .from('learners')
    .select('id, admission_number, first_name, last_name, gender, nemis_upi, guardian_id')
    .eq('school_id', staff.schoolId)
    .eq('stream_id', streamResult.data.id)
    .eq('status', 'active')
    .order('admission_number')
    .range(0, 9999);
  if (learnersError) {
    console.error('Class roster learners load failed:', learnersError.message);
    return NextResponse.json({ error: 'Could not load learners for this class.' }, { status: 500 });
  }

  let guardianById = new Map<string, { full_name: string; phone_e164: string }>();
  if (includeGuardian) {
    const guardianIds = [...new Set(learners.flatMap((learner) => learner.guardian_id ? [learner.guardian_id] : []))];
    if (guardianIds.length > 0) {
      const { data: guardians, error: guardiansError } = await supabase
        .from('guardians')
        .select('id, full_name, phone_e164')
        .eq('school_id', staff.schoolId)
        .in('id', guardianIds);
      if (guardiansError) {
        console.error('Class roster guardian details load failed:', guardiansError.message);
        return NextResponse.json({ error: 'Could not load class guardian contacts.' }, { status: 500 });
      }
      guardianById = new Map(guardians.map((guardian) => [guardian.id, guardian] as const));
    }
  }

  return NextResponse.json({
    school: schoolResult.data,
    stream: {
      grade_level: streamResult.data.grade_level,
      stream_name: streamResult.data.stream_name,
    },
    includeGuardian,
    learners: learners.map((learner) => {
      const guardian = includeGuardian && learner.guardian_id
        ? guardianById.get(learner.guardian_id)
        : undefined;
      return {
        admission_number: learner.admission_number,
        full_name: `${learner.first_name} ${learner.last_name}`,
        gender: learner.gender,
        nemis_upi: learner.nemis_upi,
        guardian_name: guardian?.full_name ?? null,
        guardian_phone: guardian?.phone_e164 ?? null,
      };
    }),
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}
