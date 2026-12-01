import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';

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
  motto: z.string().trim().max(300),
  principal_welcome: z.string().trim().max(5000),
  term_dates: z.string().trim().max(2000),
  county: z.string().trim().max(80),
});

export async function GET() {
  try {
    const admin = await getStaffContext(['admin']);
    if (admin.authorized === false) {
      return NextResponse.json({ error: admin.message }, { status: admin.status });
    }

    const { data, error } = await createSupabaseAdminClient()
      .from('schools')
      .select(
        'name, slug, motto, principal_welcome, term_dates, county, website_sections, theme_colors',
      )
      .eq('id', admin.schoolId)
      .single();

    if (error) {
      console.error('Website customizer load failed:', error.message);
      return NextResponse.json({ error: 'Could not load website settings.' }, { status: 500 });
    }

    return NextResponse.json(data);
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
    return NextResponse.json({ error: 'Website settings are invalid.' }, { status: 400 });
  }

  try {
    const admin = await getStaffContext(['admin']);
    if (admin.authorized === false) {
      return NextResponse.json({ error: admin.message }, { status: admin.status });
    }

    const { data, error } = await createSupabaseAdminClient()
      .from('schools')
      .update({
        website_sections: parsed.data.website_sections,
        theme_colors: parsed.data.theme_colors,
        motto: parsed.data.motto || null,
        principal_welcome: parsed.data.principal_welcome || null,
        term_dates: parsed.data.term_dates || null,
        county: parsed.data.county || null,
      })
      .eq('id', admin.schoolId)
      .select(
        'name, slug, motto, principal_welcome, term_dates, county, website_sections, theme_colors',
      )
      .single();

    if (error) {
      console.error('Website customizer save failed:', error.message);
      return NextResponse.json({ error: 'Could not save website settings.' }, { status: 500 });
    }

    return NextResponse.json(data);
  } catch (error) {
    console.error('Website customizer save failed:', error);
    return NextResponse.json({ error: 'Could not save website settings.' }, { status: 500 });
  }
}
