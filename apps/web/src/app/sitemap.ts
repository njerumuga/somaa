import type { MetadataRoute } from 'next';
import { createPublicSupabaseClient } from '../lib/supabase';

export const revalidate = 3600;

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
  ];

  try {
    const supabase = createPublicSupabaseClient();
    const { data: schools } = await supabase
      .from('schools')
      .select('slug, custom_domain, updated_at')
      .eq('is_active', true)
      .order('updated_at', { ascending: false });

    for (const school of schools ?? []) {
      if (!school.slug) continue;
      const lastModified = school.updated_at ? new Date(school.updated_at) : new Date();

      // Primary clean subdomain URL
      routes.push({
        url: `https://${school.slug}.${rootDomain}`,
        lastModified,
        changeFrequency: 'weekly',
        priority: 0.9,
      });

      // Path-based fallback URL
      routes.push({
        url: `${baseUrl}/sites/${encodeURIComponent(school.slug)}`,
        lastModified,
        changeFrequency: 'weekly',
        priority: 0.8,
      });
    }
  } catch {
    // Return root sitemap safely if public query is temporarily unavailable
  }

  return routes;
}
