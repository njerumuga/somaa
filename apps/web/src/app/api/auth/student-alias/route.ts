import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isValidSchoolSlug } from '@somaa/shared';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { normalizeStudentAdmissionNumber, studentPortalAlias } from '../../../../lib/student-account';

const aliasSchema = z.object({
  school_slug: z.string().trim().toLowerCase().refine(isValidSchoolSlug),
  admission_number: z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9/-]+$/),
});

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const parsed = aliasSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Enter a valid school slug and admission number.' }, { status: 400 });
  }
  const normalizedAdmission = normalizeStudentAdmissionNumber(parsed.data.admission_number);
  if (!normalizedAdmission || normalizedAdmission.length > 22) {
    return NextResponse.json({ error: 'This admission number cannot be used for student portal sign-in. Contact the school office.' }, { status: 400 });
  }

  const missingConfig = [
    !process.env.NEXT_PUBLIC_SUPABASE_URL && 'NEXT_PUBLIC_SUPABASE_URL',
    !process.env.SUPABASE_SERVICE_ROLE_KEY && 'SUPABASE_SERVICE_ROLE_KEY',
  ].filter(Boolean);
  if (missingConfig.length) {
    console.error(`Student sign-in configuration missing: ${missingConfig.join(', ')}.`);
    return NextResponse.json({ error: 'Student sign-in is temporarily unavailable.' }, { status: 503 });
  }

  const { data: school, error } = await createSupabaseAdminClient()
    .from('schools')
    .select('id')
    .eq('slug', parsed.data.school_slug)
    .eq('is_active', true)
    .maybeSingle();
  if (error) {
    console.error('Student sign-in school lookup failed:', error.message);
    return NextResponse.json({ error: 'Could not verify the school. Please try again.' }, { status: 503 });
  }
  if (!school) {
    return NextResponse.json({ error: 'School slug, admission number, or PIN is incorrect.' }, { status: 401 });
  }

  return NextResponse.json({ email: studentPortalAlias(school.id, parsed.data.admission_number) }, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
