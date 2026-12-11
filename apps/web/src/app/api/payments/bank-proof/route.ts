import { NextResponse } from 'next/server';
import { normalizeKenyanPhone } from '@somaa/shared';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getPortalUser } from '../../../../lib/portal-auth';

const schema = z.discriminatedUnion('audience', [
  z.object({
    audience: z.literal('public'),
    schoolSlug: z.string().trim().min(1).max(63),
    admissionNumber: z.string().trim().min(1).max(64),
    amount: z.coerce.number().int('Enter a whole-KES amount.').min(1).max(2500000),
    reference: z.string().trim().min(3, 'Enter the bank or M-Pesa transaction reference.').max(64),
    payerName: z.string().trim().min(2, 'Enter the payer name.').max(120),
    payerPhone: z.string().trim().max(24).optional().default(''),
  }),
  z.object({
    audience: z.literal('parent'),
    learnerId: z.string().uuid(),
    amount: z.coerce.number().int('Enter a whole-KES amount.').min(1).max(2500000),
    reference: z.string().trim().min(3, 'Enter the bank or M-Pesa transaction reference.').max(64),
    payerName: z.string().trim().min(2, 'Enter the payer name.').max(120),
    payerPhone: z.string().trim().max(24).optional().default(''),
  }),
]);

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Enter valid bank payment receipt details.' },
      { status: 400 },
    );
  }

  const supabase = createSupabaseAdminClient();
  let schoolId: string;
  let learnerId: string;
  let admissionNumber: string;

  if (parsed.data.audience === 'public') {
    const { data: school } = await supabase
      .from('schools')
      .select('id')
      .eq('slug', parsed.data.schoolSlug.toLowerCase())
      .eq('is_active', true)
      .maybeSingle();
    if (!school) return NextResponse.json({ error: 'School not found.' }, { status: 404 });

    const { data: learner } = await supabase
      .from('learners')
      .select('id, admission_number')
      .eq('school_id', school.id)
      .eq('admission_number', parsed.data.admissionNumber)
      .eq('status', 'active')
      .maybeSingle();
    if (!learner) return NextResponse.json({ error: 'Learner admission number was not found.' }, { status: 404 });

    schoolId = school.id;
    learnerId = learner.id;
    admissionNumber = learner.admission_number;
  } else {
    const portal = await getPortalUser('parent');
    if (!portal.authorized) return NextResponse.json({ error: portal.message }, { status: portal.status });

    const { data: learner } = await supabase
      .from('learners')
      .select('id, school_id, admission_number')
      .eq('id', parsed.data.learnerId)
      .eq('guardian_user_id', portal.userId)
      .eq('status', 'active')
      .maybeSingle();
    if (!learner) return NextResponse.json({ error: 'This child is not linked to your parent account.' }, { status: 404 });

    schoolId = learner.school_id;
    learnerId = learner.id;
    admissionNumber = learner.admission_number;
  }

  const cleanRef = parsed.data.reference.trim().toUpperCase();
  const normalizedPhone = parsed.data.payerPhone ? normalizeKenyanPhone(parsed.data.payerPhone) : null;

  const { data: existing } = await supabase
    .from('fee_payments')
    .select('id')
    .eq('school_id', schoolId)
    .eq('trans_id', cleanRef)
    .maybeSingle();
  if (existing) {
    return NextResponse.json(
      { error: `Reference ${cleanRef} has already been submitted or recorded.` },
      { status: 409 },
    );
  }

  const { error: insertError } = await supabase.from('fee_payments').insert({
    school_id: schoolId,
    learner_id: learnerId,
    invoice_id: null,
    trans_id: cleanRef,
    payment_channel: 'bank',
    amount: parsed.data.amount,
    payer_phone: normalizedPhone,
    payer_name: parsed.data.payerName.trim(),
    account_reference: admissionNumber,
    reconciled: false,
    paid_at: new Date().toISOString(),
  });

  if (insertError) {
    console.error('Bank proof submission failed:', insertError.message);
    return NextResponse.json({ error: 'Could not submit bank receipt. Please try again.' }, { status: 500 });
  }

  return NextResponse.json(
    { status: 'submitted', message: `Receipt ${cleanRef} submitted for bursar verification.` },
    { status: 201 },
  );
}
