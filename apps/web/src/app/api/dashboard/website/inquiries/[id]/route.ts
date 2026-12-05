import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getStaffContext } from '../../../../../../lib/staff-auth';
import { createServerSupabaseClient } from '../../../../../../lib/supabase-server';

const updateSchema = z.object({
  status: z.enum(['new', 'contacted', 'admitted', 'archived']),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const staff = await getStaffContext(['admin', 'principal'], null);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = updateSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Inquiry status is invalid.' }, { status: 400 });
  }

  const { id } = await params;
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from('admission_inquiries')
    .update({ status: parsed.data.status })
    .eq('id', id)
    .eq('school_id', staff.schoolId)
    .select('id, status')
    .maybeSingle();

  if (error) {
    console.error('Admission inquiry update failed:', error.message);
    return NextResponse.json({ error: 'Could not update this inquiry.' }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: 'Admission inquiry not found.' }, { status: 404 });
  }

  return NextResponse.json(data);
}
