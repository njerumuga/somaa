'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  canAccessFeature,
  getEffectiveSubscriptionStatus,
  requiredTierForFeature,
  TIER_PRICING_KES,
  type SubscriptionFeature,
  type SubscriptionStatus,
  type SubscriptionTier,
} from '@somaa/shared';

const routeFeatures: Array<[string, SubscriptionFeature]> = [
  ['/dashboard/fees/reminders', 'bulk_sms'],
  ['/dashboard/fees/suspense', 'mpesa_reconciliation'],
  ['/dashboard/settings', 'mpesa_reconciliation'],
  ['/dashboard/admissions', 'online_admissions'],
  ['/dashboard/welfare', 'sickbay_library'],
  ['/dashboard/payroll', 'payroll'],
  ['/dashboard/transport', 'live_bus_gps'],
  ['/dashboard/gate', 'gate_pickup'],
  ['/dashboard/group', 'campus_analytics'],
  ['/dashboard/website', 'website_builder'],
  ['/dashboard/students', 'students_streams'],
  ['/dashboard/attendance', 'attendance'],
  ['/dashboard/exams', 'exams_report_cards'],
  ['/dashboard/fees', 'manual_fee_ledger'],
];

export function SubscriptionAccess({
  children,
  tier,
  status,
  trialEndsAt,
}: {
  children: ReactNode;
  tier: SubscriptionTier;
  status: SubscriptionStatus;
  trialEndsAt: string | null;
}) {
  const pathname = usePathname();
  const feature = routeFeatures.find(([path]) => pathname === path || pathname.startsWith(`${path}/`))?.[1];
  if (!feature) return children;

  const effectiveStatus = getEffectiveSubscriptionStatus(status, trialEndsAt);
  if (canAccessFeature(tier, effectiveStatus, feature)) return children;

  const requiredTier = requiredTierForFeature(feature);
  const inactive = effectiveStatus === 'past_due' || effectiveStatus === 'suspended';
  return (
    <section className="mx-auto mt-8 max-w-3xl rounded-2xl border border-emerald-100 bg-white p-6 shadow-sm sm:p-8">
      <p className="text-sm font-bold uppercase tracking-wide text-[#D97706]">
        {inactive ? 'Subscription action required' : 'Plan upgrade required'}
      </p>
      <h1 className="mt-2 text-2xl font-bold text-[#0F172A]">
        {inactive
          ? 'Reactivate your Somaa subscription'
          : `${requiredTier[0].toUpperCase()}${requiredTier.slice(1)} plan feature`}
      </h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">
        {inactive
          ? 'This module is unavailable while your subscription is past due or suspended. Review billing to continue.'
          : `This module is included from the ${requiredTier} plan (KES ${TIER_PRICING_KES[requiredTier]} per active learner per term). Upgrade or renew to continue.`}
      </p>
      <Link
        href="/dashboard/billing"
        className="mt-5 inline-flex items-center rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
      >
        Manage plan and billing
      </Link>
    </section>
  );
}
