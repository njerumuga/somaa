import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';

const querySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  streamId: z.string().uuid(),
});

function kenyaMonth(): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return `${values.get('year')}-${values.get('month')}`;
}

export async function GET(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'teacher']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams.entries()));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Choose a valid month and stream.' }, { status: 400 });
  }
  if (parsed.data.month > kenyaMonth()) {
    return NextResponse.json({ error: 'Choose the current month or an earlier month.' }, { status: 400 });
  }

  const [yearText, monthText] = parsed.data.month.split('-');
  const year = Number(yearText);
  const month = Number(monthText);
  const startDate = `${parsed.data.month}-01`;
  const endDate = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const supabase = createSupabaseAdminClient();
  const [streamResult, schoolResult, learnersResult] = await Promise.all([
    supabase
      .from('streams')
      .select('id, grade_level, stream_name')
      .eq('school_id', staff.schoolId)
      .eq('id', parsed.data.streamId)
      .maybeSingle(),
    supabase
      .from('schools')
      .select('name')
      .eq('id', staff.schoolId)
      .single(),
    supabase
      .from('learners')
      .select('id, admission_number, first_name, last_name')
      .eq('school_id', staff.schoolId)
      .eq('stream_id', parsed.data.streamId)
      .eq('status', 'active')
      .order('admission_number')
      .range(0, 4999),
  ]);
  if (streamResult.error || schoolResult.error || learnersResult.error) {
    console.error('Monthly attendance register context failed:', {
      stream: streamResult.error?.message,
      school: schoolResult.error?.message,
      learners: learnersResult.error?.message,
    });
    return NextResponse.json({ error: 'Could not load the monthly attendance register.' }, { status: 500 });
  }
  if (!streamResult.data) {
    return NextResponse.json({ error: 'The selected stream does not belong to this school.' }, { status: 400 });
  }

  const attendance: Array<{ learner_id: string; date: string; status: 'present' | 'absent' | 'late' }> = [];
  const learnerIds = learnersResult.data.map((learner) => learner.id);
  for (let offset = 0; learnerIds.length > 0; offset += 1000) {
    const { data, error } = await supabase
      .from('attendance_logs')
      .select('learner_id, date, status')
      .eq('school_id', staff.schoolId)
      .gte('date', startDate)
      .lte('date', endDate)
      .in('learner_id', learnerIds)
      .order('date')
      .range(offset, offset + 999);
    if (error) {
      console.error('Monthly attendance rows load failed:', error.message);
      return NextResponse.json({ error: 'Could not load attendance days.' }, { status: 500 });
    }
    attendance.push(...data);
    if (data.length < 1000) break;
    if (attendance.length >= 100000) {
      return NextResponse.json({ error: 'This stream has too many attendance rows to export at once.' }, { status: 413 });
    }
  }

  return NextResponse.json({
    school: schoolResult.data,
    stream: streamResult.data,
    month: parsed.data.month,
    learners: learnersResult.data,
    attendance,
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}
