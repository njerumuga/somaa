import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const rootDomain = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'somaa.sokohubonline.co.ke')
    .toLowerCase()
    .replace(/\.$/, '');
  const baseUrl = `https://${rootDomain}`;

  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/sites/'],
        disallow: ['/dashboard/', '/api/'],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
