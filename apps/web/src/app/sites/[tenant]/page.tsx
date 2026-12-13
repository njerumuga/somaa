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
import { createSupabaseAdminClient } from '../../../lib/supabase-admin';
import {
  normalizeWebsiteConfig,
  websiteConfigSchema,
  type WebsiteConfig,
} from '../../../lib/website-schema';
import { PublicSchoolSite } from './public-school-site';

interface SchoolWebsite {
  id: string;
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
  website_config: WebsiteConfig;
}

interface TenantPageProps {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<{ preview?: string; draft?: string; admission_number?: string }>;
}

const previewDraftSchema = z.object({
  website_config: websiteConfigSchema,
  county: z.string().max(80),
  website_sections: z.record(z.boolean()),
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
    'id, name, slug, custom_domain, motto, principal_welcome, term_dates, logo_url, phone, email, county, subscription_tier, subscription_status, trial_ends_at, theme_colors, website_sections, website_config';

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
    return {
      ...schoolBySlug,
      website_config: normalizeWebsiteConfig(schoolBySlug.website_config, {
        logo_url: schoolBySlug.logo_url,
        motto: schoolBySlug.motto,
        principal_welcome: schoolBySlug.principal_welcome,
        term_dates: schoolBySlug.term_dates,
        phone: schoolBySlug.phone,
        email: schoolBySlug.email,
      }),
    } as SchoolWebsite;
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

  return schoolByDomain
    ? {
        ...schoolByDomain,
        website_config: normalizeWebsiteConfig(schoolByDomain.website_config, {
          logo_url: schoolByDomain.logo_url,
          motto: schoolByDomain.motto,
          principal_welcome: schoolByDomain.principal_welcome,
          term_dates: schoolByDomain.term_dates,
          phone: schoolByDomain.phone,
          email: schoolByDomain.email,
        }),
      } as SchoolWebsite
    : null;
});

export async function generateMetadata({
  params,
}: TenantPageProps): Promise<Metadata> {
  const { tenant } = await params;
  const school = await getSchool(tenant);
  const rootDomain = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'somaa.sokohubonline.co.ke')
    .toLowerCase()
    .replace(/\.$/, '');

  if (!school) {
    return {
      title: 'School Website | Somaa',
      description: 'Official school portal powered by Somaa.',
    };
  }

  const locationLabel = school.county ? `${school.county}, Kenya` : 'Kenya';
  const title = `${school.name} — Official School Website (${locationLabel})`;
  const description =
    school.website_config.about_summary ||
    school.website_config.tagline ||
    school.motto ||
    `Official website for ${school.name} in ${locationLabel}. View admissions, term dates, fee structures, and parent updates.`;
  const canonicalUrl = school.custom_domain
    ? `https://${school.custom_domain}`
    : `https://${school.slug}.${rootDomain}`;

  return {
    title,
    description,
    keywords: [
      school.name,
      `${school.name} Kenya`,
      school.county ? `${school.name} ${school.county}` : '',
      school.county ? `schools in ${school.county}` : '',
      'admissions',
      'fee structure',
      'Somaa',
    ].filter(Boolean),
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: school.name,
      type: 'website',
      ...(school.website_config.hero_image_url || school.logo_url
        ? {
            images: [
              {
                url: (school.website_config.hero_image_url || school.logo_url) as string,
                alt: school.name,
              },
            ],
          }
        : {}),
    },
  };
}

export default async function SchoolWebsitePage({ params, searchParams }: TenantPageProps) {
  const [{ tenant }, { preview, draft, admission_number: admissionNumber }] = await Promise.all([
    params,
    searchParams,
  ]);
  const savedSchool = await getSchool(tenant);
  if (!savedSchool) notFound();

  let school = savedSchool;
  if (preview === '1' && draft) {
    if (draft.length <= 45_000) {
      try {
        const draftValue: unknown = JSON.parse(draft);
        const parsedDraft = previewDraftSchema.safeParse(draftValue);
        if (parsedDraft.success) {
          school = {
            ...savedSchool,
            website_config: parsedDraft.data.website_config as WebsiteConfig,
            county: parsedDraft.data.county,
            website_sections: parsedDraft.data.website_sections,
            theme_colors: parsedDraft.data.theme_colors,
          };
        }
      } catch {
        // A malformed preview draft should not make a saved school site unavailable.
      }
    }
  }

  const config = {
    ...school.website_config,
  };
  const adminSupabase = createSupabaseAdminClient();
  const [{ data: gatewayRow }, { data: streamRows }] = await Promise.all([
    adminSupabase
      .from('school_gateways')
      .select('mpesa_collection_mode, bank_name, bank_branch, bank_paybill, bank_account_number, bank_account_name')
      .eq('school_id', school.id)
      .maybeSingle(),
    adminSupabase
      .from('streams')
      .select('grade_level')
      .eq('school_id', school.id)
      .order('grade_level'),
  ]);
  const availableGrades = [...new Set(
    (streamRows ?? [])
      .map((row) => row.grade_level?.trim())
      .filter((grade): grade is string => Boolean(grade)),
  )].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

  const effectiveSubscriptionStatus = getEffectiveSubscriptionStatus(
    school.subscription_status,
    school.trial_ends_at,
  );

  const rootDomain = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'somaa.sokohubonline.co.ke')
    .toLowerCase()
    .replace(/\.$/, '');
  const schoolUrl = school.custom_domain
    ? `https://${school.custom_domain}`
    : `https://${school.slug}.${rootDomain}`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'School',
    name: school.name,
    url: schoolUrl,
    ...(school.logo_url ? { logo: school.logo_url } : {}),
    ...(school.website_config.about_summary || school.motto
      ? { description: school.website_config.about_summary || school.motto }
      : {}),
    ...(school.phone ? { telephone: school.phone } : {}),
    ...(school.email ? { email: school.email } : {}),
    ...(school.county
      ? {
          address: {
            '@type': 'PostalAddress',
            addressRegion: school.county,
            addressCountry: 'KE',
          },
        }
      : {}),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <PublicSchoolSite
      school={{
        id: school.id,
        name: school.name,
        slug: school.slug,
        county: school.county ?? '',
        config,
        sections: school.website_sections ?? {},
        theme: {
          primary: isHexColor(school.theme_colors?.primary)
            ? school.theme_colors.primary
            : '#065F46',
          secondary: isHexColor(school.theme_colors?.secondary)
            ? school.theme_colors.secondary
            : '#0F172A',
          accent: isHexColor(school.theme_colors?.accent)
            ? school.theme_colors.accent
            : '#D97706',
        },
        canUseAdmissions: canAccessFeature(
          school.subscription_tier,
          effectiveSubscriptionStatus,
          'online_admissions',
        ),
        canUseMpesa: canAccessFeature(
          school.subscription_tier,
          effectiveSubscriptionStatus,
          'mpesa_reconciliation',
        ),
        canUseTransport: canAccessFeature(
          school.subscription_tier,
          effectiveSubscriptionStatus,
          'live_bus_gps',
        ),
        admissionNumber: admissionNumber ?? '',
        availableGrades,
        collection: {
          mode: (gatewayRow?.mpesa_collection_mode as 'managed' | 'bank_instructions' | 'custom_daraja') ?? 'managed',
          bankName: gatewayRow?.bank_name ?? null,
          bankBranch: gatewayRow?.bank_branch ?? null,
          bankPaybill: gatewayRow?.bank_paybill ?? null,
          bankAccountNumber: gatewayRow?.bank_account_number ?? null,
          bankAccountName: gatewayRow?.bank_account_name ?? null,
        },
      }}
      />
    </>
  );
}
