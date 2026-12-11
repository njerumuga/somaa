import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';

const resolveSchema = z.object({
  paymentId: z.string().uuid(),
  invoiceId: z.string().uuid(),
});

export async function GET() {
  const staff = await getStaffContext(['admin', 'bursar'], 'mpesa_reconciliation');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const [paymentsResult, invoicesResult, termsResult] = await Promise.all([
    supabase
      .from('fee_payments')
      .select('id, learner_id, invoice_id, trans_id, amount, payer_phone, payer_name, account_reference, paid_at')
      .eq('school_id', staff.schoolId)
      .eq('reconciled', false)
      .is('invoice_id', null)
      .order('paid_at', { ascending: false })
      .range(0, 1999),
    supabase
      .from('fee_invoices')
      .select('id, learner_id, term_id, billed_amount, paid_amount, balance, status')
      .eq('school_id', staff.schoolId)
      .order('created_at', { ascending: false })
      .range(0, 4999),
    supabase
      .from('academic_terms')
      .select('id, academic_year, term_number, is_current')
      .eq('school_id', staff.schoolId),
  ]);
  if (paymentsResult.error || invoicesResult.error || termsResult.error) {
    console.error('Payment suspense load failed:', {
      payments: paymentsResult.error?.message,
      invoices: invoicesResult.error?.message,
      terms: termsResult.error?.message,
    });
    return NextResponse.json({ error: 'Could not load unmatched M-Pesa payments.' }, { status: 500 });
  }

  const learnerIds = [...new Set([
    ...paymentsResult.data.flatMap((payment) => payment.learner_id ? [payment.learner_id] : []),
    ...invoicesResult.data.map((invoice) => invoice.learner_id),
  ])];
  const { data: learners, error: learnersError } = learnerIds.length
    ? await supabase
        .from('learners')
        .select('id, admission_number, first_name, last_name')
        .eq('school_id', staff.schoolId)
        .in('id', learnerIds)
    : { data: [], error: null };
  if (learnersError) {
    console.error('Payment suspense learner lookup failed:', learnersError.message);
    return NextResponse.json({ error: 'Could not load learner details.' }, { status: 500 });
  }

  const learnerById = new Map(learners.map((learner) => [learner.id, learner] as const));
  const termById = new Map(termsResult.data.map((term) => [term.id, term] as const));
  return NextResponse.json({
    payments: paymentsResult.data.map((payment) => ({
      ...payment,
      learner: payment.learner_id ? learnerById.get(payment.learner_id) ?? null : null,
    })),
    invoices: invoicesResult.data.map((invoice) => ({
      ...invoice,
      learner: learnerById.get(invoice.learner_id) ?? null,
      term: termById.get(invoice.term_id) ?? null,
    })),
  });
}

export async function PATCH(request: Request) {
  const staff = await getStaffContext(['admin', 'bursar'], 'mpesa_reconciliation');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = resolveSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Choose a suspense payment and invoice.' }, { status: 400 });
  }

  const { data, error } = await createSupabaseAdminClient().rpc('resolve_mpesa_suspense', {
    p_school_id: staff.schoolId,
    p_payment_id: parsed.data.paymentId,
    p_invoice_id: parsed.data.invoiceId,
  });
  if (error) {
    console.error('Suspense payment resolution failed:', error.message);
    return NextResponse.json(
      { error: 'Could not reconcile this payment. Confirm it is unmatched and the invoice belongs to this school.' },
      { status: 409 },
    );
  }
  return NextResponse.json({ resolved: true, invoice: Array.isArray(data) ? data[0] : null });
}

const dismissSchema = z.object({
  paymentId: z.string().uuid(),
});

export async function DELETE(request: Request) {
  const staff = await getStaffContext(['admin', 'bursar'], 'mpesa_reconciliation');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = dismissSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Choose an unmatched receipt to dismiss.' }, { status: 400 });
  }

  const { error } = await createSupabaseAdminClient()
    .from('fee_payments')
    .delete()
    .eq('id', parsed.data.paymentId)
    .eq('school_id', staff.schoolId)
    .eq('reconciled', false)
    .is('invoice_id', null);

  if (error) {
    console.error('Suspense payment dismissal failed:', error.message);
    return NextResponse.json({ error: 'Could not dismiss this receipt.' }, { status: 400 });
  }

  return NextResponse.json({ dismissed: true });
}
