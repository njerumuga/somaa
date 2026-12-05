import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';
import { normalizeWebsiteConfig, websiteConfigSchema } from '../../../../lib/website-schema';

const sectionsSchema = z.object({
  hero: z.boolean(),
  principal_welcome: z.boolean(),
  term_dates: z.boolean(),
  gallery: z.boolean(),
  fee_downloads: z.boolean(),
  admissions: z.boolean(),
});
const themeSchema = z.object({
  primary: z.string().regex(/^#[\da-f]{6}$/i),
  secondary: z.string().regex(/^#[\da-f]{6}$/i),
  accent: z.string().regex(/^#[\da-f]{6}$/i),
});
const updateSchema = z.object({
  website_sections: sectionsSchema,
  theme_colors: themeSchema,
  website_config: websiteConfigSchema,
  county: z.string().trim().max(80),
});

async function verifyActiveAdmin(schoolId: string, userId: string) {
  const { data, error } = await createSupabaseAdminClient()
    .from('staff_profiles')
    .select('id')
    .eq('id', userId)
    .eq('school_id', schoolId)
    .in('role', ['admin', 'principal'])
    .eq('is_active', true)
    .maybeSingle();

  if (error) {
    console.error('Website builder membership check failed:', error.message);
    return NextResponse.json({ error: 'Could not verify school administrator access.' }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: 'An active school administrator or principal account is required.' }, { status: 403 });
  }
  return null;
}

export async function GET() {
  try {
    const admin = await getStaffContext(['admin', 'principal']);
    if (admin.authorized === false) {
      return NextResponse.json({ error: admin.message }, { status: admin.status });
    }
    const membershipError = await verifyActiveAdmin(admin.schoolId, admin.userId);
    if (membershipError) return membershipError;

    const { data, error } = await createSupabaseAdminClient()
      .from('schools')
      .select(
        'id, name, slug, motto, principal_welcome, term_dates, logo_url, county, phone, email, website_config, website_sections, theme_colors',
      )
      .eq('id', admin.schoolId)
      .single();

    if (error) {
      console.error('Website customizer load failed:', error.message);
      return NextResponse.json({ error: 'Could not load website settings.' }, { status: 500 });
    }

    return NextResponse.json({
      ...data,
      website_config: normalizeWebsiteConfig(data.website_config, {
        logo_url: data.logo_url,
        motto: data.motto,
        principal_welcome: data.principal_welcome,
        term_dates: data.term_dates,
        phone: data.phone,
        email: data.email,
      }),
    });
  } catch (error) {
    console.error('Website customizer load failed:', error);
    return NextResponse.json({ error: 'Could not load website settings.' }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const parsed = updateSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Website settings are invalid' },
      { status: 400 },
    );
  }

  try {
    const admin = await getStaffContext(['admin', 'principal']);
    if (admin.authorized === false) {
      return NextResponse.json({ error: admin.message }, { status: admin.status });
    }
    const membershipError = await verifyActiveAdmin(admin.schoolId, admin.userId);
    if (membershipError) return membershipError;

    const { data, error } = await createSupabaseAdminClient()
      .from('schools')
      .update({
        website_sections: parsed.data.website_sections,
        theme_colors: parsed.data.theme_colors,
        website_config: parsed.data.website_config,
        motto: parsed.data.website_config.motto || null,
        principal_welcome: parsed.data.website_config.principal_welcome || null,
        term_dates: parsed.data.website_config.term_dates || null,
        logo_url: parsed.data.website_config.logo_url || null,
        phone: parsed.data.website_config.phone || null,
        email: parsed.data.website_config.email || null,
        county: parsed.data.county || null,
      })
      .eq('id', admin.schoolId)
      .select(
        'id, name, slug, motto, principal_welcome, term_dates, logo_url, county, phone, email, website_config, website_sections, theme_colors',
      )
      .single();

    if (error) {
      console.error('Website customizer save failed:', error.message);
      return NextResponse.json({ error: 'Could not save website settings.' }, { status: 500 });
    }

    return NextResponse.json({
      ...data,
      website_config: normalizeWebsiteConfig(data.website_config, {
        logo_url: data.logo_url,
        motto: data.motto,
        principal_welcome: data.principal_welcome,
        term_dates: data.term_dates,
        phone: data.phone,
        email: data.email,
      }),
    });
  } catch (error) {
    console.error('Website customizer save failed:', error);
    return NextResponse.json({ error: 'Could not save website settings.' }, { status: 500 });
  }
}
