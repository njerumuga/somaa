import Link from 'next/link';
import { ArrowRight, Globe, ShieldCheck, Smartphone, Sparkles, Wallet } from 'lucide-react';

export default function SomaaLandingPage() {
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'somaa.sokohubonline.co.ke';
  return (
    <main className="relative flex min-h-screen flex-col justify-between overflow-x-hidden">
      {/* Ambient decorative glow */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="absolute -left-24 -top-24 h-80 w-80 rounded-full bg-emerald-400/20 blur-3xl" />
        <div className="absolute right-0 top-1/4 h-72 w-72 rounded-full bg-amber-300/20 blur-3xl" />
      </div>

      <header className="glass-bar sticky top-0 z-30 border-b px-4 py-3.5 sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#065F46] to-emerald-700 font-extrabold text-white shadow-sm">
              S
            </div>
            <span className="text-xl font-extrabold tracking-tight text-[#0F172A]">
              Somaa<span className="text-[#065F46]">.co.ke</span>
            </span>
          </div>
          <div className="flex items-center gap-2.5 sm:gap-4">
            <Link
              href="/login"
              className="rounded-xl px-3.5 py-2 text-sm font-semibold text-slate-700 transition hover:bg-white/70 hover:text-[#0F172A]"
            >
              Portal Login
            </Link>
            <Link
              href="/onboarding"
              className="rounded-xl bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 active:scale-[0.98]"
            >
              Launch School
            </Link>
          </div>
        </div>
      </header>

      <section className="mx-auto w-full max-w-5xl px-4 py-12 text-center sm:px-6 sm:py-20">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-white/75 px-3.5 py-1.5 text-xs font-semibold text-[#065F46] shadow-2xs backdrop-blur-md">
          <Sparkles size={14} className="text-[#D97706]" />
          Built for Kenyan Primary, Junior &amp; Secondary Schools
        </span>

        <h1 className="mt-6 text-3xl font-extrabold tracking-tight text-[#0F172A] sm:text-5xl sm:leading-[1.12]">
          Run Your Entire School, M-Pesa Fees &amp; Website in One Place.
        </h1>

        <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
          Instant school website on{' '}
          <code className="rounded-md bg-white/80 px-2 py-0.5 font-semibold text-[#065F46] ring-1 ring-emerald-200/70">
            yourschool.{rootDomain}
          </code>
          , automated M-Pesa reconciliation, CBC grading, and a WhatsApp parent portal.
        </p>

        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row sm:gap-4">
          <Link
            href="/onboarding"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#065F46] to-emerald-700 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-emerald-900/15 transition hover:opacity-95 active:scale-[0.99] sm:text-base"
          >
            Start 30-Day Free Trial <ArrowRight size={18} />
          </Link>
          <Link
            href="/login"
            className="glass-card inline-flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-semibold text-[#0F172A] transition hover:bg-white/90 active:scale-[0.99] sm:text-base"
          >
            Parent, Student &amp; Staff Login
          </Link>
        </div>

        <div className="mt-12 grid gap-4 text-left sm:grid-cols-3">
          <div className="glass-card p-5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-[#065F46]">
              <Wallet size={20} />
            </span>
            <h2 className="mt-3.5 font-bold text-[#0F172A]">Instant M-Pesa Ledger</h2>
            <p className="mt-1.5 text-sm leading-6 text-slate-600">
              STK Push &amp; Paybill auto-matching with instant digital receipts for parents.
            </p>
          </div>
          <div className="glass-card p-5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 text-[#D97706]">
              <Globe size={20} />
            </span>
            <h2 className="mt-3.5 font-bold text-[#0F172A]">Official School Website</h2>
            <p className="mt-1.5 text-sm leading-6 text-slate-600">
              Live public portal with online admissions, fee structures, and Google indexing.
            </p>
          </div>
          <div className="glass-card p-5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-[#065F46]">
              <Smartphone size={20} />
            </span>
            <h2 className="mt-3.5 font-bold text-[#0F172A]">Mobile-First CBC &amp; Gate</h2>
            <p className="mt-1.5 text-sm leading-6 text-slate-600">
              Built for phones—enter CBC rubrics, track buses, and verify gate pickups on the go.
            </p>
          </div>
        </div>
      </section>

      <footer className="glass-bar border-t py-5 text-center text-xs text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck size={14} className="text-[#065F46]" />
          Somaa Technologies Kenya &bull; ODPC Data Protection Compliant
        </span>
      </footer>
    </main>
  );
}
