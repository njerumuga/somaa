import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';

const paymentSchema = z.object({
  invoiceId: z.string().uuid(),
  amount: z.coerce.number().positive().max(9_999_999_999.99),
  method: z.enum(['cash', 'bank', 'mpesa_c2b']),
  reference: z.string().trim().min(1).max(120),
  payerName: z.string().trim().max(120).optional().default(''),
});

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

  const parsed = paymentSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Receipt details are invalid.' },
      { status: 400 },
    );
  }

  const { data, error } = await createSupabaseAdminClient().rpc('record_manual_fee_payment', {
    p_school_id: staff.schoolId,
    p_invoice_id: parsed.data.invoiceId,
    p_amount: parsed.data.amount,
    p_payment_channel: parsed.data.method,
    p_reference: parsed.data.reference,
    p_payer_name: parsed.data.payerName,
  });

  if (error) {
    console.error('Manual fee payment failed:', error.message);
    return NextResponse.json(
      { error: 'Could not record receipt. Check the invoice, amount, and ensure the reference has not been used.' },
      { status: 400 },
    );
  }

  return NextResponse.json({ receipt: data?.[0] ?? null }, { status: 201 });
}
