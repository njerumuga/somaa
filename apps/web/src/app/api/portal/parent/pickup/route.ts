import { createHash, randomUUID } from 'node:crypto';
import { normalizeKenyanPhone } from '@somaa/shared';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getPortalUser } from '../../../../../lib/portal-auth';
import { enforceRateLimit } from '../../../../../lib/redis';
import { generateSixDigitOtp, hashOneTimeCode } from '../../../../../lib/otp';
import { deliverOneTimeCode } from '../../../../../lib/otp-delivery';

const pickupSchema = z.object({
  learnerId: z.string().uuid(),
  collectorName: z.string().trim().min(2).max(120),
  collectorPhone: z.string().trim().min(8).max(24),
});

export async function POST(request: Request) {
  const portal = await getPortalUser('parent');
  if (!portal.authorized) {
    return NextResponse.json({ error: portal.message }, { status: portal.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = pickupSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Pickup request is invalid.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: learner, error: learnerError } = await supabase
    .from('learners')
    .select('id, school_id, admission_number, first_name, last_name, guardian_id')
    .eq('id', parsed.data.learnerId)
    .eq('guardian_user_id', portal.userId)
    .eq('status', 'active')
    .maybeSingle();
  if (learnerError) {
    console.error('Parent pickup learner validation failed:', learnerError.message);
    return NextResponse.json({ error: 'Could not verify this child.' }, { status: 500 });
  }
  if (!learner?.guardian_id) {
    return NextResponse.json({ error: 'A registered guardian contact is required to issue a pickup code.' }, { status: 400 });
  }

  const [{ data: school, error: schoolError }, { data: guardian, error: guardianError }] = await Promise.all([
    supabase.from('schools').select('name, subscription_tier').eq('id', learner.school_id).single(),
    supabase.from('guardians').select('phone_e164').eq('school_id', learner.school_id).eq('id', learner.guardian_id).single(),
  ]);
  if (schoolError || guardianError) {
    console.error('Parent pickup details lookup failed:', schoolError?.message ?? guardianError?.message);
    return NextResponse.json({ error: 'Could not load pickup settings.' }, { status: 500 });
  }
  if (school.subscription_tier !== 'enterprise') {
    return NextResponse.json({ error: 'Pickup code requests are available on the Enterprise plan.' }, { status: 403 });
  }

  const collectorPhone = normalizeKenyanPhone(parsed.data.collectorPhone);
  const recipientPhone = normalizeKenyanPhone(guardian.phone_e164);
  if (!collectorPhone || !recipientPhone) {
    return NextResponse.json({ error: 'Enter valid Kenyan phone numbers for the collector and registered guardian.' }, { status: 400 });
  }

  let allowed: boolean;
  try {
    const key = createHash('sha256')
      .update(`${learner.school_id}:${learner.id}:${portal.userId}`)
      .digest('hex');
    allowed = await enforceRateLimit(`portal-pickup:${key}`, 5, 3600);
  } catch (error: unknown) {
    console.error('Parent pickup rate limit failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Pickup code generation is temporarily unavailable.' }, { status: 503 });
  }
  if (!allowed) return NextResponse.json({ error: 'Too many pickup codes were requested. Try again later.' }, { status: 429 });

  const pickupId = randomUUID();
  let otp: string;
  let otpHash: string;
  try {
    otp = generateSixDigitOtp();
    otpHash = hashOneTimeCode(learner.school_id, 'pickup', learner.id, otp);
  } catch (error: unknown) {
    console.error('Parent pickup code configuration failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Pickup codes are not configured.' }, { status: 503 });
  }

  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  const { error: expireError } = await supabase
    .from('gate_pickups')
    .update({ expires_at: now, attempts_remaining: 0 })
    .eq('school_id', learner.school_id)
    .eq('learner_id', learner.id)
    .is('verified_at', null)
    .gt('expires_at', now);
  if (expireError) {
    console.error('Parent pickup previous code expiry failed:', expireError.message);
    return NextResponse.json({ error: 'Could not replace the previous pickup code.' }, { status: 500 });
  }

  const { error: insertError } = await supabase.from('gate_pickups').insert({
    id: pickupId,
    school_id: learner.school_id,
    learner_id: learner.id,
    guardian_id: learner.guardian_id,
    otp_hash: otpHash,
    collector_name: parsed.data.collectorName,
    collector_phone: collectorPhone,
    expires_at: expiresAt,
  });
  if (insertError) {
    console.error('Parent pickup code creation failed:', insertError.message);
    return NextResponse.json({ error: 'Could not create a pickup code.' }, { status: 500 });
  }

  let previewPickupOtp: string | undefined;
  let pickupChannel: 'whatsapp' | 'sms' | 'preview' = 'preview';
  try {
    const delivery = await deliverOneTimeCode({
      schoolId: learner.school_id,
      phone: recipientPhone,
      purpose: 'gate_pickup',
      dedupeKey: `gate-pickup:${pickupId}`,
      message: `${school.name}: Pickup code ${otp} for ${learner.first_name} ${learner.last_name}. Collector: ${parsed.data.collectorName}. Expires in 15 minutes. Do not share except at the school gate.`,
      otp,
    });
    pickupChannel = delivery.channel;
    if (!delivery.delivered) {
      previewPickupOtp = otp;
    }
  } catch (error: unknown) {
    await supabase.from('gate_pickups')
      .update({ expires_at: now, attempts_remaining: 0 })
      .eq('id', pickupId)
      .eq('school_id', learner.school_id);
    console.error('Parent pickup OTP delivery failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Could not send the pickup code. Please try again.' }, { status: 503 });
  }

  return NextResponse.json({
    sent: true,
    channel: pickupChannel,
    pickupCode: otp,
    learnerName: `${learner.first_name} ${learner.last_name}`,
    admissionNumber: learner.admission_number,
    collectorName: parsed.data.collectorName,
    collectorPhone,
    expiresAt,
    ...(previewPickupOtp ? { previewOtp: previewPickupOtp } : {}),
  }, { status: 201 });
}
