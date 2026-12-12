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
  Settings,
  ShieldCheck,
  Stethoscope,
  BusFront,
  Wallet,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import type { StaffRole } from '@somaa/shared';
import { createBrowserSupabaseClient } from '../../../lib/supabase-browser';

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
  const [error, setError] = useState('');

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

  return (
    <aside className="print:hidden flex w-full shrink-0 flex-col border-b border-slate-200 bg-white lg:min-h-screen lg:w-72 lg:border-b-0 lg:border-r">
      <div className="border-b border-slate-100 px-5 py-5">
        <Link href="/dashboard" className="text-lg font-extrabold tracking-tight text-[#0F172A]">
          Somaa<span className="text-[#065F46]">.co.ke</span>
        </Link>
        <p className="mt-3 truncate text-sm font-semibold text-slate-700">{schoolName}</p>
        <p className="mt-0.5 text-xs capitalize text-slate-500">{role.replace('_', ' ')}</p>
      </div>

      <nav aria-label="Dashboard" className="flex gap-1 overflow-x-auto p-3 lg:flex-1 lg:flex-col lg:overflow-visible">
        {navigation.filter(({ roles }) => roles.length === 0 || roles.includes(role)).filter(({ href }) => {
          if (role === 'teacher') {
            return ['/dashboard', '/dashboard/students', '/dashboard/timetable', '/dashboard/attendance', '/dashboard/exams', '/dashboard/lesson-plans', '/dashboard/assessments'].includes(href);
          }
          if (role === 'bursar') {
            return ['/dashboard', '/dashboard/admissions', '/dashboard/fees', '/dashboard/fees/suspense', '/dashboard/payroll'].includes(href);
          }
          if (role === 'staff') return href === '/dashboard';
          return true;
        }).map(({ href, label, icon: Icon }) => {
          const active = pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`));
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={`flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                active
                  ? 'bg-emerald-50 text-[#065F46]'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-[#0F172A]'
              }`}
            >
              <Icon size={18} aria-hidden="true" />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="px-3 pb-4">
        {error && <p role="alert" className="mb-2 px-3 text-xs text-red-700">{error}</p>}
        <button
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50 hover:text-[#0F172A] disabled:opacity-60"
          onClick={signOut}
          disabled={signingOut}
        >
          <LogOut size={18} aria-hidden="true" />
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
    </aside>
  );
}
