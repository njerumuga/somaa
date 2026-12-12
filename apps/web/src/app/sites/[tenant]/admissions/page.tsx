import { notFound } from 'next/navigation';
import { canAccessFeature, getEffectiveSubscriptionStatus } from '@somaa/shared';
import { createPublicSupabaseClient } from '../../../../lib/supabase';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { AdmissionsForm } from './admissions-form';

export default async function SchoolAdmissionsPage({
  params,
}: {
  params: Promise<{ tenant: string }>;
}) {
  const { tenant } = await params;
  const { data: school, error } = await createPublicSupabaseClient()
    .from('schools')
    .select('id, name, slug, county, motto, theme_colors, website_sections, subscription_tier, subscription_status, trial_ends_at')
    .eq('slug', tenant)
    .eq('is_active', true)
    .maybeSingle();

  if (error) throw new Error(`Could not load school admissions page: ${error.message}`);
  if (
    !school
    || school.website_sections?.admissions === false
    || !canAccessFeature(
      school.subscription_tier,
      getEffectiveSubscriptionStatus(school.subscription_status, school.trial_ends_at),
      'online_admissions',
    )
  ) notFound();

  const configuredPrimary = school.theme_colors?.primary;
  const primaryColor =
    typeof configuredPrimary === 'string' && /^#[\da-f]{6}$/i.test(configuredPrimary)
      ? configuredPrimary
      : '#065F46';

  const { data: streamRows } = await createSupabaseAdminClient()
    .from('streams')
    .select('grade_level')
    .eq('school_id', school.id)
    .order('grade_level');
  const availableGrades = [...new Set(
    (streamRows ?? [])
      .map((row) => row.grade_level?.trim())
      .filter((grade): grade is string => Boolean(grade)),
  )].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 sm:px-6 sm:py-16">
      <div className="mx-auto max-w-3xl">
        <a href={`/sites/${encodeURIComponent(school.slug)}`} className="text-sm font-semibold text-[#065F46] hover:underline">
          ← {school.name} home
        </a>
        <header className="mt-8">
          <p className="text-sm font-bold uppercase tracking-[0.16em]" style={{ color: primaryColor }}>
            Online Admissions
          </p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[#0F172A] sm:text-4xl">
            Apply to {school.name}
          </h1>
          {school.motto && <p className="mt-3 text-slate-600">{school.motto}</p>}
          {school.county && <p className="mt-1 text-sm text-slate-500">{school.county} County, Kenya</p>}
        </header>
        <div className="mt-7">
          <AdmissionsForm
            schoolSlug={school.slug}
            schoolName={school.name}
            primaryColor={primaryColor}
            availableGrades={availableGrades}
          />
        </div>
      </div>
    </main>
  );
}
