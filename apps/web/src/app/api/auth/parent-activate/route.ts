import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import type { User } from '@supabase/supabase-js';
import { z } from 'zod';
import { normalizeKenyanPhone } from '@somaa/shared';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { requestIpHash } from '../../../../lib/request-ip';
import { parentPhoneAlias } from '../../../../lib/kenyan-phone';

interface MemoryRateLimitBucket {
  count: number;
  expiresAt: number;
}

const memoryRateLimitBuckets = new Map<string, MemoryRateLimitBucket>();
const inMemoryLimit = 20_000;
let rateLimitCalls = 0;
let warnedMissingUpstashConfig = false;

const rateLimitScript = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then
    redis.call('EXPIRE', KEYS[1], ARGV[1])
  end
  return count
`;

const activationSchema = z.object({
  phone: z.string().trim().min(1).max(40),
  admission_number: z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9/-]+$/),
  password: z.string().min(6).max(128),
});

const staffRoles = new Set([
  'admin',
  'principal',
  'teacher',
  'bursar',
  'staff',
  'nurse',
  'librarian',
  'gate',
  'driver',
]);

function enforceInMemoryRateLimit(key: string, limit: number, windowSeconds: number): boolean {
  const now = Date.now();
  const bucket = memoryRateLimitBuckets.get(key);
  let count: number;
  if (!bucket || bucket.expiresAt <= now) {
    memoryRateLimitBuckets.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
    count = 1;
  } else {
    bucket.count += 1;
    memoryRateLimitBuckets.set(key, bucket);
    count = bucket.count;
  }

  rateLimitCalls += 1;
  if (rateLimitCalls % 128 === 0 || memoryRateLimitBuckets.size > inMemoryLimit) {
    for (const [bucketKey, value] of memoryRateLimitBuckets) {
      if (value.expiresAt <= now) memoryRateLimitBuckets.delete(bucketKey);
    }
    while (memoryRateLimitBuckets.size > inMemoryLimit) {
      const oldestKey = memoryRateLimitBuckets.keys().next().value;
      if (!oldestKey) break;
      memoryRateLimitBuckets.delete(oldestKey);
    }
  }

  return count <= limit;
}

async function enforceParentActivationRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    if (!warnedMissingUpstashConfig) {
      const missing = [
        !url && 'UPSTASH_REDIS_REST_URL',
        !token && 'UPSTASH_REDIS_REST_TOKEN',
      ].filter(Boolean);
      console.warn(`Parent activation rate limiting is using in-memory fallback; missing ${missing.join(', ')}.`);
      warnedMissingUpstashConfig = true;
    }
    return enforceInMemoryRateLimit(key, limit, windowSeconds);
  }

  const response = await fetch(url.replace(/\/+$/, ''), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(['EVAL', rateLimitScript, '1', key, String(windowSeconds)]),
    signal: AbortSignal.timeout(3000),
  });
  const result = await response.json() as { result?: number | string; error?: string };
  if (!response.ok || result.error || result.result === undefined) {
    throw new Error(result.error || `Upstash rate limiter returned HTTP ${response.status}.`);
  }
  return Number(result.result) <= limit;
}

async function findExistingAuthUser(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  alias: string,
  phone: string,
) {
  let aliasUser: User | undefined;
  let phoneUser: User | undefined;
  for (let page = 1; page <= 1000; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return { user: null, error };

    const users: User[] = data.users;
    aliasUser ??= users.find((user) => user.email?.toLowerCase() === alias.toLowerCase());
    phoneUser ??= users.find((user) => normalizeKenyanPhone(user.phone ?? '') === phone);
    if (aliasUser && phoneUser) break;
    if (users.length < 1000) break;
  }
  if (aliasUser && phoneUser && aliasUser.id !== phoneUser.id) {
    return { user: null, error: new Error('Phone and alias belong to different accounts.') };
  }
  if (aliasUser || phoneUser) return { user: aliasUser ?? phoneUser ?? null, error: null };
  return { user: null, error: new Error('Could not locate the existing parent account.') };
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
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Parent activation details are invalid.' }, { status: 400 });
  }

  const phone = normalizeKenyanPhone(parsed.data.phone);
  if (!phone) {
    return NextResponse.json({ error: 'Enter a valid Kenyan mobile number, such as 0712 345 678.' }, { status: 400 });
  }

  const phoneHash = createHash('sha256').update(phone).digest('hex');
  const missingSupabaseEnv = [
    !process.env.NEXT_PUBLIC_SUPABASE_URL && 'NEXT_PUBLIC_SUPABASE_URL',
    !process.env.SUPABASE_SERVICE_ROLE_KEY && 'SUPABASE_SERVICE_ROLE_KEY',
  ].filter(Boolean);
  if (missingSupabaseEnv.length > 0) {
    console.error(`Parent activation configuration missing: ${missingSupabaseEnv.join(', ')}.`);
    return NextResponse.json({ error: 'Parent activation is not configured. Contact the school office.' }, { status: 503 });
  }

  try {
    const [withinIpLimit, withinPhoneLimit] = await Promise.all([
      enforceParentActivationRateLimit(`parent-activate:ip:${requestIpHash(request)}`, 20, 3600),
      enforceParentActivationRateLimit(`parent-activate:phone:${phoneHash}`, 5, 3600),
    ]);
    if (!withinIpLimit || !withinPhoneLimit) {
      return NextResponse.json({ error: 'Too many activation attempts. Please try again later.' }, { status: 429 });
    }
  } catch (rateLimitError: unknown) {
    console.error('Parent activation rate limiter unavailable:', rateLimitError instanceof Error ? rateLimitError.message : 'unknown error');
    return NextResponse.json({ error: 'Parent activation is temporarily unavailable.' }, { status: 503 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: candidates, error: lookupError } = await supabase.rpc(
    'parent_phone_activation_candidates',
    { p_phone: phone },
  );
  if (lookupError) {
    console.error('Parent activation learner lookup failed:', lookupError.message);
    return NextResponse.json({ error: 'Could not verify the learner details. Please try again later.' }, { status: 500 });
  }

  const admissionNumber = parsed.data.admission_number.trim().toLowerCase();
  const phoneLearners = candidates ?? [];
  const hasAdmissionMatch = phoneLearners.some(
    (learner) => learner.admission_number.trim().toLowerCase() === admissionNumber,
  );
  if (!hasAdmissionMatch) {
    return NextResponse.json({
      error: 'Phone number and admission number do not match any learner record. Contact the school office.',
    }, { status: 404 });
  }

  const alias = parentPhoneAlias(phone);
  const authInput = {
    email: alias,
    email_confirm: true,
    phone,
    phone_confirm: true,
    password: parsed.data.password,
  };
  const { data: created, error: createError } = await supabase.auth.admin.createUser(authInput);
  let user = created.user;

  if (createError) {
    const duplicateAccount =
      ['email_exists', 'phone_exists', 'user_already_exists'].includes(createError.code ?? '') ||
      /already (?:been )?(?:registered|exists)/i.test(createError.message);
    if (!duplicateAccount) {
      console.error('Parent phone account creation failed:', createError.message);
      return NextResponse.json({ error: 'Could not activate parent access. Please try again later.' }, { status: 502 });
    }

    const { user: existingUser, error: findError } = await findExistingAuthUser(supabase, alias, phone);
    if (findError) {
      console.error('Existing parent account lookup failed:', findError.message);
      return NextResponse.json({ error: 'This phone number is linked to another account. Contact the school office.' }, { status: 409 });
    }
    if (!existingUser) {
      return NextResponse.json({ error: 'Could not locate the existing parent account. Contact the school office.' }, { status: 409 });
    }
    if (
      staffRoles.has(String(existingUser.app_metadata.role ?? '')) ||
      typeof existingUser.app_metadata.school_id === 'string'
    ) {
      return NextResponse.json({ error: 'This phone number belongs to a staff account. Sign in with the staff email instead.' }, { status: 409 });
    }
    if (
      existingUser.phone &&
      normalizeKenyanPhone(existingUser.phone) !== phone
    ) {
      return NextResponse.json({ error: 'This phone number is linked to another account. Contact the school office.' }, { status: 409 });
    }

    const { data: updated, error: updateError } = await supabase.auth.admin.updateUserById(existingUser.id, authInput);
    if (updateError || !updated.user) {
      console.error('Existing parent account activation failed:', updateError?.message ?? 'No user returned.');
      return NextResponse.json({ error: 'Could not activate parent access. Please try again later.' }, { status: 502 });
    }
    user = updated.user;
  }

  const learnerIds = [...new Set(phoneLearners.map((learner) => learner.learner_id))];
  const { error: linkError } = await supabase
    .from('learners')
    .update({ guardian_user_id: user.id })
    .in('id', learnerIds);
  if (linkError) {
    console.error('Parent activation learner linking failed:', linkError.message);
    return NextResponse.json({ error: 'The account was created, but learner access could not be linked. Please retry activation or contact the school office.' }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
