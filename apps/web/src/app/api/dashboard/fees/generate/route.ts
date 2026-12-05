import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';

const generateSchema = z.object({ termId: z.string().uuid() });

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'bursar']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const parsed = generateSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Choose the active term before generating invoices.' }, { status: 400 });
  }

  const { data, error } = await createSupabaseAdminClient().rpc(
    'generate_fee_invoices_with_rollover',
    { p_school_id: staff.schoolId, p_term_id: parsed.data.termId },
  );

  if (error) {
    console.error('Fee invoice generation failed:', error.message);
    return NextResponse.json(
      { error: 'Could not generate invoices. Ensure each active learner has a stream and matching fee structure.' },
      { status: 400 },
    );
  }

  return NextResponse.json({
    created: Number(data?.created ?? 0),
    creditApplied: Number(data?.credit_applied ?? 0),
  });
}
