import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getEffectiveSubscriptionStatus, normalizeKenyanPhone, TIER_PRICING_KES, type SubscriptionStatus, type SubscriptionTier } from '@somaa/shared';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';
import { getSchoolSeatSummary, MIN_BILLABLE_LEARNERS } from '../../../../lib/seat-capacity';
import { requestWorker, workerError } from '../../../../lib/worker-client';

const requestSchema = z.object({
  tier: z.enum(['starter', 'growth', 'enterprise']),
  phone: z.string().trim().min(8).max(24),
  learnerCount: z.coerce.number().int().min(MIN_BILLABLE_LEARNERS).max(100_000).optional(),
});

const trialSwitchSchema = z.object({
  tier: z.enum(['starter', 'growth', 'enterprise']),
});

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal', 'bursar'], null);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const [schoolResult, seatSummary, termResult, invoicesResult] = await Promise.all([
    supabase
      .from('schools')
      .select('name, slug, subscription_tier, subscription_status, trial_ends_at')
      .eq('id', staff.schoolId)
      .maybeSingle(),
    getSchoolSeatSummary(supabase, staff.schoolId),
    supabase
      .from('academic_terms')
      .select('id, academic_year, term_number, start_date, end_date')
      .eq('school_id', staff.schoolId)
      .eq('is_current', true)
      .order('academic_year', { ascending: false })
      .order('term_number', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('saas_invoices')
      .select('id, term_id, invoice_number, tier, learner_count, rate_per_learner, amount_kes, status, mpesa_receipt, paid_at, due_date, created_at, checkout_request_id')
      .eq('school_id', staff.schoolId)
      .order('created_at', { ascending: false })
      .limit(50),
  ]);
  const lookupError = schoolResult.error ?? termResult.error ?? invoicesResult.error;
  if (lookupError) {
    console.error('Subscription billing load failed:', lookupError.message);
    return NextResponse.json({ error: 'Could not load subscription billing.' }, { status: 500 });
  }
  if (!schoolResult.data) {
    return NextResponse.json({ error: 'Could not find this school account.' }, { status: 404 });
  }

  return NextResponse.json({
    school: schoolResult.data,
    activeLearnerCount: seatSummary.activeLearnerCount,
    minBillableLearners: MIN_BILLABLE_LEARNERS,
    seatSummary,
    currentTerm: termResult.data,
    rates: TIER_PRICING_KES,
    invoices: invoicesResult.data,
  }, { headers: { 'Cache-Control': 'no-store' } });
}



export async function PATCH(request: Request) {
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
  const parsed = trialSwitchSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Select a valid subscription plan.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: school, error: schoolError } = await supabase
    .from('schools')
    .select('id, created_at, subscription_status, trial_ends_at')
    .eq('id', staff.schoolId)
    .maybeSingle();

  if (schoolError || !school) {
    return NextResponse.json({ error: 'Could not load school subscription.' }, { status: 500 });
  }

  const effectiveStatus = getEffectiveSubscriptionStatus(
    school.subscription_status as SubscriptionStatus,
    school.trial_ends_at,
  );

  if (effectiveStatus !== 'trialing') {
    return NextResponse.json(
      { error: 'Free plan switching is available during your 1-month trial. Pay via M-Pesa below to activate or change a paid termly plan.' },
      { status: 409 },
    );
  }

  const createdMs = school.created_at ? Date.parse(school.created_at) : Date.now();
  const fullThirtyDayTrialEnd = new Date(
    (Number.isFinite(createdMs) ? createdMs : Date.now()) + 30 * 24 * 60 * 60 * 1000,
  ).toISOString();
  const currentTrialEndMs = school.trial_ends_at ? Date.parse(school.trial_ends_at) : 0;
  const nextTrialEndsAt =
    Number.isFinite(currentTrialEndMs) && currentTrialEndMs > Date.parse(fullThirtyDayTrialEnd)
      ? school.trial_ends_at
      : fullThirtyDayTrialEnd;

  const { error: updateError } = await supabase
    .from('schools')
    .update({ subscription_tier: parsed.data.tier, trial_ends_at: nextTrialEndsAt })
    .eq('id', staff.schoolId);

  if (updateError) {
    return NextResponse.json({ error: 'Could not switch your trial plan.' }, { status: 500 });
  }

  return NextResponse.json({ updated: true, tier: parsed.data.tier });
}

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'bursar'], null);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Subscription payment details are invalid.' },
      { status: 400 },
    );
  }
  const phone = normalizeKenyanPhone(parsed.data.phone);
  if (!phone) {
    return NextResponse.json({ error: 'Enter a valid Kenyan mobile number.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const [schoolResult, termResult, seatSummary] = await Promise.all([
    supabase
      .from('schools')
      .select('id, slug, is_active, subscription_tier')
      .eq('id', staff.schoolId)
      .maybeSingle(),
    supabase
      .from('academic_terms')
      .select('id, academic_year, term_number, end_date')
      .eq('school_id', staff.schoolId)
      .eq('is_current', true)
      .order('academic_year', { ascending: false })
      .order('term_number', { ascending: false })
      .limit(1)
      .maybeSingle(),
    getSchoolSeatSummary(supabase, staff.schoolId),
  ]);
  const lookupError = schoolResult.error ?? termResult.error;
  if (lookupError) {
    console.error('Subscription invoice calculation failed:', lookupError.message);
    return NextResponse.json({ error: 'Could not calculate the subscription invoice.' }, { status: 500 });
  }
  const school = schoolResult.data;
  const term = termResult.data;
  if (!school?.is_active) {
    return NextResponse.json({ error: 'This school account is inactive.' }, { status: 403 });
  }
  if (!term) {
    return NextResponse.json({ error: 'Set a current academic term before paying the subscription.' }, { status: 409 });
  }

  const tier: SubscriptionTier = parsed.data.tier;
  const isSamePlanTopUp =
    seatSummary.isTopUp && school.subscription_tier === tier;
  const defaultLearners = isSamePlanTopUp
    ? seatSummary.additionalLearnersToPay
    : seatSummary.billableLearners;
  const learnerCount = parsed.data.learnerCount
    ? Math.max(MIN_BILLABLE_LEARNERS, seatSummary.activeLearnerCount, parsed.data.learnerCount)
    : defaultLearners;

  if (learnerCount < 1) {
    return NextResponse.json(
      { error: `All ${seatSummary.activeLearnerCount} active learners are already covered under your paid seats for this term.` },
      { status: 409 },
    );
  }

  const { data: pendingInvoices, error: pendingInvoiceError } = await supabase
    .from('saas_invoices')
    .select('invoice_number')
    .eq('school_id', staff.schoolId)
    .eq('status', 'unpaid')
    .not('checkout_request_id', 'is', null)
    .limit(1);
  if (pendingInvoiceError) {
    console.error('Pending SaaS invoice lookup failed:', pendingInvoiceError.message);
    return NextResponse.json({ error: 'Could not check for a pending subscription payment.' }, { status: 500 });
  }
  if (pendingInvoices.length > 0) {
    return NextResponse.json({
      error: 'An M-Pesa payment prompt is already awaiting confirmation.',
      invoiceNumber: pendingInvoices[0].invoice_number,
    }, { status: 409 });
  }

  const rate = TIER_PRICING_KES[tier];
  const amount = learnerCount * rate;
  if (!Number.isSafeInteger(amount) || amount < 1) {
    return NextResponse.json({ error: 'The calculated subscription amount is invalid.' }, { status: 400 });
  }

  let invoice: { id: string; invoice_number: string; checkout_request_id: string | null } | null = null;
  const { data: existingInvoice, error: existingInvoiceError } = await supabase
    .from('saas_invoices')
    .select('id, invoice_number, checkout_request_id')
    .eq('school_id', staff.schoolId)
    .eq('term_id', term.id)
    .eq('tier', tier)
    .eq('status', 'unpaid')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existingInvoiceError) {
    console.error('Existing SaaS invoice lookup failed:', existingInvoiceError.message);
    return NextResponse.json({ error: 'Could not check for an existing subscription invoice.' }, { status: 500 });
  }
  invoice = existingInvoice;
  if (!invoice) {
    const prefix = isSamePlanTopUp ? 'TOPUP' : 'T';
    const invoiceNumber = `SOMAA-${school.slug.toUpperCase()}-${term.academic_year}${prefix}${term.term_number}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const { data: createdInvoice, error: createError } = await supabase
      .from('saas_invoices')
      .insert({
        school_id: staff.schoolId,
        term_id: term.id,
        invoice_number: invoiceNumber,
        tier,
        learner_count: learnerCount,
        rate_per_learner: rate,
        amount_kes: amount,
        due_date: term.end_date,
      })
      .select('id, invoice_number, checkout_request_id')
      .single();
    if (createError || !createdInvoice) {
      console.error('SaaS invoice creation failed:', createError?.message ?? 'invoice not returned');
      return NextResponse.json({ error: 'Could not create the subscription invoice.' }, { status: 500 });
    }
    invoice = createdInvoice;
  } else {
    const { error: refreshError } = await supabase
      .from('saas_invoices')
      .update({
        learner_count: learnerCount,
        rate_per_learner: rate,
        amount_kes: amount,
        due_date: term.end_date,
      })
      .eq('school_id', staff.schoolId)
      .eq('id', invoice.id)
      .eq('status', 'unpaid');
    if (refreshError) {
      console.error('SaaS invoice refresh failed:', refreshError.message);
      return NextResponse.json({ error: 'Could not refresh the subscription invoice.' }, { status: 500 });
    }
  }

  try {
    const workerResult = await requestWorker('/internal/subscriptions/stk-push', {
      schoolId: staff.schoolId,
      invoiceId: invoice.id,
      phone,
    });
    if (!workerResult.ok) {
      return NextResponse.json(
        { error: workerError(workerResult.body), invoiceNumber: invoice.invoice_number },
        { status: workerResult.status },
      );
    }
    return NextResponse.json({
      invoiceNumber: invoice.invoice_number,
      learnerCount,
      ratePerLearner: rate,
      amountKes: amount,
      message: isSamePlanTopUp
        ? 'M-Pesa top-up prompt sent for extra learner seats.'
        : 'M-Pesa subscription payment prompt sent.',
    }, { status: 202 });
  } catch (error: unknown) {
    console.error('Subscription STK request failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({
      error: 'Could not connect to Somaa payment services. The unpaid invoice is available for retry.',
      invoiceNumber: invoice.invoice_number,
    }, { status: 503 });
  }
}
