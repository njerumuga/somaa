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
  { href: '/dashboard', label: 'Overview', icon: ChartNoAxesCombined, roles: [] as StaffRole[] },
  { href: '/dashboard/billing', label: 'Subscription & Billing', icon: CreditCard, roles: ['admin', 'principal'] as StaffRole[] },
  { href: '/dashboard/website', label: 'Website Builder', icon: Globe, roles: ['admin', 'principal'] as StaffRole[] },
  { href: '/dashboard/students', label: 'Students & Streams', icon: Users, roles: ['admin', 'principal', 'teacher'] as StaffRole[] },
  { href: '/dashboard/admissions', label: 'Admissions', icon: ClipboardList, roles: ['admin', 'principal', 'bursar'] as StaffRole[] },
  { href: '/dashboard/exams', label: 'Exams & CBC', icon: BookOpenCheck, roles: ['admin', 'principal', 'teacher'] as StaffRole[] },
  { href: '/dashboard/timetable', label: 'Timetabler', icon: CalendarClock, roles: ['admin', 'principal', 'teacher'] as StaffRole[] },
  { href: '/dashboard/lesson-plans', label: 'Lesson Plans & Schemes', icon: FileText, roles: ['admin', 'principal', 'teacher'] as StaffRole[] },
  { href: '/dashboard/assessments', label: 'Assessments & AI Studio', icon: ClipboardCheck, roles: ['admin', 'principal', 'teacher'] as StaffRole[] },
  { href: '/dashboard/attendance', label: 'Attendance', icon: CalendarDays, roles: ['admin', 'principal', 'teacher'] as StaffRole[] },
  { href: '/dashboard/welfare', label: 'Sickbay & Library', icon: Stethoscope, roles: ['admin', 'principal', 'nurse', 'librarian'] as StaffRole[] },
  { href: '/dashboard/fees', label: 'Fee Ledger', icon: Wallet, roles: ['admin', 'principal', 'bursar'] as StaffRole[] },
  { href: '/dashboard/fees/suspense', label: 'M-Pesa Suspense', icon: Wallet, roles: ['admin', 'principal', 'bursar'] as StaffRole[] },
  { href: '/dashboard/settings', label: 'Gateway Settings', icon: Settings, roles: ['admin', 'principal', 'bursar'] as StaffRole[] },
  { href: '/dashboard/transport', label: 'Live Transport', icon: BusFront, roles: ['admin', 'principal', 'driver'] as StaffRole[] },
  { href: '/dashboard/gate', label: 'Gate Pickups', icon: ShieldCheck, roles: ['admin', 'principal', 'gate'] as StaffRole[] },
  { href: '/dashboard/payroll', label: 'Payroll', icon: Banknote, roles: ['admin', 'principal', 'bursar'] as StaffRole[] },
  { href: '/dashboard/group', label: 'Campus Group', icon: Building2, roles: ['admin', 'principal'] as StaffRole[] },
  { href: '/dashboard/staff', label: 'Staff & Roles', icon: Users, roles: ['admin', 'principal'] as StaffRole[] },
];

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
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                active
                  ? 'bg-emerald-50 text-[#065F46]'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-[#0F172A]'
              }`}
            >
              <Icon size={18} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{label}</span>
              {navigatingTo === href && (
                <span className="ml-auto h-2 w-2 animate-ping rounded-full bg-[#065F46]" />
              )}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-slate-100 p-3">
        {error && <p role="alert" className="mb-2 px-3 text-xs text-red-700">{error}</p>}
        <button
          type="button"
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50 hover:text-[#0F172A] disabled:opacity-60"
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
          <div className="h-full w-2/3 animate-pulse bg-[#065F46]" />
        </div>
      )}

      {/* Mobile sticky header (< 1024px) */}
      <header className="print:hidden sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur lg:hidden">
        <div className="min-w-0">
          <Link href="/dashboard" className="text-base font-extrabold tracking-tight text-[#0F172A]">
            Somaa<span className="text-[#065F46]">.co.ke</span>
          </Link>
          <p className="truncate text-xs text-slate-500">
            {schoolName} · <span className="font-medium text-slate-700">{activeItem?.label}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Open navigation menu"
          aria-expanded={mobileOpen}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100"
        >
          <Menu size={18} />
          <span>Menu</span>
        </button>
      </header>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="print:hidden fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="min-w-0">
                <Link
                  href="/dashboard"
                  onClick={() => setMobileOpen(false)}
                  className="text-lg font-extrabold tracking-tight text-[#0F172A]"
                >
                  Somaa<span className="text-[#065F46]">.co.ke</span>
                </Link>
                <p className="mt-1 truncate text-xs font-semibold text-slate-700">{schoolName}</p>
                <p className="text-[11px] capitalize text-slate-500">{role.replace('_', ' ')}</p>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X size={20} />
              </button>
            </div>
            {navContent}
          </aside>
        </div>
      )}

      {/* Desktop persistent sidebar (>= 1024px) */}
      <aside className="print:hidden hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-72 lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
        <div className="border-b border-slate-100 px-5 py-5">
          <Link href="/dashboard" className="text-lg font-extrabold tracking-tight text-[#0F172A]">
            Somaa<span className="text-[#065F46]">.co.ke</span>
          </Link>
          <p className="mt-3 truncate text-sm font-semibold text-slate-700">{schoolName}</p>
          <p className="mt-0.5 text-xs capitalize text-slate-500">{role.replace('_', ' ')}</p>
        </div>
        {navContent}
      </aside>
    </>
  );
}
