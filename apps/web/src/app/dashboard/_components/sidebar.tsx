'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BookOpenCheck,
  Banknote,
  Building2,
  CalendarClock,
  CalendarDays,
  ChartNoAxesCombined,
  ClipboardList,
  CreditCard,
  ClipboardCheck,
  FileText,
  Globe,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Stethoscope,
  BusFront,
  Wallet,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { StaffRole } from '@somaa/shared';
import { createBrowserSupabaseClient } from '../../../lib/supabase-browser';
import { canRoleAccessDashboardPath } from '../../../lib/role-routes';

const navigation = [
  { href: '/dashboard', label: 'Overview', shortLabel: 'Home', icon: ChartNoAxesCombined, roles: [] as StaffRole[] },
  { href: '/dashboard/billing', label: 'Subscription & Billing', shortLabel: 'Billing', icon: CreditCard, roles: ['admin', 'principal'] as StaffRole[] },
  { href: '/dashboard/website', label: 'Website Builder', shortLabel: 'Website', icon: Globe, roles: ['admin', 'principal'] as StaffRole[] },
  { href: '/dashboard/students', label: 'Students & Streams', shortLabel: 'Students', icon: Users, roles: ['admin', 'principal', 'teacher'] as StaffRole[] },
  { href: '/dashboard/admissions', label: 'Admissions', shortLabel: 'Admissions', icon: ClipboardList, roles: ['admin', 'principal', 'bursar'] as StaffRole[] },
  { href: '/dashboard/exams', label: 'Exams & CBC', shortLabel: 'Exams', icon: BookOpenCheck, roles: ['admin', 'principal', 'teacher'] as StaffRole[] },
  { href: '/dashboard/timetable', label: 'Timetabler', shortLabel: 'Timetable', icon: CalendarClock, roles: ['admin', 'principal', 'teacher'] as StaffRole[] },
  { href: '/dashboard/lesson-plans', label: 'Lesson Plans & Schemes', shortLabel: 'Lessons', icon: FileText, roles: ['admin', 'principal', 'teacher'] as StaffRole[] },
  { href: '/dashboard/assessments', label: 'Assessments & AI Studio', shortLabel: 'AI Studio', icon: ClipboardCheck, roles: ['admin', 'principal', 'teacher'] as StaffRole[] },
  { href: '/dashboard/attendance', label: 'Attendance', shortLabel: 'Attendance', icon: CalendarDays, roles: ['admin', 'principal', 'teacher'] as StaffRole[] },
  { href: '/dashboard/welfare', label: 'Sickbay & Library', shortLabel: 'Welfare', icon: Stethoscope, roles: ['admin', 'principal', 'nurse', 'librarian'] as StaffRole[] },
  { href: '/dashboard/fees', label: 'Fee Ledger', shortLabel: 'Fees', icon: Wallet, roles: ['admin', 'principal', 'bursar'] as StaffRole[] },
  { href: '/dashboard/fees/suspense', label: 'M-Pesa Suspense', shortLabel: 'Suspense', icon: Wallet, roles: ['admin', 'principal', 'bursar'] as StaffRole[] },
  { href: '/dashboard/settings', label: 'Gateway Settings', shortLabel: 'Settings', icon: Settings, roles: ['admin', 'principal', 'bursar'] as StaffRole[] },
  { href: '/dashboard/transport', label: 'Live Transport', shortLabel: 'Transport', icon: BusFront, roles: ['admin', 'principal', 'driver'] as StaffRole[] },
  { href: '/dashboard/gate', label: 'Gate Pickups', shortLabel: 'Gate', icon: ShieldCheck, roles: ['admin', 'principal', 'gate'] as StaffRole[] },
  { href: '/dashboard/payroll', label: 'Payroll', shortLabel: 'Payroll', icon: Banknote, roles: ['admin', 'principal', 'bursar'] as StaffRole[] },
  { href: '/dashboard/group', label: 'Campus Group', shortLabel: 'Campuses', icon: Building2, roles: ['admin', 'principal'] as StaffRole[] },
  { href: '/dashboard/staff', label: 'Staff & Roles', shortLabel: 'Staff', icon: Users, roles: ['admin', 'principal'] as StaffRole[] },
];

const ROLE_DOCK_HREFS: Record<StaffRole, readonly string[]> = {
  admin: ['/dashboard', '/dashboard/students', '/dashboard/attendance', '/dashboard/fees'],
  principal: ['/dashboard', '/dashboard/students', '/dashboard/attendance', '/dashboard/fees'],
  teacher: ['/dashboard', '/dashboard/students', '/dashboard/attendance', '/dashboard/exams'],
  bursar: ['/dashboard', '/dashboard/fees', '/dashboard/fees/suspense', '/dashboard/payroll'],
  nurse: ['/dashboard', '/dashboard/welfare'],
  librarian: ['/dashboard', '/dashboard/welfare'],
  gate: ['/dashboard', '/dashboard/gate'],
  driver: ['/dashboard', '/dashboard/transport'],
  staff: ['/dashboard'],
};

export function DashboardSidebar({ schoolName, role }: { schoolName: string; role: StaffRole }) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [navigatingTo, setNavigatingTo] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setMobileOpen(false);
    setNavigatingTo(null);
    if (pathname && !canRoleAccessDashboardPath(role, pathname)) {
      router.replace('/dashboard');
    }
  }, [pathname, role, router]);

  async function signOut() {
    setSigningOut(true);
    setError('');
    try {
      const { error: signOutError } = await createBrowserSupabaseClient().auth.signOut();
      if (signOutError) {
        setError('Could not sign out. Please try again.');
        return;
      }
      router.replace('/login');
      router.refresh();
    } catch {
      setError('Could not reach Somaa. Please try again.');
    } finally {
      setSigningOut(false);
    }
  }

  const visibleLinks = navigation
    .filter(({ roles }) => roles.length === 0 || roles.includes(role))
    .filter(({ href }) => canRoleAccessDashboardPath(role, href));

  const activeItem =
    visibleLinks.find(
      ({ href }) => pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`)),
    ) ?? visibleLinks[0];

  const dockHrefs = ROLE_DOCK_HREFS[role] ?? ['/dashboard'];
  const dockLinks = dockHrefs
    .map((href) => visibleLinks.find((item) => item.href === href))
    .filter((item): item is (typeof visibleLinks)[number] => Boolean(item));

  const navContent = (
    <>
      <nav aria-label="Dashboard" className="flex-1 space-y-1 overflow-y-auto p-3">
        {visibleLinks.map(({ href, label, icon: Icon }) => {
          const active =
            navigatingTo === href ||
            (!navigatingTo &&
              (pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`))));
          return (
            <Link
              key={href}
              href={href}
              prefetch={true}
              onClick={() => {
                if (href !== pathname) setNavigatingTo(href);
                setMobileOpen(false);
              }}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition active:scale-[0.99] ${
                active
                  ? 'bg-gradient-to-r from-[#065F46] to-emerald-700 text-white shadow-sm shadow-emerald-900/15'
                  : 'text-slate-700 hover:bg-white/80 hover:text-[#0F172A]'
              }`}
            >
              <Icon size={18} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{label}</span>
              {navigatingTo === href && (
                <span className="ml-auto h-2 w-2 animate-ping rounded-full bg-amber-300" />
              )}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-white/70 p-3">
        {error && <p role="alert" className="mb-2 px-3 text-xs text-red-700">{error}</p>}
        <button
          type="button"
          className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-red-50/80 hover:text-red-700 disabled:opacity-60"
          onClick={signOut}
          disabled={signingOut}
        >
          <LogOut size={18} aria-hidden="true" />
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
    </>
  );

  return (
    <>
      {/* Top progress bar during route transition */}
      {navigatingTo && (
        <div className="fixed inset-x-0 top-0 z-50 h-1 overflow-hidden bg-emerald-100">
          <div className="h-full w-2/3 animate-pulse bg-gradient-to-r from-[#065F46] via-emerald-500 to-[#D97706]" />
        </div>
      )}

      {/* Mobile sticky frosted header (< 1024px) */}
      <header className="glass-bar print:hidden sticky top-0 z-30 flex items-center justify-between gap-3 border-b px-4 py-3 lg:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#065F46] to-emerald-700 text-xs font-extrabold text-white shadow-xs">
            S
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-[#0F172A]">{schoolName}</p>
            <p className="truncate text-[11px] font-medium text-[#065F46]">{activeItem?.label}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Open navigation menu"
          aria-expanded={mobileOpen}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/80 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-800 shadow-2xs backdrop-blur-md transition active:scale-95"
        >
          <Menu size={16} className="text-[#065F46]" />
          <span>All Modules</span>
        </button>
      </header>

      {/* Mobile thumb-zone frosted Bottom Navigation Dock (< 1024px) */}
      <nav
        aria-label="Quick navigation"
        className="print:hidden fixed inset-x-0 bottom-0 z-30 border-t border-white/80 bg-white/85 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-8px_30px_rgba(15,23,42,0.08)] backdrop-blur-2xl lg:hidden"
      >
        <div className="mx-auto flex max-w-md items-center justify-around gap-1">
          {dockLinks.map(({ href, shortLabel, icon: Icon }) => {
            const active =
              navigatingTo === href ||
              (!navigatingTo &&
                (pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`))));
            return (
              <Link
                key={href}
                href={href}
                prefetch={true}
                onClick={() => {
                  if (href !== pathname) setNavigatingTo(href);
                }}
                className={`flex min-w-0 flex-1 flex-col items-center justify-center rounded-xl py-1.5 text-[11px] font-semibold transition active:scale-95 ${
                  active
                    ? 'bg-emerald-500/12 text-[#065F46]'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon size={19} strokeWidth={active ? 2.3 : 1.9} />
                <span className="mt-0.5 truncate">{shortLabel}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex min-w-0 flex-1 flex-col items-center justify-center rounded-xl py-1.5 text-[11px] font-semibold text-slate-500 transition hover:text-slate-800 active:scale-95"
          >
            <Menu size={19} />
            <span className="mt-0.5 truncate">Menu</span>
          </button>
        </div>
      </nav>

      {/* Mobile slide-over frosted drawer */}
      {mobileOpen && (
        <div className="print:hidden fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-76 max-w-[85vw] flex-col border-r border-white/80 bg-white/90 shadow-2xl backdrop-blur-2xl">
            <div className="flex items-center justify-between border-b border-white/70 px-5 py-4">
              <div className="min-w-0">
                <Link
                  href="/dashboard"
                  onClick={() => setMobileOpen(false)}
                  className="text-lg font-extrabold tracking-tight text-[#0F172A]"
                >
                  Somaa<span className="text-[#065F46]">.co.ke</span>
                </Link>
                <p className="mt-1 truncate text-xs font-semibold text-slate-800">{schoolName}</p>
                <span className="mt-1 inline-block rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-[#065F46]">
                  {role.replace('_', ' ')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="rounded-xl border border-slate-200/80 bg-white/80 p-2 text-slate-600 hover:bg-white"
              >
                <X size={18} />
              </button>
            </div>
            {navContent}
          </aside>
        </div>
      )}

      {/* Desktop persistent frosted sidebar (>= 1024px) */}
      <aside className="print:hidden hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-72 lg:shrink-0 lg:flex-col lg:border-r lg:border-white/80 lg:bg-white/70 lg:backdrop-blur-2xl">
        <div className="border-b border-white/70 px-5 py-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#065F46] to-emerald-700 text-xs font-extrabold text-white shadow-xs">
              S
            </div>
            <Link href="/dashboard" className="text-lg font-extrabold tracking-tight text-[#0F172A]">
              Somaa<span className="text-[#065F46]">.co.ke</span>
            </Link>
          </div>
          <p className="mt-3.5 truncate text-sm font-bold text-slate-800">{schoolName}</p>
          <span className="mt-1 inline-block rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-[#065F46]">
            {role.replace('_', ' ')}
          </span>
        </div>
        {navContent}
      </aside>
    </>
  );
}
