import type { Metadata } from 'next';
import Link from 'next/link';
import { createSupabaseAdminClient } from '../../lib/supabase-admin';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Partner Schools Directory | Somaa Kenya',
  description:
    'Browse official websites, admissions portals, and contact information for schools across Kenya powered by Somaa.',
};

export default async function SchoolsDirectoryPage() {
  const supabase = createSupabaseAdminClient();
  const { data: schools } = await supabase
    .from('schools')
    .select('id, name, slug, county, motto, logo_url')
    .eq('is_active', true)
    .order('name', { ascending: true });

  const visibleSchools = (schools ?? []).filter(
    (s) => s.slug && !s.slug.includes('localhost') && s.slug !== 'test',
  );

  return (
    <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <div className="max-w-2xl">
        <p className="text-xs font-bold uppercase tracking-wider text-[#D97706]">
          SOMAA SCHOOL NETWORK
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">
          Official School Portals in Kenya
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Find your school&apos;s official website, online admissions form, term dates, and parent portal.
        </p>
      </div>

      <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {visibleSchools.map((school) => (
          <Link
            key={school.id}
            href={`/sites/${encodeURIComponent(school.slug)}`}
            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-[#065F46] hover:shadow-md"
          >
            <div>
              <span className="inline-block rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-[#065F46]">
                {school.county ? `${school.county} County` : 'Kenya'}
              </span>
              <h2 className="mt-3 text-lg font-bold text-[#0F172A]">{school.name}</h2>
              {school.motto && (
                <p className="mt-1 line-clamp-2 text-xs italic text-slate-500">
                  &ldquo;{school.motto}&rdquo;
                </p>
              )}
            </div>
            <p className="mt-4 text-xs font-semibold text-[#065F46]">
              Visit Official School Portal →
            </p>
          </Link>
        ))}
      </div>
    </main>
  );
}
