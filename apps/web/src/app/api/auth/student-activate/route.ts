import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { User } from '@supabase/supabase-js';
import { z } from 'zod';
import { isValidSchoolSlug, normalizeKenyanPhone } from '@somaa/shared';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { requestIpHash } from '../../../../lib/request-ip';
import { normalizeStudentAdmissionNumber, studentPortalAlias } from '../../../../lib/student-account';

interface RateLimitBucket {
  count: number;
  expiresAt: number;
}

const rateLimitBuckets = new Map<string, RateLimitBucket>();
const RATE_LIMIT_MAX_KEYS = 20_000;
const RATE_LIMIT_WINDOW_SECONDS = 3600;
const rateLimitScript = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  return count
`;
let rateLimitCalls = 0;
let warnedRateLimitFallback = false;

const activationSchema = z.object({
  school_slug: z.string().trim().toLowerCase().refine(isValidSchoolSlug),
  admission_number: z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9/-]+$/),
  guardian_phone: z.string().trim().max(40).optional().default(''),
  date_of_birth: z.string().trim().optional().default(''),
  password: z.string().min(6).max(128),
}).refine(
  (input) => Boolean(input.guardian_phone || input.date_of_birth),
  { path: ['guardian_phone'], message: 'Enter the registered guardian phone or the learner’s date of birth.' },
);

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function memoryRateLimit(key: string, limit: number): boolean {
  const now = Date.now();
  const bucket = rateLimitBuckets.get(key);
  const count = !bucket || bucket.expiresAt <= now ? 1 : bucket.count + 1;
  rateLimitBuckets.set(key, {
    count,
    expiresAt: bucket && bucket.expiresAt > now
      ? bucket.expiresAt
      : now + RATE_LIMIT_WINDOW_SECONDS * 1000,
  });

  rateLimitCalls += 1;
  if (rateLimitCalls % 128 === 0 || rateLimitBuckets.size > RATE_LIMIT_MAX_KEYS) {
    for (const [bucketKey, value] of rateLimitBuckets) {
      if (value.expiresAt <= now) rateLimitBuckets.delete(bucketKey);
    }
    while (rateLimitBuckets.size > RATE_LIMIT_MAX_KEYS) {
      const oldest = rateLimitBuckets.keys().next().value;
      if (!oldest) break;
      rateLimitBuckets.delete(oldest);
    }
  }
  return count <= limit;
}

async function enforceRateLimit(key: string, limit: number): Promise<boolean> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    if (!warnedRateLimitFallback) {
      console.warn('Student activation is using in-memory rate limiting because Upstash is not configured.');
      warnedRateLimitFallback = true;
    }
    return memoryRateLimit(key, limit);
  }

  try {
    const response = await fetch(url.replace(/\/+$/, ''), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(['EVAL', rateLimitScript, '1', key, String(RATE_LIMIT_WINDOW_SECONDS)]),
      signal: AbortSignal.timeout(3000),
    });
    const result = await response.json() as { result?: number | string; error?: string };
    if (response.ok && !result.error && result.result !== undefined) {
      return Number(result.result) <= limit;
    }
    throw new Error(result.error || `Upstash returned HTTP ${response.status}.`);
  } catch (error: unknown) {
    if (!warnedRateLimitFallback) {
      console.warn('Student activation is using in-memory rate limiting because Upstash is unavailable.', error instanceof Error ? error.message : 'unknown error');
      warnedRateLimitFallback = true;
    }
    return memoryRateLimit(key, limit);
  }
}

async function deleteCreatedUser(userId: string) {
  const { error } = await createSupabaseAdminClient().auth.admin.deleteUser(userId);
  if (error) console.error('Student activation rollback failed:', error.message);
}

async function findAuthUserByAlias(alias: string) {
  const supabase = createSupabaseAdminClient();
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return { user: null, error };
    const users: User[] = data.users;
    const user = users.find((item) => item.email?.toLowerCase() === alias.toLowerCase());
    if (user) return { user, error: null };
    if (users.length < 1000) return { user: null, error: null };
  }
  return { user: null, error: new Error('Student account lookup exceeded its safe search limit.') };
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const parsed = activationSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Student activation details are invalid.' }, { status: 400 });
  }
  const normalizedAdmission = normalizeStudentAdmissionNumber(parsed.data.admission_number);
  if (!normalizedAdmission || normalizedAdmission.length > 22) {
    return NextResponse.json({ error: 'This admission number cannot be used for student portal sign-in. Contact the school office.' }, { status: 400 });
  }
  const guardianPhone = parsed.data.guardian_phone
    ? normalizeKenyanPhone(parsed.data.guardian_phone)
    : null;
  if (parsed.data.guardian_phone && !guardianPhone) {
    return NextResponse.json({ error: 'Enter a valid Kenyan guardian phone number.' }, { status: 400 });
  }
  if (parsed.data.date_of_birth && !isValidDate(parsed.data.date_of_birth)) {
    return NextResponse.json({ error: 'Enter the learner’s date of birth in YYYY-MM-DD format.' }, { status: 400 });
  }

  const requestIp = requestIpHash(request);
  const identityHash = createHash('sha256')
    .update(`${parsed.data.school_slug}:${normalizedAdmission}`)
    .digest('hex');
  const ipHash = createHash('sha256').update(requestIp).digest('hex');
  const limits = await Promise.all([
    enforceRateLimit(`student-activate:ip:${ipHash}`, 20),
    enforceRateLimit(`student-activate:identity:${identityHash}`, 5),
  ]);
  if (limits.some((withinLimit) => !withinLimit)) {
    return NextResponse.json({ error: 'Too many activation attempts. Please try again later.' }, { status: 429 });
  }

  const missingConfig = [
    !process.env.NEXT_PUBLIC_SUPABASE_URL && 'NEXT_PUBLIC_SUPABASE_URL',
    !process.env.SUPABASE_SERVICE_ROLE_KEY && 'SUPABASE_SERVICE_ROLE_KEY',
  ].filter(Boolean);
  if (missingConfig.length) {
    console.error(`Student activation configuration missing: ${missingConfig.join(', ')}.`);
    return NextResponse.json({ error: 'Student activation is not configured. Contact the school office.' }, { status: 503 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: school, error: schoolError } = await supabase
    .from('schools')
    .select('id')
    .eq('slug', parsed.data.school_slug)
    .eq('is_active', true)
    .maybeSingle();
  if (schoolError) {
    console.error('Student activation school lookup failed:', schoolError.message);
    return NextResponse.json({ error: 'Could not verify the learner details. Please try again later.' }, { status: 503 });
  }
  if (!school) {
    return NextResponse.json({ error: 'School, admission number, or verification details do not match an active learner.' }, { status: 404 });
  }

  const { data: learner, error: learnerError } = await supabase
    .from('learners')
    .select('id, admission_number, dob, guardian_id, student_user_id')
    .eq('school_id', school.id)
    .eq('status', 'active')
    .ilike('admission_number', parsed.data.admission_number)
    .maybeSingle();
  if (learnerError) {
    console.error('Student activation learner lookup failed:', learnerError.message);
    return NextResponse.json({ error: 'Could not verify the learner details. Please try again later.' }, { status: 503 });
  }
  if (!learner) {
    return NextResponse.json({ error: 'School, admission number, or verification details do not match an active learner.' }, { status: 404 });
  }

  let phoneMatches = false;
  if (guardianPhone && learner.guardian_id) {
    const { data: guardian, error: guardianError } = await supabase
      .from('guardians')
      .select('phone_e164')
      .eq('school_id', school.id)
      .eq('id', learner.guardian_id)
      .maybeSingle();
    if (guardianError) {
      console.error('Student activation guardian lookup failed:', guardianError.message);
      return NextResponse.json({ error: 'Could not verify the learner details. Please try again later.' }, { status: 503 });
    }
    phoneMatches = Boolean(guardian && normalizeKenyanPhone(guardian.phone_e164) === guardianPhone);
  }
  const dateMatches = Boolean(
    parsed.data.date_of_birth
    && learner.dob === parsed.data.date_of_birth,
  );
  if (!phoneMatches && !dateMatches) {
    return NextResponse.json({ error: 'School, admission number, or verification details do not match an active learner.' }, { status: 404 });
  }

  const alias = studentPortalAlias(school.id, learner.admission_number);
  let userId = learner.student_user_id;
  let createdUser = false;
  if (userId) {
    const { data: existing, error: existingError } = await supabase.auth.admin.getUserById(userId);
    if (existingError || !existing.user) {
      console.error('Existing student account lookup failed:', existingError?.message ?? 'No user returned.');
      return NextResponse.json({ error: 'Could not verify the existing student portal account. Contact the school office.' }, { status: 503 });
    }
    if (
      existing.user.email?.toLowerCase() !== alias.toLowerCase()
      || existing.user.app_metadata.role !== 'student'
      || existing.user.app_metadata.school_id !== school.id
    ) {
      return NextResponse.json({ error: 'A different account is already linked to this learner. Contact the school office.' }, { status: 409 });
    }
    const { error: updateError } = await supabase.auth.admin.updateUserById(userId, {
      password: parsed.data.password,
    });
    if (updateError) {
      console.error('Student PIN reset failed:', updateError.message);
      return NextResponse.json({ error: 'Could not update the student PIN. Please try again later.' }, { status: 502 });
    }
  } else {
    const authInput = {
      email: alias,
      email_confirm: true,
      password: parsed.data.password,
      app_metadata: {
        role: 'student',
        school_id: school.id,
        student_learner_id: learner.id,
      },
    };
    const { data: created, error: createError } = await supabase.auth.admin.createUser(authInput);
    if (createError) {
      const duplicateAlias = createError.code === 'email_exists'
        || createError.code === 'user_already_exists'
        || /already (?:been )?(?:registered|exists)/i.test(createError.message);
      if (!duplicateAlias) {
        console.error('Student account creation failed:', createError.message);
        return NextResponse.json({ error: 'Could not activate the student portal. Please try again later.' }, { status: 502 });
      }

      const { user: existingUser, error: lookupError } = await findAuthUserByAlias(alias);
      if (lookupError) {
        console.error('Existing student account lookup failed:', lookupError.message);
        return NextResponse.json({ error: 'Could not verify the existing student portal account. Contact the school office.' }, { status: 503 });
      }
      if (!existingUser
        || existingUser.app_metadata.role !== 'student'
        || existingUser.app_metadata.school_id !== school.id
        || existingUser.app_metadata.student_learner_id !== learner.id
      ) {
        return NextResponse.json({ error: 'A student account already exists for this admission number. Contact the school office to restore access.' }, { status: 409 });
      }
      const { data: otherLink, error: otherLinkError } = await supabase
        .from('learners')
        .select('id')
        .eq('school_id', school.id)
        .eq('student_user_id', existingUser.id)
        .neq('id', learner.id)
        .maybeSingle();
      if (otherLinkError) {
        console.error('Student account ownership check failed:', otherLinkError.message);
        return NextResponse.json({ error: 'Could not verify the existing student portal account.' }, { status: 503 });
      }
      if (otherLink) {
        return NextResponse.json({ error: 'This account is already linked to a different learner. Contact the school office.' }, { status: 409 });
      }
      userId = existingUser.id;
      const { error: updateError } = await supabase.auth.admin.updateUserById(userId, {
        password: parsed.data.password,
      });
      if (updateError) {
        console.error('Orphaned student account activation failed:', updateError.message);
        return NextResponse.json({ error: 'Could not activate the student portal. Please try again later.' }, { status: 502 });
      }
    } else {
      if (!created.user) {
        console.error('Student account creation returned no user.');
        return NextResponse.json({ error: 'Could not activate the student portal. Please try again later.' }, { status: 502 });
      }
      userId = created.user.id;
      createdUser = true;
    }

    const { data: linked, error: linkError } = await supabase
      .from('learners')
      .update({ student_user_id: userId })
      .eq('school_id', school.id)
      .eq('id', learner.id)
      .is('student_user_id', null)
      .select('id')
      .maybeSingle();
    if (linkError || !linked) {
      console.error('Student account learner linking failed:', linkError?.message ?? 'The learner was linked concurrently.');
      if (createdUser) await deleteCreatedUser(userId);
      return NextResponse.json({
        error: 'Could not link this student account. It may already be linked to another account; contact the school office.',
      }, { status: 409 });
    }
  }

  return NextResponse.json({ success: true, email: alias, created: createdUser }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
