import { NextResponse } from 'next/server';
import { z } from 'zod';
import { normalizeKenyanPhone } from '@somaa/shared';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';

const phoneSchema = z.object({
  phone: z.string().trim().min(7, 'Enter a valid phone number.').max(40),
});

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

  const parsed = phoneSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Enter a valid phone number.' },
      { status: 400 },
    );
  }

  const normalized = normalizeKenyanPhone(parsed.data.phone) ?? parsed.data.phone.trim();
  const supabase = createSupabaseAdminClient();

  const { error } = await supabase
    .from('staff_profiles')
    .update({ phone: normalized })
    .eq('school_id', staff.schoolId)
    .eq('id', staff.userId);

  if (error) {
    console.error('Teacher phone update failed:', error.message);
    return NextResponse.json({ error: 'Could not save your phone number.' }, { status: 500 });
  }

  return NextResponse.json({ phone: normalized });
}
