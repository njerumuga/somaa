import Link from 'next/link';
import {
  ArrowUpRight,
  Banknote,
  BookOpenCheck,
  BusFront,
  CalendarCheck,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Globe,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Users,
  Wallet,
} from 'lucide-react';
import { getEffectiveSubscriptionStatus } from '@somaa/shared';
import { createServerSupabaseClient } from '../../lib/supabase-server';
import { createSupabaseAdminClient } from '../../lib/supabase-admin';

function daysRemaining(dateIso: string | null | undefined): number {
  if (!dateIso) return 0;
  const end = Date.parse(dateIso);
  if (!Number.isFinite(end)) return 0;
  return Math.max(0, Math.ceil((end - Date.now()) / 86_400_000));
}

export default async function DashboardPage() {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.auth.getUser();
  const userName =
    typeof data.user?.user_metadata.full_name === 'string'
      ? data.user.user_metadata.full_name
      : 'Administrator';
  const role = typeof data.user?.app_metadata.role === 'string' ? data.user.app_metadata.role : 'admin';
  const schoolId = typeof data.user?.app_metadata.school_id === 'string' ? data.user.app_metadata.school_id : null;

  const adminDb = createSupabaseAdminClient();
  const todayIso = new Date().toISOString().slice(0, 10);

  const [schoolRes, learnersRes, staffRes, admissionsRes, attendanceRes] = schoolId
    ? await Promise.all([
        adminDb
          .from('schools')
          .select('name, slug, subscription_tier, subscription_status, trial_ends_at')
          .eq('id', schoolId)
          .maybeSingle(),
        adminDb
          .from('learners')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', schoolId)
          .eq('status', 'active'),
        adminDb
          .from('staff_profiles')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', schoolId),
        adminDb
          .from('admission_applications')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', schoolId)
          .eq('status', 'pending'),
        adminDb
          .from('attendance_records')
          .select('id', { count: 'exact', head: true })
          .eq('school_id', schoolId)
          .eq('attendance_date', todayIso)
          .eq('status', 'present'),
      ])
    : [null, null, null, null, null];

  const school = schoolRes?.data;
  const activeLearners = learnersRes?.count ?? 0;
  const staffCount = staffRes?.count ?? 1;
  const pendingAdmissions = admissionsRes?.count ?? 0;
  const presentToday = attendanceRes?.count ?? 0;

  const effectiveStatus = school
    ? getEffectiveSubscriptionStatus(school.subscription_status, school.trial_ends_at)
    : 'trialing';
  const trialDaysLeft = daysRemaining(school?.trial_ends_at);

  const cards =
    role === 'teacher'
      ? [
          { title: 'Students & Streams', detail: 'View your school’s learner roster and classes.', icon: Users, href: '/dashboard/students', accent: 'emerald' },
          { title: 'Attendance', detail: 'Record and review daily class roll call.', icon: CalendarCheck, href: '/dashboard/attendance', accent: 'emerald' },
          { title: 'Exams & CBC', detail: 'Enter and review CBC rubric assessments.', icon: BookOpenCheck, href: '/dashboard/exams', accent: 'amber' },
          { title: 'Collision-Free Timetabler', detail: 'Auto-generate conflict-free class schedules.', icon: CalendarDays, href: '/dashboard/timetable', accent: 'emerald' },
          { title: 'Lesson Plans & Schemes', detail: 'Prepare CBC lessons and termly records.', icon: ClipboardList, href: '/dashboard/lesson-plans', accent: 'amber' },
          { title: 'Assessments & AI Studio', detail: 'Generate and publish revision papers.', icon: ClipboardCheck, href: '/dashboard/assessments', accent: 'emerald' },
        ]
      : role === 'bursar'
        ? [
            { title: 'Fee Ledger', detail: 'Manage termly balances and parent receipts.', icon: Wallet, href: '/dashboard/fees', accent: 'emerald' },
            { title: 'M-Pesa Suspense', detail: 'Match unallocated mobile money payments.', icon: CreditCard, href: '/dashboard/fees/suspense', accent: 'amber' },
            { title: 'Admissions Queue', detail: 'Review incoming online learner applications.', icon: ClipboardList, href: '/dashboard/admissions', accent: 'emerald' },
            { title: 'Statutory Payroll', detail: 'Run NSSF, SHIF, Housing Levy & PAYE.', icon: Banknote, href: '/dashboard/payroll', accent: 'amber' },
          ]
        : role === 'nurse' || role === 'librarian'
          ? [{ title: 'Sickbay & Library', detail: 'Log clinic visits and book circulation.', icon: Stethoscope, href: '/dashboard/welfare', accent: 'emerald' }]
          : role === 'gate'
            ? [{ title: 'Gate Pickups', detail: 'Verify OTP guardian pickup security.', icon: ShieldCheck, href: '/dashboard/gate', accent: 'emerald' }]
            : role === 'driver'
              ? [{ title: 'Live Transport', detail: 'Stream live school bus GPS telemetry.', icon: BusFront, href: '/dashboard/transport', accent: 'emerald' }]
              : [
                  { title: 'Students & Streams', detail: 'Manage classes, streams, and learner profiles.', icon: Users, href: '/dashboard/students', accent: 'emerald' },
                  { title: 'Website Builder', detail: 'Customize school branding, gallery & public site.', icon: Globe, href: '/dashboard/website', accent: 'amber' },
                  { title: 'Fee Ledger & M-Pesa', detail: 'Track termly collections and instant receipts.', icon: Wallet, href: '/dashboard/fees', accent: 'emerald' },
                  { title: 'Daily Attendance', detail: 'Mark digital roll call with parent alerts.', icon: CalendarCheck, href: '/dashboard/attendance', accent: 'emerald' },
                  { title: 'Exams & CBC Reports', detail: 'Compute CBC rubrics and downloadable report cards.', icon: BookOpenCheck, href: '/dashboard/exams', accent: 'amber' },
                  { title: 'Subscription & Billing', detail: 'Manage your 30-day plan trial and learner seats.', icon: CreditCard, href: '/dashboard/billing', accent: 'emerald' },
                ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Top Frosted Greeting & Live Status Bar */}
      <div className="glass-panel relative overflow-hidden p-6 sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-gradient-to-br from-emerald-400/20 to-amber-300/20 blur-2xl"
        />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200/80 bg-white/80 px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#065F46] shadow-2xs">
              <Sparkles size={13} className="text-[#D97706]" />
              {school?.name ?? 'School Workspace'}
            </div>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#0F172A] sm:text-4xl">
              Welcome back, {userName}
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-6 text-slate-600">
              Everything running in real time across your classes, parent portal, and M-Pesa ledger.
            </p>
          </div>

          {school && (role === 'admin' || role === 'principal') && (
            <Link
              href="/dashboard/billing"
              className="glass-card-interactive flex shrink-0 items-center justify-between gap-4 px-4 py-3 sm:flex-col sm:items-end sm:justify-center"
            >
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold capitalize text-[#065F46]">
                {school.subscription_tier} · {effectiveStatus === 'trialing' ? `${trialDaysLeft}d trial left` : effectiveStatus}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                Manage plan <ArrowUpRight size={14} />
              </span>
            </Link>
          )}
        </div>

        {/* Live Telemetry Glass Pills */}
        <div className="relative mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-white/80 bg-white/65 p-3.5 backdrop-blur-md">
            <p className="text-xs font-medium text-slate-500">Active Learners</p>
            <p className="mt-1 text-2xl font-extrabold text-[#0F172A]">{activeLearners.toLocaleString('en-KE')}</p>
          </div>
          <div className="rounded-2xl border border-white/80 bg-white/65 p-3.5 backdrop-blur-md">
            <p className="text-xs font-medium text-slate-500">Present Today</p>
            <p className="mt-1 text-2xl font-extrabold text-[#065F46]">{presentToday.toLocaleString('en-KE')}</p>
          </div>
          <div className="rounded-2xl border border-white/80 bg-white/65 p-3.5 backdrop-blur-md">
            <p className="text-xs font-medium text-slate-500">Staff Accounts</p>
            <p className="mt-1 text-2xl font-extrabold text-[#0F172A]">{staffCount.toLocaleString('en-KE')}</p>
          </div>
          <div className="rounded-2xl border border-white/80 bg-white/65 p-3.5 backdrop-blur-md">
            <p className="text-xs font-medium text-slate-500">New Applications</p>
            <p className="mt-1 text-2xl font-extrabold text-[#D97706]">{pendingAdmissions.toLocaleString('en-KE')}</p>
          </div>
        </div>
      </div>

      {/* Hero Spotlight Banner */}
      {(role === 'admin' || role === 'principal' || !role) && (
        <section className="relative overflow-hidden rounded-3xl border border-white/20 bg-gradient-to-br from-[#0F172A] via-[#0B3B2E] to-[#065F46] p-6 text-white shadow-xl shadow-emerald-950/15 sm:flex sm:items-center sm:justify-between sm:p-8">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-12 right-12 h-48 w-48 rounded-full bg-amber-400/20 blur-2xl"
          />
          <div className="relative">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-300">PUBLIC SCHOOL PORTAL</p>
            <h2 className="mt-2 text-xl font-extrabold sm:text-2xl">Make your school website stand out</h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-emerald-100/85">
              Customize your school crest, colors, photo gallery, and online admissions form for parents on mobile.
            </p>
          </div>
          <Link
            href="/dashboard/website"
            className="relative mt-5 inline-flex shrink-0 items-center gap-2 rounded-xl bg-gradient-to-r from-[#D97706] to-amber-500 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-amber-950/25 transition hover:brightness-105 active:scale-95 sm:mt-0"
          >
            Open Website Builder <ArrowUpRight size={17} />
          </Link>
        </section>
      )}

      {/* Quick-Launch Glass Module Cards */}
      <div>
        <div className="mb-3.5 flex items-center justify-between px-1">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">Quick Launch</h2>
          <span className="text-xs text-slate-500">Tap any workspace</span>
        </div>
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map(({ title, detail, icon: Icon, href, accent }) => (
            <Link key={title} href={href} className="glass-card-interactive group p-5">
              <div className="flex items-start justify-between gap-3">
                <span
                  className={`flex h-11 w-11 items-center justify-center rounded-2xl border border-white/80 shadow-2xs transition group-hover:scale-105 ${
                    accent === 'amber'
                      ? 'bg-amber-500/12 text-[#D97706]'
                      : 'bg-emerald-500/12 text-[#065F46]'
                  }`}
                >
                  <Icon size={21} />
                </span>
                <span className="rounded-full bg-white/70 p-1.5 text-slate-400 transition group-hover:bg-emerald-500/10 group-hover:text-[#065F46]">
                  <ArrowUpRight size={15} />
                </span>
              </div>
              <h3 className="mt-4 text-base font-bold text-[#0F172A]">{title}</h3>
              <p className="mt-1 text-sm leading-6 text-slate-600">{detail}</p>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
