import type { MetadataRoute } from 'next';
import { createSupabaseAdminClient } from '../lib/supabase-admin';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const rootDomain = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'somaa.sokohubonline.co.ke')
    .toLowerCase()
    .replace(/\.$/, '');
  const baseUrl = `https://${rootDomain}`;

  const routes: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 1,
    },
    {
      url: `${baseUrl}/schools`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.95,
    },
  ];

  try {
    const supabase = createSupabaseAdminClient();
    const { data: schools, error } = await supabase
      .from('schools')
      .select('slug, custom_domain, created_at')
      .eq('is_active', true)
      .order('created_at', { ascending: false });

    if (!error && schools) {
      for (const school of schools) {
        if (!school.slug || school.slug.includes('localhost')) continue;
        const lastModified = school.created_at ? new Date(school.created_at) : new Date();

        routes.push({
          url: `${baseUrl}/sites/${encodeURIComponent(school.slug)}`,
          lastModified,
          changeFrequency: 'weekly',
          priority: 0.9,
        });

        if (school.custom_domain) {
          routes.push({
            url: `https://${school.custom_domain}`,
            lastModified,
            changeFrequency: 'weekly',
            priority: 0.9,
          });
        }
      }
    }
  } catch {
    // Keep root URL in sitemap if database query fails
  }

  return routes;
}
