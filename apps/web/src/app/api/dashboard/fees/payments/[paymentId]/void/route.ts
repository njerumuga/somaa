import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../../../lib/staff-auth';

const paramsSchema = z.object({
  paymentId: z.string().uuid('Invalid receipt identifier.'),
});

const voidSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Enter a short reason for voiding this receipt (at least 3 characters).')
    .max(300, 'Void reason must be 300 characters or fewer.'),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ paymentId: string }> },
) {
  const staff = await getStaffContext(['admin', 'principal', 'bursar']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const parsedParams = paramsSchema.safeParse(await context.params);
  if (!parsedParams.success) {
    return NextResponse.json({ error: parsedParams.error.issues[0]?.message ?? 'Invalid receipt ID.' }, { status: 400 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const parsedBody = voidSchema.safeParse(payload);
  if (!parsedBody.success) {
    return NextResponse.json({ error: parsedBody.error.issues[0]?.message ?? 'Invalid void request.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase.rpc('void_fee_payment', {
    p_school_id: staff.schoolId,
    p_payment_id: parsedParams.data.paymentId,
    p_voided_by: staff.userId,
    p_reason: parsedBody.data.reason,
  });

  if (error) {
    console.error('Fee receipt void failed:', error.message);
    const isClientError =
      error.message.includes('already been voided') ||
      error.message.includes('not found') ||
      error.message.includes('required');
    return NextResponse.json(
      { error: isClientError ? error.message : 'Could not void this payment receipt.' },
      { status: isClientError ? 400 : 500 },
    );
  }

  return NextResponse.json({ reversal: Array.isArray(data) ? data[0] : data });
}