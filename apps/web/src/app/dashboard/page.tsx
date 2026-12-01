import Link from 'next/link';
import { ArrowUpRight, Globe, Users, Wallet } from 'lucide-react';
import { createServerSupabaseClient } from '../../lib/supabase-server';

export default async function DashboardPage() {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.auth.getUser();
  const schoolName =
    typeof data.user?.user_metadata.full_name === 'string'
      ? data.user.user_metadata.full_name
      : 'Administrator';

  const cards = [
    { title: 'Students & Streams', detail: 'Start by setting up your classes and learner records.', icon: Users, href: '/dashboard/students' },
    { title: 'Website Builder', detail: 'Choose your school colors and homepage sections.', icon: Globe, href: '/dashboard/website' },
    { title: 'Fee Ledger', detail: 'Your termly fee management workspace.', icon: Wallet, href: '/dashboard/fees' },
  ];

  return (
    <div className="mx-auto max-w-6xl">
      <p className="text-sm font-semibold text-[#D97706]">SCHOOL WORKSPACE</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">
        Welcome, {schoolName}
      </h1>
      <p className="mt-2 text-slate-600">
        Your Phase 1 workspace is ready. Set up your public website and school records to get started.
      </p>

      <section className="mt-8 rounded-2xl bg-[#0F172A] p-6 text-white sm:flex sm:items-center sm:justify-between sm:p-8">
        <div>
          <p className="text-sm font-semibold text-emerald-300">NEXT STEP</p>
          <h2 className="mt-2 text-xl font-bold">Make your school website your own</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-slate-300">
            Add your school colors and choose which sections families see on your public site.
          </p>
        </div>
        <Link
          href="/dashboard/website"
          className="mt-5 inline-flex shrink-0 items-center gap-2 rounded-lg bg-[#D97706] px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 sm:mt-0"
        >
          Open Website Builder <ArrowUpRight size={16} />
        </Link>
      </section>

      <div className="mt-7 grid gap-4 md:grid-cols-3">
        {cards.map(({ title, detail, icon: Icon, href }) => (
          <Link
            key={title}
            href={href}
            className="rounded-xl border border-slate-200 bg-white p-5 transition hover:border-emerald-300 hover:shadow-sm"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-[#065F46]">
              <Icon size={20} />
            </span>
            <h2 className="mt-4 font-bold text-[#0F172A]">{title}</h2>
            <p className="mt-1 text-sm leading-6 text-slate-600">{detail}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
