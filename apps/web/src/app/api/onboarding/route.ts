function normalizeKenyanPhone(raw: unknown): string {
  const digits = String(raw ?? '').replace(/[\s()-]/g, '');
  if (/^\+254[17]\d{8}$/.test(digits)) return digits;
  if (/^254[17]\d{8}$/.test(digits)) return `+${digits}`;
  if (/^0[17]\d{8}$/.test(digits)) return `+254${digits.slice(1)}`;
  return digits;
}

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isValidSchoolSlug } from '@somaa/shared';
import { createSupabaseAdminClient } from '../../../lib/supabase-admin';

const onboardingSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .refine(
      isValidSchoolSlug,
      'Use 1–63 lowercase letters, numbers, or hyphens; this subdomain may be reserved.',
    ),
  county: z.string().trim().min(2).max(80),
  principalName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  phone: z
    .string()
    .trim()
    .regex(/^\+254[17]\d{8}$/, 'Enter a Kenyan mobile number, e.g. +254712345678.'),
  password: z.string().min(12).max(128),
  tier: z.enum(['starter', 'growth', 'enterprise']).optional().default('growth'),
});

async function rollbackProvisioning(
  supabase: ReturnType<typeof createSupabaseAdminClient>,
  schoolId: string,
  userId?: string,
) {
  const results = await Promise.allSettled([
    supabase.from('schools').delete().eq('id', schoolId),
    ...(userId ? [supabase.auth.admin.deleteUser(userId)] : []),
  ]);
  const errors = results.flatMap((result) => {
    if (result.status === 'rejected') return [String(result.reason)];
    return result.value.error ? [result.value.error.message] : [];
  });

  if (errors.length > 0) {
    console.error('School onboarding rollback failed:', errors);
  }
}

export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get('slug')?.trim().toLowerCase();
  if (!slug || !isValidSchoolSlug(slug)) {
    return NextResponse.json({ available: false, error: 'Invalid subdomain.' }, { status: 400 });
  }

  try {
    const supabase = createSupabaseAdminClient();
    const { data, error } = await supabase
      .from('schools')
      .select('id')
      .eq('slug', slug)
      .maybeSingle();

    if (error) {
      console.error('School subdomain availability check failed:', error.message);
      return NextResponse.json(
        { error: 'Could not check this subdomain right now.' },
        { status: 500 },
      );
    }

    return NextResponse.json({ available: !data });
  } catch (error) {
    console.error('School subdomain availability check failed:', error);
    return NextResponse.json(
      { error: 'Onboarding is not configured. Please contact support.' },
      { status: 503 },
    );
  }
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json().then((b: Record<string, unknown>) => (b && typeof b === 'object' ? { ...b, phone: normalizeKenyanPhone(b.phone) } : b));
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const parsed = onboardingSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Please check the form and try again.' },
      { status: 400 },
    );
  }

  const input = parsed.data;
  let supabase: ReturnType<typeof createSupabaseAdminClient>;
  try {
    supabase = createSupabaseAdminClient();
  } catch (error) {
    console.error('School onboarding configuration error:', error);
    return NextResponse.json(
      { error: 'Onboarding is not configured. Please contact support.' },
      { status: 503 },
    );
  }

  const { data: existingSchool, error: lookupError } = await supabase
    .from('schools')
    .select('id')
    .eq('slug', input.slug)
    .maybeSingle();

  if (lookupError) {
    console.error('School onboarding subdomain lookup failed:', lookupError.message);
    return NextResponse.json({ error: 'Could not validate the subdomain.' }, { status: 500 });
  }
  if (existingSchool) {
    return NextResponse.json({ error: 'That subdomain is already taken.' }, { status: 409 });
  }

  const trialEndsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data: school, error: schoolError } = await supabase
    .from('schools')
    .insert({
      name: input.name,
      slug: input.slug,
      county: input.county,
      subscription_tier: input.tier,
      subscription_status: 'trialing',
      trial_ends_at: trialEndsAt,
    })
    .select('id')
    .single();

  if (schoolError || !school) {
    console.error('School onboarding school creation failed:', schoolError?.message);
    return NextResponse.json(
      {
        error:
          schoolError?.code === '23505'
            ? 'That subdomain is already taken.'
            : 'Could not create the school. Please try again.',
      },
      { status: schoolError?.code === '23505' ? 409 : 500 },
    );
  }

  let userId: string | undefined;
  try {
    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email: input.email,
      password: input.password,
      email_confirm: true,
      user_metadata: { full_name: input.principalName },
      app_metadata: { school_id: school.id, role: 'admin' },
    });

    if (authError || !authData.user) {
      await rollbackProvisioning(supabase, school.id);
      console.error('School onboarding user creation failed:', authError?.message);
      const emailAlreadyRegistered =
        authError?.code === 'email_exists' || authError?.code === 'user_already_exists';
      return NextResponse.json(
        {
          error: emailAlreadyRegistered
            ? 'An account already exists for this email.'
            : 'Could not create the administrator account. Please try again.',
        },
        { status: emailAlreadyRegistered ? 409 : 500 },
      );
    }

    userId = authData.user.id;

    const { error: profileError } = await supabase.from('staff_profiles').insert({
      id: userId,
      school_id: school.id,
      full_name: input.principalName,
      email: input.email,
      phone: input.phone,
      role: 'admin',
    });

    const currentYear = new Date().getUTCFullYear();
    const terms = [
      { term_number: 1, start_date: `${currentYear}-01-01`, end_date: `${currentYear}-04-30` },
      { term_number: 2, start_date: `${currentYear}-05-01`, end_date: `${currentYear}-08-31` },
      { term_number: 3, start_date: `${currentYear}-09-01`, end_date: `${currentYear}-12-31` },
    ];
    const currentMonth = new Date().getUTCMonth() + 1;
    const currentTerm = currentMonth <= 4 ? 1 : currentMonth <= 8 ? 2 : 3;
    const { error: termsError } = await supabase.from('academic_terms').insert(
      terms.map((term) => ({
        ...term,
        school_id: school.id,
        academic_year: currentYear,
        is_current: term.term_number === currentTerm,
      })),
    );

    if (profileError || termsError) {
      await rollbackProvisioning(supabase, school.id, userId);
      console.error('School onboarding setup failed:', {
        profileError: profileError?.message,
        termsError: termsError?.message,
      });
      return NextResponse.json(
        { error: 'Could not complete school setup. Please try again or contact support.' },
        { status: 500 },
      );
    }
  } catch (error) {
    await rollbackProvisioning(supabase, school.id, userId);
    console.error('School onboarding provisioning failed:', error);
    return NextResponse.json(
      { error: 'Could not complete school setup. Please try again or contact support.' },
      { status: 500 },
    );
  }

  return NextResponse.json({ success: true }, { status: 201 });
}
