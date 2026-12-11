import { createHash, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { normalizeKenyanPhone } from '@somaa/shared';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';
import { generateSixDigitOtp, hashOneTimeCode } from '../../../../lib/otp';
import { enforceRateLimit } from '../../../../lib/redis';
import { deliverOneTimeCode } from '../../../../lib/otp-delivery';

const requestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('generate'),
    learnerId: z.string().uuid(),
    collectorName: z.string().trim().min(2).max(120),
    collectorPhone: z.string().trim().min(8).max(24),
  }),
  z.object({
    action: z.literal('verify'),
    admissionNumber: z.string().trim().min(1).max(64),
    code: z.string().regex(/^\d{6}$/),
  }),
]);

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal', 'gate'], 'gate_pickup');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }
  const supabase = createSupabaseAdminClient();
  const [{ data: school, error: schoolError }, learnersResult, pickupsResult] = await Promise.all([
    supabase.from('schools').select('name, subscription_tier').eq('id', staff.schoolId).single(),
    supabase
      .from('learners')
      .select('id, admission_number, first_name, last_name')
      .eq('school_id', staff.schoolId)
      .eq('status', 'active')
      .order('admission_number')
      .range(0, 4999),
    supabase
      .from('gate_pickups')
      .select('id, learner_id, collector_name, collector_phone, expires_at, verified_at, created_at')
      .eq('school_id', staff.schoolId)
      .order('created_at', { ascending: false })
      .limit(100),
  ]);
  if (schoolError || learnersResult.error || pickupsResult.error) {
    console.error('Gate workspace load failed:', schoolError?.message ?? learnersResult.error?.message ?? pickupsResult.error?.message);
    return NextResponse.json({ error: 'Could not load gate records.' }, { status: 500 });
  }
  if (school.subscription_tier !== 'enterprise') {
    return NextResponse.json({ error: 'Pickup verification is available on the Enterprise plan.' }, { status: 403 });
  }

  const learnerById = new Map(learnersResult.data.map((learner) => [learner.id, learner] as const));
  return NextResponse.json({
    school: school.name,
    role: staff.role,
    learners: learnersResult.data,
    pickups: pickupsResult.data.map((pickup) => ({
      ...pickup,
      learner: learnerById.get(pickup.learner_id) ?? null,
    })),
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'gate'], 'gate_pickup');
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
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Gate request is invalid.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: school, error: schoolError } = await supabase
    .from('schools')
    .select('name, subscription_tier')
    .eq('id', staff.schoolId)
    .single();
  if (schoolError) {
    console.error('Gate school lookup failed:', schoolError.message);
    return NextResponse.json({ error: 'Could not verify gate access.' }, { status: 500 });
  }
  if (school.subscription_tier !== 'enterprise') {
    return NextResponse.json({ error: 'Pickup verification is available on the Enterprise plan.' }, { status: 403 });
  }

  if (parsed.data.action === 'generate') {
    if (!['admin', 'principal'].includes(staff.role)) {
      return NextResponse.json({ error: 'Only school administrators can issue a pickup code from the gate desk.' }, { status: 403 });
    }
    const collectorPhone = normalizeKenyanPhone(parsed.data.collectorPhone);
    if (!collectorPhone) return NextResponse.json({ error: 'Enter a valid Kenyan collector phone number.' }, { status: 400 });
    const { data: learner, error: learnerError } = await supabase
      .from('learners')
      .select('id, first_name, last_name, guardian_id')
      .eq('school_id', staff.schoolId)
      .eq('id', parsed.data.learnerId)
      .eq('status', 'active')
      .maybeSingle();
    if (learnerError) {
      console.error('Gate learner validation failed:', learnerError.message);
      return NextResponse.json({ error: 'Could not verify this learner.' }, { status: 500 });
    }
    if (!learner?.guardian_id) {
      return NextResponse.json({ error: 'A guardian must be registered before a pickup code can be issued.' }, { status: 400 });
    }
    const { data: guardian, error: guardianError } = await supabase
      .from('guardians')
      .select('phone_e164')
      .eq('school_id', staff.schoolId)
      .eq('id', learner.guardian_id)
      .single();
    if (guardianError) {
      console.error('Gate guardian lookup failed:', guardianError.message);
      return NextResponse.json({ error: 'Could not load the registered guardian contact.' }, { status: 500 });
    }
    const recipientPhone = normalizeKenyanPhone(guardian.phone_e164);
    if (!recipientPhone) return NextResponse.json({ error: 'The guardian phone number is invalid.' }, { status: 400 });

    const pickupId = randomUUID();
    let otp: string;
    let otpHash: string;
    try {
      otp = generateSixDigitOtp();
      otpHash = hashOneTimeCode(staff.schoolId, 'pickup', learner.id, otp);
    } catch (error: unknown) {
      console.error('Gate OTP configuration failed:', error instanceof Error ? error.message : 'unknown error');
      return NextResponse.json({ error: 'Pickup codes are not configured.' }, { status: 503 });
    }
    const now = new Date().toISOString();
    const { error: expireError } = await supabase
      .from('gate_pickups')
      .update({ expires_at: now, attempts_remaining: 0 })
      .eq('school_id', staff.schoolId)
      .eq('learner_id', learner.id)
      .is('verified_at', null)
      .gt('expires_at', now);
    if (expireError) {
      console.error('Previous pickup code expiry failed:', expireError.message);
      return NextResponse.json({ error: 'Could not replace the previous pickup code.' }, { status: 500 });
    }
    const { error: insertError } = await supabase.from('gate_pickups').insert({
      id: pickupId,
      school_id: staff.schoolId,
      learner_id: learner.id,
      guardian_id: learner.guardian_id,
      otp_hash: otpHash,
      collector_name: parsed.data.collectorName,
      collector_phone: collectorPhone,
      expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    });
    if (insertError) {
      console.error('Gate pickup code creation failed:', insertError.message);
      return NextResponse.json({ error: 'Could not create a pickup code.' }, { status: 500 });
    }

    let previewOtp: string | undefined;
    let channel: 'whatsapp' | 'sms' | 'preview' = 'preview';
    try {
      const delivery = await deliverOneTimeCode({
        schoolId: staff.schoolId,
        phone: recipientPhone,
        purpose: 'gate_pickup',
        dedupeKey: `gate-pickup:${pickupId}`,
        message: `${school.name}: Pickup code ${otp} for ${learner.first_name} ${learner.last_name}. Collector: ${parsed.data.collectorName}. Expires in 15 minutes. Do not share except at the school gate.`,
        otp,
      });
      channel = delivery.channel;
      if (!delivery.delivered) {
        previewOtp = otp;
      }
    } catch (error: unknown) {
      await supabase.from('gate_pickups').update({ expires_at: now, attempts_remaining: 0 }).eq('id', pickupId).eq('school_id', staff.schoolId);
      console.error('Gate pickup OTP delivery failed:', error instanceof Error ? error.message : 'unknown error');
      return NextResponse.json({ error: 'Could not send the pickup code. Please try again.' }, { status: 503 });
    }
    return NextResponse.json({ created: true, channel, ...(previewOtp ? { previewOtp } : {}) }, { status: 201 });
  }

  let allowed: boolean;
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const key = createHash('sha256').update(`${staff.schoolId}:${ip}`).digest('hex');
    allowed = await enforceRateLimit(`gate-verify:${key}`, 30, 60);
  } catch (error: unknown) {
    console.error('Gate verification rate limit failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Gate verification is temporarily unavailable.' }, { status: 503 });
  }
  if (!allowed) return NextResponse.json({ error: 'Too many verification attempts. Wait a minute and try again.' }, { status: 429 });

  const admissionNumber = parsed.data.admissionNumber.trim().toUpperCase();
  const { data: learner, error: learnerError } = await supabase
    .from('learners')
    .select('id')
    .eq('school_id', staff.schoolId)
    .eq('admission_number', admissionNumber)
    .eq('status', 'active')
    .maybeSingle();
  if (learnerError) {
    console.error('Gate learner lookup failed:', learnerError.message);
    return NextResponse.json({ error: 'Could not verify the pickup.' }, { status: 500 });
  }
  if (!learner) return NextResponse.json({ error: 'Admission number or code is invalid, expired, or already used.' }, { status: 400 });

  let otpHash: string;
  try {
    otpHash = hashOneTimeCode(staff.schoolId, 'pickup', learner.id, parsed.data.code);
  } catch (error: unknown) {
    console.error('Gate OTP configuration failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Pickup codes are not configured.' }, { status: 503 });
  }
  const { data, error } = await supabase.rpc('verify_gate_pickup', {
    p_school_id: staff.schoolId,
    p_admission_number: admissionNumber,
    p_otp_hash: otpHash,
    p_guard_id: staff.userId,
  });
  if (error) {
    console.error('Gate pickup verification RPC failed:', error.message);
    return NextResponse.json({ error: 'Could not verify this pickup.' }, { status: 500 });
  }
  if (!data?.verified) {
    return NextResponse.json({ error: 'Admission number or code is invalid, expired, or already used.' }, { status: 400 });
  }
  return NextResponse.json({ verified: true, pickup: data });
}
