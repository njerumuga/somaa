import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { normalizeKenyanPhone } from '@somaa/shared';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import {
  generateSixDigitOtp,
  hashOneTimeCode,
  hashTransportSessionToken,
} from '../../../../../lib/otp';
import { enforceRateLimit } from '../../../../../lib/redis';
import { requestWorker, workerError } from '../../../../../lib/worker-client';

const memoryRateBuckets = new Map<string, number[]>();

function enforceMemoryRateLimit(key: string, maxRequests: number, windowSeconds: number): boolean {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  for (const [entryKey, timestamps] of memoryRateBuckets) {
    const active = timestamps.filter((ts) => now - ts < windowMs);
    if (active.length) memoryRateBuckets.set(entryKey, active);
    else memoryRateBuckets.delete(entryKey);
  }
  const existing = memoryRateBuckets.get(key) ?? [];
  if (existing.length >= maxRequests) return false;
  existing.push(now);
  memoryRateBuckets.set(key, existing);
  return true;
}

async function checkRateLimit(key: string, maxRequests: number, windowSeconds: number): Promise<boolean> {
  if (process.env.REDIS_URL?.trim()) {
    return enforceRateLimit(key, maxRequests, windowSeconds);
  }
  return enforceMemoryRateLimit(key, maxRequests, windowSeconds);
}

const requestCodeSchema = z.object({
  action: z.literal('request-code'),
  phone: z.string().trim().min(8).max(24),
});

const verifyCodeSchema = z.object({
  action: z.literal('verify-code'),
  challengeId: z.string().uuid(),
  code: z.string().regex(/^\d{6}$/),
});

const pickupSchema = z.object({
  action: z.literal('create-pickup'),
  learnerId: z.string().uuid(),
  collectorName: z.string().trim().min(2).max(120),
  collectorPhone: z.string().trim().min(8).max(24),
});

const logoutSchema = z.object({ action: z.literal('logout') });

const requestSchema = z.discriminatedUnion('action', [
  requestCodeSchema,
  verifyCodeSchema,
  pickupSchema,
  logoutSchema,
]);

interface SchoolRow {
  id: string;
  name: string;
  slug: string;
  subscription_tier: string;
}

async function getEnterpriseSchool(tenant: string): Promise<SchoolRow | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from('schools')
    .select('id, name, slug, subscription_tier')
    .eq('slug', tenant)
    .eq('is_active', true)
    .maybeSingle();
  if (error) throw new Error(`Could not resolve school transport access: ${error.message}`);
  if (!data || data.subscription_tier !== 'enterprise') return null;
  return data as SchoolRow;
}

async function getGuardianSession(_request: Request, schoolId: string) {
  const token = (await cookies()).get('somaa_transport_session')?.value;
  if (!token) return null;
  const { data, error } = await createSupabaseAdminClient()
    .from('guardian_transport_sessions')
    .select('id, guardian_id')
    .eq('school_id', schoolId)
    .eq('token_hash', hashTransportSessionToken(token))
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error) throw new Error(`Could not validate guardian transport access: ${error.message}`);
  return data;
}

function rateLimitHash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

async function queueOtpSms(input: {
  schoolId: string;
  phone: string;
  purpose: 'transport_access' | 'gate_pickup';
  dedupeKey: string;
  message: string;
  otp: string;
}): Promise<{ deliveredViaWorker: boolean }> {
  const atApiKey = process.env.AT_API_KEY?.trim();
  const atUsername = process.env.AT_USERNAME?.trim();
  const atSenderId = process.env.AT_SENDER_ID?.trim();

  if (atApiKey && atUsername) {
    const endpoint =
      atUsername === 'sandbox'
        ? 'https://api.sandbox.africastalking.com/version1/messaging'
        : 'https://api.africastalking.com/version1/messaging';

    const params = new URLSearchParams({
      username: atUsername,
      to: input.phone,
      message: input.message,
    });
    if (atSenderId) params.set('from', atSenderId);

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        apiKey: atApiKey,
      },
      body: params.toString(),
    });

    const data = await response.json().catch(() => null);
    const recipientStatus = data?.SMSMessageData?.Recipients?.[0]?.status;
    if (response.ok && (!recipientStatus || ['Success', 'Sent', 'Queued'].includes(recipientStatus))) {
      return { deliveredViaWorker: true };
    }
    console.warn(
      `[Transport OTP AT fallback] ${data?.SMSMessageData?.Message ?? recipientStatus ?? `HTTP ${response.status}`}`,
    );
  }

  const hasWorker = Boolean(
    process.env.WORKER_INTERNAL_URL?.trim() && process.env.WORKER_INTERNAL_TOKEN?.trim(),
  );
  if (hasWorker) {
    try {
      const result = await requestWorker('/internal/sms/one-time', {
        schoolId: input.schoolId,
        recipientPhone: input.phone,
        purpose: input.purpose,
        dedupeKey: input.dedupeKey,
        message: input.message,
      });
      if (result.ok) return { deliveredViaWorker: true };
      console.warn(`[Transport OTP worker fallback] ${workerError(result.body)}`);
    } catch (err: unknown) {
      console.warn(`[Transport OTP worker fallback] ${err instanceof Error ? err.message : 'worker unreachable'}`);
    }
  }
  console.info(`[Transport OTP fallback] ${input.purpose} for ${input.phone}: ${input.otp}`);
  return { deliveredViaWorker: false };
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ tenant: string }> },
) {
  const { tenant } = await params;
  let school: SchoolRow | null;
  try {
    school = await getEnterpriseSchool(tenant);
  } catch (error: unknown) {
    console.error('Public transport school lookup failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Could not load live transport data.' }, { status: 500 });
  }
  if (!school) return NextResponse.json({ error: 'Live transport is unavailable for this school.' }, { status: 404 });

  try {
    const guardianSession = await getGuardianSession(_request, school.id);
    if (!guardianSession) return NextResponse.json({ error: 'Verify your guardian phone number to view live buses.' }, { status: 401 });

    const supabase = createSupabaseAdminClient();
    const [routesResult, learnersResult] = await Promise.all([
      supabase
        .from('bus_routes')
        .select('id, route_name, vehicle_reg, is_active_trip')
        .eq('school_id', school.id)
        .eq('is_active_trip', true)
        .order('route_name'),
      supabase
        .from('learners')
        .select('id, admission_number, first_name, last_name')
        .eq('school_id', school.id)
        .eq('guardian_id', guardianSession.guardian_id)
        .eq('status', 'active')
        .order('first_name')
        .limit(100),
    ]);
    if (routesResult.error || learnersResult.error) {
      throw new Error(routesResult.error?.message ?? learnersResult.error?.message);
    }

    const routeIds = routesResult.data.map((route) => route.id);
    const { data: locations, error: locationsError } = routeIds.length
      ? await supabase
          .from('bus_locations')
          .select('id, route_id, lat, lng, speed_kmh, recorded_at')
          .eq('school_id', school.id)
          .in('route_id', routeIds)
          .order('recorded_at', { ascending: false })
          .limit(Math.min(routeIds.length * 5, 500))
      : { data: [], error: null };
    if (locationsError) throw new Error(locationsError.message);

    const latest = new Map<string, (typeof locations)[number]>();
    for (const location of locations ?? []) {
      if (!latest.has(location.route_id)) latest.set(location.route_id, location);
    }
    return NextResponse.json({
      school: { name: school.name, slug: school.slug },
      routes: routesResult.data.map((route) => ({
        ...route,
        latestLocation: latest.get(route.id) ?? null,
      })),
      learners: learnersResult.data,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error: unknown) {
    console.error('Guardian live transport load failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Could not load live transport data.' }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ tenant: string }> },
) {
  const { tenant } = await params;
  let school: SchoolRow | null;
  try {
    school = await getEnterpriseSchool(tenant);
  } catch (error: unknown) {
    console.error('Public transport school lookup failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Could not process this request.' }, { status: 500 });
  }
  if (!school) return NextResponse.json({ error: 'This transport service is unavailable.' }, { status: 404 });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Transport request is invalid.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  if (parsed.data.action === 'logout') {
    let guardianSession;
    try {
      guardianSession = await getGuardianSession(request, school.id);
    } catch (error: unknown) {
      console.error('Guardian transport logout failed:', error instanceof Error ? error.message : 'unknown error');
      return NextResponse.json({ error: 'Could not end the guardian session.' }, { status: 500 });
    }
    if (guardianSession) {
      const { error } = await supabase
        .from('guardian_transport_sessions')
        .update({ revoked_at: new Date().toISOString() })
        .eq('school_id', school.id)
        .eq('id', guardianSession.id)
        .is('revoked_at', null);
      if (error) {
        console.error('Guardian transport session revocation failed:', error.message);
        return NextResponse.json({ error: 'Could not end the guardian session.' }, { status: 500 });
      }
    }
    const response = NextResponse.json({ signedOut: true });
    response.cookies.set('somaa_transport_session', '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: `/api/public/transport/${encodeURIComponent(tenant)}`,
      maxAge: 0,
    });
    return response;
  }

  if (parsed.data.action === 'request-code') {
    const phone = normalizeKenyanPhone(parsed.data.phone);
    if (!phone) return NextResponse.json({ error: 'Enter a valid Kenyan mobile number.' }, { status: 400 });

    let allowed: boolean;
    try {
      const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
      const [ipAllowed, phoneAllowed] = await Promise.all([
        checkRateLimit(`transport-otp:ip:${rateLimitHash(ip)}`, 10, 3600),
        checkRateLimit(`transport-otp:phone:${rateLimitHash(`${school.id}:${phone}`)}`, 5, 3600),
      ]);
      allowed = ipAllowed && phoneAllowed;
    } catch (error: unknown) {
      console.error('Transport OTP rate limit failed:', error instanceof Error ? error.message : 'unknown error');
      return NextResponse.json({ error: 'Transport sign-in is temporarily unavailable.' }, { status: 503 });
    }
    if (!allowed) {
      return NextResponse.json({ error: 'Too many code requests. Try again later.' }, { status: 429 });
    }

    const challengeId = randomUUID();
    const { data: guardian, error: guardianError } = await supabase
      .from('guardians')
      .select('id')
      .eq('school_id', school.id)
      .eq('phone_e164', phone)
      .maybeSingle();
    if (guardianError) {
      console.error('Transport guardian lookup failed:', guardianError.message);
      return NextResponse.json({ error: 'Could not request a verification code.' }, { status: 500 });
    }

    let previewOtp: string | undefined;
    if (guardian) {
      let otp: string;
      let otpHash: string;
      try {
        otp = generateSixDigitOtp();
        otpHash = hashOneTimeCode(school.id, 'transport', challengeId, otp);
      } catch (error: unknown) {
        console.error('Transport OTP configuration failed:', error instanceof Error ? error.message : 'unknown error');
        return NextResponse.json({ error: 'Transport sign-in is not configured.' }, { status: 503 });
      }

      const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
      const { error: insertError } = await supabase.from('guardian_transport_challenges').insert({
        id: challengeId,
        school_id: school.id,
        guardian_id: guardian.id,
        otp_hash: otpHash,
        expires_at: expiresAt,
      });
      if (insertError) {
        console.error('Transport OTP challenge creation failed:', insertError.message);
        return NextResponse.json({ error: 'Could not request a verification code.' }, { status: 500 });
      }

      try {
        const delivery = await queueOtpSms({
          schoolId: school.id,
          phone,
          purpose: 'transport_access',
          dedupeKey: `transport-access:${challengeId}`,
          message: `${school.name}: Your live transport verification code is ${otp}. It expires in 5 minutes. Do not share it.`,
          otp,
        });
        if (!delivery.deliveredViaWorker) {
          previewOtp = otp;
        }
      } catch (error: unknown) {
        await supabase
          .from('guardian_transport_challenges')
          .update({ expires_at: new Date().toISOString(), attempts_remaining: 0 })
          .eq('school_id', school.id)
          .eq('id', challengeId);
        console.error('Transport OTP SMS enqueue failed:', error instanceof Error ? error.message : 'unknown error');
        return NextResponse.json({ error: 'Could not send the verification code. Please try again.' }, { status: 503 });
      }
    }

    return NextResponse.json({
      challengeId,
      message: 'If this number is registered with the school, a verification code has been sent.',
      ...(previewOtp ? { previewOtp } : {}),
    }, { status: 202 });
  }

  if (parsed.data.action === 'verify-code') {
    const token = randomBytes(32).toString('base64url');
    try {
      const otpHash = hashOneTimeCode(school.id, 'transport', parsed.data.challengeId, parsed.data.code);
      const tokenHash = hashTransportSessionToken(token);
      const { data, error } = await supabase.rpc('consume_guardian_transport_challenge', {
        p_school_id: school.id,
        p_challenge_id: parsed.data.challengeId,
        p_otp_hash: otpHash,
        p_token_hash: tokenHash,
        p_session_expires_at: new Date(Date.now() + 12 * 60 * 60_000).toISOString(),
      });
      if (error) {
        console.error('Transport OTP verification failed:', error.message);
        return NextResponse.json({ error: 'Could not verify this code.' }, { status: 500 });
      }
      if (!data) return NextResponse.json({ error: 'The code is incorrect or expired.' }, { status: 400 });
      const response = NextResponse.json({ verified: true });
      response.cookies.set('somaa_transport_session', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: `/api/public/transport/${encodeURIComponent(tenant)}`,
        maxAge: 12 * 60 * 60,
      });
      return response;
    } catch (error: unknown) {
      console.error('Transport OTP configuration failed:', error instanceof Error ? error.message : 'unknown error');
      return NextResponse.json({ error: 'Transport sign-in is not configured.' }, { status: 503 });
    }
  }

  let guardianSession;
  try {
    guardianSession = await getGuardianSession(request, school.id);
  } catch (error: unknown) {
    console.error('Guardian session lookup failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Could not validate guardian access.' }, { status: 500 });
  }
  if (!guardianSession) return NextResponse.json({ error: 'Verify your guardian phone number first.' }, { status: 401 });

  const collectorPhone = normalizeKenyanPhone(parsed.data.collectorPhone);
  if (!collectorPhone) return NextResponse.json({ error: 'Enter a valid Kenyan collector phone number.' }, { status: 400 });
  const { data: learner, error: learnerError } = await supabase
    .from('learners')
    .select('id, admission_number, first_name, last_name, guardian_id')
    .eq('school_id', school.id)
    .eq('id', parsed.data.learnerId)
    .eq('guardian_id', guardianSession.guardian_id)
    .eq('status', 'active')
    .maybeSingle();
  if (learnerError) {
    console.error('Pickup learner validation failed:', learnerError.message);
    return NextResponse.json({ error: 'Could not verify the learner.' }, { status: 500 });
  }
  if (!learner) return NextResponse.json({ error: 'Choose one of your active learners.' }, { status: 400 });

  let pickupAllowed: boolean;
  try {
    pickupAllowed = await checkRateLimit(
      `gate-pickup:guardian:${rateLimitHash(`${school.id}:${guardianSession.guardian_id}`)}`,
      5,
      3600,
    );
  } catch (error: unknown) {
    console.error('Pickup OTP rate limit failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Pickup code generation is temporarily unavailable.' }, { status: 503 });
  }
  if (!pickupAllowed) {
    return NextResponse.json({ error: 'Too many pickup codes were requested. Try again later.' }, { status: 429 });
  }

  const { data: guardian, error: guardianError } = await supabase
    .from('guardians')
    .select('phone_e164')
    .eq('school_id', school.id)
    .eq('id', guardianSession.guardian_id)
    .single();
  if (guardianError) {
    console.error('Pickup guardian lookup failed:', guardianError.message);
    return NextResponse.json({ error: 'Could not verify guardian contact details.' }, { status: 500 });
  }

  const pickupId = randomUUID();
  let otp: string;
  let otpHash: string;
  try {
    otp = generateSixDigitOtp();
    otpHash = hashOneTimeCode(school.id, 'pickup', learner.id, otp);
  } catch (error: unknown) {
    console.error('Gate OTP configuration failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Pickup codes are not configured.' }, { status: 503 });
  }
  const now = new Date().toISOString();
  const { error: expireError } = await supabase
    .from('gate_pickups')
    .update({ expires_at: now, attempts_remaining: 0 })
    .eq('school_id', school.id)
    .eq('learner_id', learner.id)
    .is('verified_at', null)
    .gt('expires_at', now);
  if (expireError) {
    console.error('Previous pickup code expiry failed:', expireError.message);
    return NextResponse.json({ error: 'Could not replace the previous pickup code.' }, { status: 500 });
  }
  const { error: insertError } = await supabase.from('gate_pickups').insert({
    id: pickupId,
    school_id: school.id,
    learner_id: learner.id,
    guardian_id: guardianSession.guardian_id,
    otp_hash: otpHash,
    collector_name: parsed.data.collectorName,
    collector_phone: collectorPhone,
    expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
  });
  if (insertError) {
    console.error('Pickup code creation failed:', insertError.message);
    return NextResponse.json({ error: 'Could not create a pickup code.' }, { status: 500 });
  }
  const recipientPhone = normalizeKenyanPhone(guardian.phone_e164);
  if (!recipientPhone) {
    await supabase.from('gate_pickups').update({ expires_at: now, attempts_remaining: 0 }).eq('id', pickupId).eq('school_id', school.id);
    return NextResponse.json({ error: 'The registered guardian phone number is invalid.' }, { status: 400 });
  }
  let previewPickupOtp: string | undefined;
  try {
    const delivery = await queueOtpSms({
      schoolId: school.id,
      phone: recipientPhone,
      purpose: 'gate_pickup',
      dedupeKey: `gate-pickup:${pickupId}`,
      message: `${school.name}: Pickup code ${otp} for ${learner.first_name} ${learner.last_name}. Collector: ${parsed.data.collectorName}. Expires in 15 minutes. Do not share except at the school gate.`,
      otp,
    });
    if (!delivery.deliveredViaWorker) {
      previewPickupOtp = otp;
    }
  } catch (error: unknown) {
    await supabase.from('gate_pickups').update({ expires_at: now, attempts_remaining: 0 }).eq('id', pickupId).eq('school_id', school.id);
    console.error('Pickup code SMS enqueue failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Could not send the pickup code. Please try again.' }, { status: 503 });
  }
  return NextResponse.json({
    created: true,
    learnerName: `${learner.first_name} ${learner.last_name}`,
    expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    ...(previewPickupOtp ? { previewOtp: previewPickupOtp } : {}),
  }, { status: 201 });
}