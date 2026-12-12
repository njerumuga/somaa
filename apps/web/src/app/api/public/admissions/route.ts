import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  admissionApplicationSchema,
  canAccessFeature,
  getEffectiveSubscriptionStatus,
  normalizeKenyanPhone,
} from '@somaa/shared';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { enforceRateLimit } from '../../../../lib/redis';
import { requestIpHash } from '../../../../lib/request-ip';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const allowedTypes = new Map([
  ['application/pdf', 'pdf'],
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
]);

export async function POST(request: Request) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Submit the application using the provided form.' }, { status: 400 });
  }

  const schoolSlug = String(formData.get('school_slug') ?? '').trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(schoolSlug)) {
    return NextResponse.json({ error: 'This school application form is unavailable.' }, { status: 404 });
  }

  const parsed = admissionApplicationSchema.safeParse({
    applicant_first_name: formData.get('applicant_first_name'),
    applicant_last_name: formData.get('applicant_last_name'),
    dob: formData.get('dob'),
    gender: formData.get('gender'),
    target_grade: formData.get('target_grade'),
    guardian_name: formData.get('guardian_name'),
    guardian_phone: formData.get('guardian_phone'),
    previous_school: formData.get('previous_school') ?? '',
    consent_given: formData.get('consent_given') === 'true',
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Check the application details and try again.' },
      { status: 400 },
    );
  }

  const guardianPhone = normalizeKenyanPhone(parsed.data.guardian_phone);
  if (!guardianPhone) {
    return NextResponse.json({ error: 'Enter a valid Kenyan guardian phone number.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: school, error: schoolError } = await supabase
    .from('schools')
    .select('id, website_sections, subscription_tier, subscription_status, trial_ends_at')
    .eq('slug', schoolSlug)
    .eq('is_active', true)
    .maybeSingle();
  if (schoolError) {
    console.error('Public admission school lookup failed:', schoolError.message);
    return NextResponse.json({ error: 'Admissions are temporarily unavailable.' }, { status: 503 });
  }
  if (!school || school.website_sections?.admissions === false) {
    return NextResponse.json({ error: 'Admissions are not currently available for this school.' }, { status: 404 });
  }
  if (!canAccessFeature(
    school.subscription_tier,
    getEffectiveSubscriptionStatus(school.subscription_status, school.trial_ends_at),
    'online_admissions',
  )) {
    return NextResponse.json({ error: 'Online admissions are not currently available for this school.' }, { status: 404 });
  }

  try {
    const withinLimit = await enforceRateLimit(
      `public:admissions:${school.id}:${requestIpHash(request)}`,
      8,
      900,
    );
    if (!withinLimit) {
      return NextResponse.json(
        { error: 'Too many applications from this connection. Please try again later.' },
        { status: 429 },
      );
    }
  } catch (error: unknown) {
    console.error('Admission rate limiter unavailable:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Admissions are temporarily unavailable.' }, { status: 503 });
  }

  const certificate = formData.get('birth_certificate');
  let storedPath: string | null = null;
  if (certificate && typeof certificate !== 'string' && certificate.size > 0) {
    const extension = allowedTypes.get(certificate.type);
    if (!extension || certificate.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: 'Birth certificates must be PDF, JPEG, or PNG files no larger than 5 MB.' },
        { status: 400 },
      );
    }
    const fileBuffer = await certificate.arrayBuffer();
    const bytes = new Uint8Array(fileBuffer);
    const hasPrefix = (prefix: number[]) => prefix.every((byte, index) => bytes[index] === byte);
    const validSignature =
      (certificate.type === 'application/pdf' && hasPrefix([0x25, 0x50, 0x44, 0x46, 0x2d])) ||
      (certificate.type === 'image/jpeg' && hasPrefix([0xff, 0xd8, 0xff])) ||
      (certificate.type === 'image/png' && hasPrefix([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (!validSignature) {
      return NextResponse.json({ error: 'The birth certificate file does not match its declared format.' }, { status: 400 });
    }

    storedPath = `${school.id}/${randomUUID()}.${extension}`;
    const { error: uploadError } = await supabase.storage
      .from('admission-documents')
      .upload(storedPath, fileBuffer, {
        contentType: certificate.type,
        upsert: false,
      });
    if (uploadError) {
      console.error('Admission document upload failed:', uploadError.message);
      return NextResponse.json({ error: 'Could not upload the birth certificate.' }, { status: 503 });
    }
  }

  const { data: schoolStreams } = await supabase
    .from('streams')
    .select('grade_level')
    .eq('school_id', school.id);
  const matchedStream = (schoolStreams ?? []).find(
    (s) => s.grade_level.trim().toLowerCase() === parsed.data.target_grade.trim().toLowerCase(),
  );
  const normalizedTargetGrade = matchedStream?.grade_level ?? parsed.data.target_grade.trim();

  const { error: insertError } = await supabase.from('admissions_applications').insert({
    school_id: school.id,
    applicant_first_name: parsed.data.applicant_first_name,
    applicant_last_name: parsed.data.applicant_last_name,
    dob: parsed.data.dob,
    gender: parsed.data.gender,
    target_grade: normalizedTargetGrade,
    guardian_name: parsed.data.guardian_name,
    guardian_phone: guardianPhone,
    previous_school: parsed.data.previous_school || null,
    birth_cert_url: storedPath,
    consent_given: true,
    consent_at: new Date().toISOString(),
  });
  if (insertError) {
    if (storedPath) {
      const { error: cleanupError } = await supabase.storage
        .from('admission-documents')
        .remove([storedPath]);
      if (cleanupError) {
        console.error('Orphan admission document cleanup failed:', cleanupError.message);
      }
    }
    console.error('Admission application insert failed:', insertError.message);
    return NextResponse.json({ error: 'Could not submit the application. Please try again.' }, { status: 503 });
  }

  return NextResponse.json({ submitted: true }, { status: 201 });
}
