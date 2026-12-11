import { NextResponse } from 'next/server';
import {
  canAccessFeature,
  getEffectiveSubscriptionStatus,
  normalizeKenyanPhone,
} from '@somaa/shared';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';
import { getPortalUser } from '../../../../lib/portal-auth';
import { requestIpHash } from '../../../../lib/request-ip';
import { requestWorker, workerError } from '../../../../lib/worker-client';

const amountSchema = z.preprocess(
  (val) => (val === '' || val === null || val === undefined ? undefined : Number(val)),
  z.number().int('Enter a whole-KES amount.').min(1, 'Minimum amount is Ksh 1.').max(250000).optional(),
);

const requestSchema = z.discriminatedUnion('audience', [
  z.object({
    audience: z.literal('public'),
    schoolSlug: z.string().trim().min(1).max(63),
    admissionNumber: z.string().trim().min(1).max(64),
    phone: z.string().trim().min(8).max(24),
    amount: amountSchema,
  }),
  z.object({
    audience: z.literal('parent'),
    learnerId: z.string().uuid(),
    phone: z.string().trim().min(8).max(24),
    amount: amountSchema,
  }),
  z.object({
    audience: z.literal('staff'),
    invoiceId: z.string().uuid(),
    phone: z.string().trim().min(8).max(24),
    amount: amountSchema,
  }),
]);

async function resolveOrCreateCreditInvoice(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  schoolId: string,
  learnerId: string,
) {
  const { data: term } = await supabase
    .from('academic_terms')
    .select('id')
    .eq('school_id', schoolId)
    .eq('is_current', true)
    .order('academic_year', { ascending: false })
    .order('term_number', { ascending: false })
    .limit(1)
    .maybeSingle();

  let targetTermId = term?.id ?? null;
  if (!targetTermId) {
    const { data: latestTerm } = await supabase
      .from('academic_terms')
      .select('id')
      .eq('school_id', schoolId)
      .order('academic_year', { ascending: false })
      .order('term_number', { ascending: false })
      .limit(1)
      .maybeSingle();
    targetTermId = latestTerm?.id ?? null;
  }
  if (!targetTermId) return null;

  const { data: existing } = await supabase
    .from('fee_invoices')
    .select('id, balance')
    .eq('school_id', schoolId)
    .eq('learner_id', learnerId)
    .eq('term_id', targetTermId)
    .maybeSingle();
  if (existing) return existing;

  const { data: created } = await supabase
    .from('fee_invoices')
    .insert({
      school_id: schoolId,
      learner_id: learnerId,
      term_id: targetTermId,
      billed_amount: 0,
      paid_amount: 0,
      status: 'unpaid',
    })
    .select('id, balance')
    .single();
  return created ?? null;
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Enter the payment details and a valid phone number.' },
      { status: 400 },
    );
  }
  const phone = normalizeKenyanPhone(parsed.data.phone);
  if (!phone) {
    return NextResponse.json({ error: 'Enter a valid Kenyan mobile number.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  let schoolId: string;
  let invoiceId: string;
  const requestedAmount = parsed.data.amount;

  if (parsed.data.audience === 'public') {
    const { data: school, error: schoolError } = await supabase
      .from('schools')
      .select('id, is_active, subscription_tier, subscription_status, trial_ends_at')
      .eq('slug', parsed.data.schoolSlug.toLowerCase())
      .eq('is_active', true)
      .maybeSingle();
    if (schoolError) return NextResponse.json({ error: 'M-Pesa payments are temporarily unavailable.' }, { status: 503 });
    if (!school) return NextResponse.json({ error: 'Unable to start a payment for these details.' }, { status: 404 });
    const subscriptionStatus = getEffectiveSubscriptionStatus(school.subscription_status, school.trial_ends_at);
    if (!canAccessFeature(school.subscription_tier, subscriptionStatus, 'mpesa_reconciliation')) {
      return NextResponse.json({ error: 'This school does not have an active Growth or Enterprise subscription.' }, { status: 403 });
    }

    const { data: learner } = await supabase
      .from('learners')
      .select('id')
      .eq('school_id', school.id)
      .eq('admission_number', parsed.data.admissionNumber)
      .eq('status', 'active')
      .maybeSingle();
    if (!learner) return NextResponse.json({ error: 'Learner admission number was not found.' }, { status: 404 });

    const invoice = await resolveOrCreateCreditInvoice(supabase, school.id, learner.id);
    if (!invoice) return NextResponse.json({ error: 'No academic term is configured for this school yet.' }, { status: 404 });
    if (!requestedAmount && Math.floor(Number(invoice.balance)) < 1) {
      return NextResponse.json(
        { error: 'Current balance is Ksh 0. Enter the custom amount in KES you wish to prepay toward next term.' },
        { status: 400 },
      );
    }
    schoolId = school.id;
    invoiceId = invoice.id;
  } else if (parsed.data.audience === 'parent') {
    const portal = await getPortalUser('parent');
    if (!portal.authorized) return NextResponse.json({ error: portal.message }, { status: portal.status });
    const { data: learner } = await supabase
      .from('learners')
      .select('id, school_id')
      .eq('id', parsed.data.learnerId)
      .eq('guardian_user_id', portal.userId)
      .eq('status', 'active')
      .maybeSingle();
    if (!learner) return NextResponse.json({ error: 'This child is not linked to your parent account.' }, { status: 404 });

    const invoice = await resolveOrCreateCreditInvoice(supabase, learner.school_id, learner.id);
    if (!invoice) return NextResponse.json({ error: 'No academic term is configured for this school yet.' }, { status: 404 });
    if (!requestedAmount && Math.floor(Number(invoice.balance)) < 1) {
      return NextResponse.json(
        { error: 'Current balance is Ksh 0. Enter the custom amount in KES you wish to prepay toward next term.' },
        { status: 400 },
      );
    }
    schoolId = learner.school_id;
    invoiceId = invoice.id;
  } else {
    const staff = await getStaffContext(['admin', 'principal', 'bursar'], 'mpesa_reconciliation');
    if (staff.authorized === false) return NextResponse.json({ error: staff.message }, { status: staff.status });
    const { data: invoice } = await supabase
      .from('fee_invoices')
      .select('id, balance')
      .eq('school_id', staff.schoolId)
      .eq('id', parsed.data.invoiceId)
      .maybeSingle();
    if (!invoice) return NextResponse.json({ error: 'Invoice not found.' }, { status: 404 });
    if (!requestedAmount && Math.floor(Number(invoice.balance)) < 1) {
      return NextResponse.json({ error: 'Enter a custom KES amount to prepay on a settled invoice.' }, { status: 400 });
    }
    schoolId = staff.schoolId;
    invoiceId = invoice.id;
  }

  try {
    const workerResponse = await requestWorker('/internal/payments/stk-push', {
      schoolId,
      invoiceId,
      phone,
      ...(requestedAmount ? { amount: requestedAmount } : {}),
      requestIp: requestIpHash(request),
    });
    if (!workerResponse.ok) {
      const message =
        parsed.data.audience === 'public'
          ? 'Could not start the M-Pesa payment. Check the admission number, phone number, or amount.'
          : workerError(workerResponse.body);
      return NextResponse.json({ error: message }, { status: workerResponse.status });
    }
    return NextResponse.json({ status: 'pending', message: 'M-Pesa payment prompt sent.' }, { status: 202 });
  } catch {
    return NextResponse.json({ error: 'M-Pesa payments are temporarily unavailable.' }, { status: 503 });
  }
}
