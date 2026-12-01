import { NextResponse } from 'next/server';
import {
  canAccessFeature,
  getEffectiveSubscriptionStatus,
  normalizeKenyanPhone,
} from '@somaa/shared';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';
import { requestIpHash } from '../../../../lib/request-ip';
import { requestWorker, workerError } from '../../../../lib/worker-client';

const requestSchema = z.discriminatedUnion('audience', [
  z.object({
    audience: z.literal('public'),
    schoolSlug: z.string().trim().min(1).max(63),
    admissionNumber: z.string().trim().min(1).max(64),
    phone: z.string().trim().min(8).max(24),
  }),
  z.object({
    audience: z.literal('staff'),
    invoiceId: z.string().uuid(),
    phone: z.string().trim().min(8).max(24),
  }),
]);

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Enter the payment details and a valid phone number.' }, { status: 400 });
  }
  const phone = normalizeKenyanPhone(parsed.data.phone);
  if (!phone) {
    return NextResponse.json({ error: 'Enter a valid Kenyan mobile number.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  let schoolId: string;
  let invoiceId: string;

  if (parsed.data.audience === 'public') {
    const { data: school, error: schoolError } = await supabase
      .from('schools')
      .select('id, is_active, subscription_tier, subscription_status, trial_ends_at')
      .eq('slug', parsed.data.schoolSlug.toLowerCase())
      .eq('is_active', true)
      .maybeSingle();
    if (schoolError) {
      console.error('Public fee payment school lookup failed:', schoolError.message);
      return NextResponse.json({ error: 'M-Pesa payments are temporarily unavailable.' }, { status: 503 });
    }
    if (!school) return NextResponse.json({ error: 'Unable to start a payment for these details.' }, { status: 404 });
    const subscriptionStatus = getEffectiveSubscriptionStatus(
      school.subscription_status,
      school.trial_ends_at,
    );
    if (!canAccessFeature(school.subscription_tier, subscriptionStatus, 'mpesa_reconciliation')) {
      return NextResponse.json({ error: 'This school does not have an active Growth or Enterprise subscription.' }, { status: 403 });
    }

    const { data: learner, error: learnerError } = await supabase
      .from('learners')
      .select('id')
      .eq('school_id', school.id)
      .eq('admission_number', parsed.data.admissionNumber)
      .eq('status', 'active')
      .maybeSingle();
    if (learnerError) {
      console.error('Public fee payment learner lookup failed:', learnerError.message);
      return NextResponse.json({ error: 'M-Pesa payments are temporarily unavailable.' }, { status: 503 });
    }
    if (!learner) return NextResponse.json({ error: 'Unable to start a payment for these details.' }, { status: 404 });

    const { data: term, error: termError } = await supabase
      .from('academic_terms')
      .select('id')
      .eq('school_id', school.id)
      .eq('is_current', true)
      .order('academic_year', { ascending: false })
      .order('term_number', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (termError) {
      console.error('Public fee payment term lookup failed:', termError.message);
      return NextResponse.json({ error: 'M-Pesa payments are temporarily unavailable.' }, { status: 503 });
    }
    if (!term) return NextResponse.json({ error: 'Unable to start a payment for these details.' }, { status: 404 });

    const { data: invoice, error: invoiceError } = await supabase
      .from('fee_invoices')
      .select('id')
      .eq('school_id', school.id)
      .eq('learner_id', learner.id)
      .eq('term_id', term.id)
      .gt('balance', 0)
      .maybeSingle();
    if (invoiceError) {
      console.error('Public fee payment invoice lookup failed:', invoiceError.message);
      return NextResponse.json({ error: 'M-Pesa payments are temporarily unavailable.' }, { status: 503 });
    }
    if (!invoice) return NextResponse.json({ error: 'Unable to start a payment for these details.' }, { status: 404 });

    schoolId = school.id;
    invoiceId = invoice.id;
  } else {
    const staff = await getStaffContext(
      ['admin', 'principal', 'bursar'],
      'mpesa_reconciliation',
    );
    if (staff.authorized === false) {
      return NextResponse.json({ error: staff.message }, { status: staff.status });
    }
    const { data: invoice, error: invoiceError } = await supabase
      .from('fee_invoices')
      .select('id')
      .eq('school_id', staff.schoolId)
      .eq('id', parsed.data.invoiceId)
      .gt('balance', 0)
      .maybeSingle();
    if (invoiceError) {
      console.error('Staff STK invoice lookup failed:', invoiceError.message);
      return NextResponse.json({ error: 'Could not load this invoice.' }, { status: 500 });
    }
    if (!invoice) return NextResponse.json({ error: 'Invoice not found or has no balance due.' }, { status: 404 });
    schoolId = staff.schoolId;
    invoiceId = invoice.id;
  }

  try {
    const workerResponse = await requestWorker('/internal/payments/stk-push', {
      schoolId,
      invoiceId,
      phone,
      requestIp: requestIpHash(request),
    });
    if (!workerResponse.ok) {
      const message =
        parsed.data.audience === 'public'
          ? 'Could not start the M-Pesa payment. Check the phone number or contact the school office.'
          : workerError(workerResponse.body);
      return NextResponse.json({ error: message }, { status: workerResponse.status });
    }
    return NextResponse.json({ status: 'pending', message: 'M-Pesa payment prompt sent.' }, { status: 202 });
  } catch (error: unknown) {
    console.error('STK worker request failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'M-Pesa payments are temporarily unavailable.' }, { status: 503 });
  }
}
