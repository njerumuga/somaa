import Link from 'next/link';
import { ArrowUpRight, BookOpenCheck, CalendarCheck, CalendarDays,
  ClipboardList, Globe, Users, Wallet, Banknote } from 'lucide-react';
import { createServerSupabaseClient } from '../../lib/supabase-server';

export default async function DashboardPage() {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.auth.getUser();
  const schoolName =
    typeof data.user?.user_metadata.full_name === 'string'
      ? data.user.user_metadata.full_name
      : 'Administrator';
  const role = data.user?.app_metadata.role;

  const cards =
    role === 'teacher'
      ? [
          { title: 'Students & Streams', detail: 'View your school’s learner roster and classes.', icon: Users, href: '/dashboard/students' },
          { title: 'Attendance', detail: 'Record and review daily attendance.', icon: CalendarCheck, href: '/dashboard/attendance' },
          { title: 'Exams & CBC', detail: 'Enter and review learner assessments.', icon: BookOpenCheck, href: '/dashboard/exams' },
          { title: 'Collision-Free Timetabler', detail: 'Manage bell times, breaks, games, and auto-generate conflict-free class schedules.', icon: CalendarDays, href: '/dashboard/timetable' },
          { title: 'Lesson Plans & Schemes', detail: 'Prepare CBC lessons and termly teaching records.', icon: ClipboardList, href: '/dashboard/lesson-plans' },
          { title: 'Assessments & AI Studio', detail: 'Generate, edit, publish, and release revision papers.', icon: ClipboardList, href: '/dashboard/assessments' },
        ]
      : role === 'bursar'
        ? [
            { title: 'Admissions', detail: 'View the school’s online application queue.', icon: ClipboardList, href: '/dashboard/admissions' },
            { title: 'Fee Ledger', detail: 'Manage term fees and payment records.', icon: Wallet, href: '/dashboard/fees' },
            { title: 'Payroll', detail: 'Manage staff payroll records.', icon: Banknote, href: '/dashboard/payroll' },
          ]
        : role === 'staff'
          ? []
          : role === 'nurse' || role === 'librarian'
            ? [{ title: 'Sickbay & Library', detail: 'Open your school welfare workspace.', icon: Users, href: '/dashboard/welfare' }]
            : role === 'gate'
              ? [{ title: 'Gate Pickups', detail: 'Open secure gate pickup records.', icon: CalendarCheck, href: '/dashboard/gate' }]
              : role === 'driver'
                ? [{ title: 'Live Transport', detail: 'Open the school transport workspace.', icon: CalendarCheck, href: '/dashboard/transport' }]
                : role === 'admin' || role === 'principal' || !role
                  ? [
                      { title: 'Students & Streams', detail: 'Start by setting up your classes and learner records.', icon: Users, href: '/dashboard/students' },
                      { title: 'Website Builder', detail: 'Choose your school colors and homepage sections.', icon: Globe, href: '/dashboard/website' },
                      { title: 'Fee Ledger', detail: 'Your termly fee management workspace.', icon: Wallet, href: '/dashboard/fees' },
                    ]
                  : [];

  return (
    <div className="mx-auto max-w-6xl">
      <p className="text-sm font-semibold text-[#D97706]">SCHOOL WORKSPACE</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">
        Welcome, {schoolName}
      </h1>
      <p className="mt-2 text-slate-600">
        Your Phase 1 workspace is ready. Set up your public website and school records to get started.
      </p>

      {(role === 'admin' || role === 'principal' || !role) && (
        <section className="mt-7 rounded-2xl border border-white/15 bg-gradient-to-br from-[#0F172A] via-slate-900 to-[#065F46] p-6 text-white shadow-xl shadow-slate-900/10 sm:flex sm:items-center sm:justify-between sm:p-8">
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
      )}

      <div className="mt-7 grid gap-4 md:grid-cols-3">
        {cards.map(({ title, detail, icon: Icon, href }) => (
          <Link
            key={title}
            href={href}
            className="glass-card group p-5 transition hover:-translate-y-0.5 hover:border-emerald-300/80 hover:bg-white/90 active:scale-[0.99]"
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
