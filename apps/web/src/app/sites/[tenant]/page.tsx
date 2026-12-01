import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { z } from 'zod';
import {
  canAccessFeature,
  getEffectiveSubscriptionStatus,
  type SubscriptionStatus,
  type SubscriptionTier,
} from '@somaa/shared';
import { createPublicSupabaseClient } from '../../../lib/supabase';
import { PublicFeePaymentWidget } from './public-fee-payment-widget';

interface SchoolWebsite {
  name: string;
  slug: string;
  custom_domain: string | null;
  motto: string | null;
  principal_welcome: string | null;
  term_dates: string | null;
  logo_url: string | null;
  phone: string | null;
  email: string | null;
  county: string | null;
  subscription_tier: SubscriptionTier;
  subscription_status: SubscriptionStatus;
  trial_ends_at: string;
  theme_colors: {
    primary?: string;
    secondary?: string;
    accent?: string;
  } | null;
  website_sections: {
    hero?: boolean;
    principal_welcome?: boolean;
    term_dates?: boolean;
    gallery?: boolean;
    fee_downloads?: boolean;
    admissions?: boolean;
  } | null;
}

interface TenantPageProps {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<{ preview?: string; draft?: string; admission_number?: string }>;
}

const previewDraftSchema = z.object({
  motto: z.string().max(300),
  principal_welcome: z.string().max(5000),
  term_dates: z.string().max(2000),
  county: z.string().max(80),
  website_sections: z.object({
    hero: z.boolean(),
    principal_welcome: z.boolean(),
    term_dates: z.boolean(),
    gallery: z.boolean(),
    fee_downloads: z.boolean(),
    admissions: z.boolean(),
  }),
  theme_colors: z.object({
    primary: z.string().regex(/^#[\da-f]{6}$/i),
    secondary: z.string().regex(/^#[\da-f]{6}$/i),
    accent: z.string().regex(/^#[\da-f]{6}$/i),
  }),
});

const isHexColor = (value: string | undefined): value is string =>
  typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);

const getSchool = cache(async (tenant: string): Promise<SchoolWebsite | null> => {
  const supabase = createPublicSupabaseClient();
  const fields =
    'name, slug, custom_domain, motto, principal_welcome, term_dates, logo_url, phone, email, county, subscription_tier, subscription_status, trial_ends_at, theme_colors, website_sections';

  const { data: schoolBySlug, error: slugError } = await supabase
    .from('schools')
    .select(fields)
    .eq('slug', tenant)
    .eq('is_active', true)
    .maybeSingle();

  if (slugError) {
    throw new Error(`Could not load school website: ${slugError.message}`);
  }
  if (schoolBySlug) {
    return schoolBySlug as SchoolWebsite;
  }

  const { data: schoolByDomain, error: domainError } = await supabase
    .from('schools')
    .select(fields)
    .eq('custom_domain', tenant)
    .eq('is_active', true)
    .maybeSingle();

  if (domainError) {
    throw new Error(`Could not load school website: ${domainError.message}`);
  }

  if (
    schoolByDomain
    && !canAccessFeature(
      schoolByDomain.subscription_tier,
      getEffectiveSubscriptionStatus(
        schoolByDomain.subscription_status,
        schoolByDomain.trial_ends_at,
      ),
      'custom_domain',
    )
  ) {
    return null;
  }

  return schoolByDomain as SchoolWebsite | null;
});

export async function generateMetadata({
  params,
}: TenantPageProps): Promise<Metadata> {
  const { tenant } = await params;
  const school = await getSchool(tenant);

  return {
    title: school ? `${school.name} | Somaa` : 'School website | Somaa',
    description:
      school?.motto ||
      `Learn more about ${school?.name ?? 'this school'} in ${school?.county ?? 'Kenya'}.`,
  };
}

export default async function SchoolWebsitePage({ params, searchParams }: TenantPageProps) {
  const [{ tenant }, { preview, draft, admission_number: admissionNumber }] = await Promise.all([params, searchParams]);
  const savedSchool = await getSchool(tenant);

  if (!savedSchool) {
    notFound();
  }

  let school = savedSchool;
  if (preview === '1' && draft) {
    if (draft.length > 12_000) notFound();
    let draftValue: unknown;
    try {
      draftValue = JSON.parse(draft);
    } catch {
      notFound();
    }
    const parsedDraft = previewDraftSchema.safeParse(draftValue);
    if (!parsedDraft.success) notFound();
    school = { ...savedSchool, ...parsedDraft.data };
  }

  const sections = school.website_sections ?? {};
  const effectiveSubscriptionStatus = getEffectiveSubscriptionStatus(
    school.subscription_status,
    school.trial_ends_at,
  );
  const canUseAdmissions = canAccessFeature(
    school.subscription_tier,
    effectiveSubscriptionStatus,
    'online_admissions',
  );
  const canUseMpesa = canAccessFeature(
    school.subscription_tier,
    effectiveSubscriptionStatus,
    'mpesa_reconciliation',
  );
  const canUseTransport = canAccessFeature(
    school.subscription_tier,
    effectiveSubscriptionStatus,
    'live_bus_gps',
  );
  const primary = isHexColor(school.theme_colors?.primary)
    ? school.theme_colors.primary
    : '#065F46';
  const secondary = isHexColor(school.theme_colors?.secondary)
    ? school.theme_colors.secondary
    : '#0F172A';
  const accent = isHexColor(school.theme_colors?.accent)
    ? school.theme_colors.accent
    : '#D97706';
  return (
    <main className="min-h-screen bg-white" style={{ color: secondary }}>
      <header className="border-b border-slate-200">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-6 py-5">
          <a href="#home" className="flex items-center gap-3">
            {school.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={school.logo_url}
                alt=""
                className="h-12 w-12 rounded-lg object-contain"
              />
            ) : (
              <span
                className="flex h-12 w-12 items-center justify-center rounded-lg text-xl font-bold text-white"
                style={{ backgroundColor: primary }}
              >
                {school.name.charAt(0).toUpperCase()}
              </span>
            )}
            <span className="text-lg font-bold">{school.name}</span>
          </a>
          <div className="flex items-center gap-3">
            {canUseTransport && (
              <a
                href={`/sites/${encodeURIComponent(school.slug)}/transport`}
                className="rounded-lg border px-4 py-2 text-sm font-semibold"
                style={{ color: primary, borderColor: primary }}
              >
                Parent transport
              </a>
            )}
            {sections.admissions && canUseAdmissions && (
              <a
                href={`/sites/${encodeURIComponent(school.slug)}/admissions`}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-white"
                style={{ backgroundColor: primary }}
              >
                Apply for admission
              </a>
            )}
          </div>
        </div>
      </header>

      <div id="home">
        {sections.hero !== false && (
          <section
            className="px-6 py-24 text-center sm:py-32"
            style={{ backgroundColor: `${primary}0D` }}
          >
            <p
              className="mb-4 text-sm font-semibold uppercase tracking-[0.18em]"
              style={{ color: accent }}
            >
              {school.county ? `${school.county} County` : 'Welcome'}
            </p>
            <h1 className="mx-auto max-w-4xl text-4xl font-extrabold tracking-tight sm:text-6xl">
              {school.name}
            </h1>
            {school.motto && (
              <p className="mx-auto mt-6 max-w-2xl text-lg text-slate-600 sm:text-xl">
                {school.motto}
              </p>
            )}
            {sections.admissions && canUseAdmissions && (
              <a
                href={`/sites/${encodeURIComponent(school.slug)}/admissions`}
                className="mt-8 inline-flex rounded-lg px-6 py-3 font-semibold text-white"
                style={{ backgroundColor: primary }}
              >
                Apply now
              </a>
            )}
          </section>
        )}

        <div className="mx-auto grid max-w-6xl gap-6 px-6 py-16 sm:grid-cols-2 lg:grid-cols-3">
          {sections.principal_welcome && (
            <section className="rounded-2xl border border-slate-200 p-6">
              <h2 className="text-lg font-bold">Principal&apos;s welcome</h2>
              <p className="mt-3 whitespace-pre-line text-sm leading-6 text-slate-600">
                {school.principal_welcome ||
                  `Welcome to ${school.name}. Contact our school to learn more about our community and learning programmes.`}
              </p>
            </section>
          )}
          {sections.term_dates && (
            <section className="rounded-2xl border border-slate-200 p-6">
              <h2 className="text-lg font-bold">Term dates</h2>
              <p className="mt-3 whitespace-pre-line text-sm leading-6 text-slate-600">
                {school.term_dates ||
                  'Please contact the school for the current academic calendar and term dates.'}
              </p>
            </section>
          )}
          {sections.gallery && (
            <section className="rounded-2xl border border-slate-200 p-6">
              <h2 className="text-lg font-bold">School gallery</h2>
              <p className="mt-3 text-sm leading-6 text-slate-600">
                School photos and highlights will be shared here.
              </p>
            </section>
          )}
          {(sections.fee_downloads || Boolean(admissionNumber)) && canUseMpesa && (
            <PublicFeePaymentWidget
              schoolSlug={school.slug}
              primaryColor={primary}
              defaultAdmissionNumber={admissionNumber}
            />
          )}
          {sections.admissions && canUseAdmissions && (
            <section className="rounded-2xl border border-slate-200 p-6">
              <h2 className="text-lg font-bold">Admissions</h2>
              <p className="mt-3 text-sm leading-6 text-slate-600">Submit an online application for {school.name}.</p>
              <a
                href={`/sites/${encodeURIComponent(school.slug)}/admissions`}
                className="mt-4 inline-flex rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
                style={{ backgroundColor: primary }}
              >
                Start application
              </a>
            </section>
          )}
        </div>
      </div>

      <footer className="border-t border-slate-200 px-6 py-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 text-sm text-slate-600 sm:flex-row sm:justify-between">
          <p>{school.name}</p>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {school.phone && <a href={`tel:${school.phone}`}>{school.phone}</a>}
            {school.email && (
              <a href={`mailto:${school.email}`}>{school.email}</a>
            )}
          </div>
        </div>
      </footer>
    </main>
  );
}
