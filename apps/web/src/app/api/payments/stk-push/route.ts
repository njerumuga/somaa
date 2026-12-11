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

    const { data: term } = await supabase
      .from('academic_terms')
      .select('id')
      .eq('school_id', school.id)
      .eq('is_current', true)
      .order('academic_year', { ascending: false })
      .order('term_number', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!term) return NextResponse.json({ error: 'No active academic term invoice was found.' }, { status: 404 });

    const { data: invoice } = await supabase
      .from('fee_invoices')
      .select('id, balance')
      .eq('school_id', school.id)
      .eq('learner_id', learner.id)
      .eq('term_id', term.id)
      .gt('balance', 0)
      .maybeSingle();
    if (!invoice) return NextResponse.json({ error: 'This learner has no outstanding fee balance.' }, { status: 404 });
    if (requestedAmount && requestedAmount > Number(invoice.balance)) {
      return NextResponse.json(
        { error: `Amount exceeds the current fee balance of Ksh ${Number(invoice.balance).toLocaleString('en-KE')}.` },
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

    const { data: term } = await supabase
      .from('academic_terms')
      .select('id')
      .eq('school_id', learner.school_id)
      .eq('is_current', true)
      .order('academic_year', { ascending: false })
      .order('term_number', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!term) return NextResponse.json({ error: 'No active term invoice was found.' }, { status: 404 });

    const { data: invoice } = await supabase
      .from('fee_invoices')
      .select('id, balance')
      .eq('school_id', learner.school_id)
      .eq('learner_id', learner.id)
      .eq('term_id', term.id)
      .gt('balance', 0)
      .maybeSingle();
    if (!invoice) return NextResponse.json({ error: 'There is no outstanding fee balance for this term.' }, { status: 404 });
    if (requestedAmount && requestedAmount > Number(invoice.balance)) {
      return NextResponse.json(
        { error: `Amount exceeds the current fee balance of Ksh ${Number(invoice.balance).toLocaleString('en-KE')}.` },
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
      .gt('balance', 0)
      .maybeSingle();
    if (!invoice) return NextResponse.json({ error: 'Invoice not found or has no balance due.' }, { status: 404 });
    if (requestedAmount && requestedAmount > Number(invoice.balance)) {
      return NextResponse.json(
        { error: `Amount exceeds the current balance of Ksh ${Number(invoice.balance).toLocaleString('en-KE')}.` },
        { status: 400 },
      );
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
