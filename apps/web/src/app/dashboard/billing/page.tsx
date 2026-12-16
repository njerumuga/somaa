'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  canAccessFeature,
  getEffectiveSubscriptionStatus,
  TIER_PRICING_KES,
  type SubscriptionFeature,
  type SubscriptionStatus,
  type SubscriptionTier,
} from '@somaa/shared';
import { BadgeCheck, LoaderCircle, Smartphone } from 'lucide-react';

interface SaaSInvoice {
  id: string;
  term_id: string;
  invoice_number: string;
  tier: SubscriptionTier;
  learner_count: number;
  rate_per_learner: number;
  amount_kes: number;
  status: 'unpaid' | 'paid' | 'void';
  mpesa_receipt: string | null;
  paid_at: string | null;
  due_date: string;
  created_at: string;
  checkout_request_id: string | null;
}

interface BillingData {
  school: {
    name: string;
    slug: string;
    subscription_tier: SubscriptionTier;
    subscription_status: SubscriptionStatus;
    trial_ends_at: string;
  };
  activeLearnerCount: number;
  minBillableLearners: number;
  seatSummary: {
    effectiveStatus: SubscriptionStatus;
    activeLearnerCount: number;
    paidLearnersThisTerm: number;
    maxAllowedLearners: number;
    remainingSeats: number;
    billableLearners: number;
    additionalLearnersToPay: number;
    isTopUp: boolean;
  };
  currentTerm: {
    id: string;
    academic_year: number;
    term_number: 1 | 2 | 3;
    start_date: string;
    end_date: string;
  } | null;
  rates: typeof TIER_PRICING_KES;
  invoices: SaaSInvoice[];
}

const TIER_DETAILS: Array<{
  tier: SubscriptionTier;
  summary: string;
  features: Array<[SubscriptionFeature, string]>;
}> = [
  {
    tier: 'starter',
    summary: 'Core school operations and a public school website.',
    features: [
      ['website_builder', 'Website builder'],
      ['students_streams', 'Students and streams'],
      ['attendance', 'Attendance'],
      ['exams_report_cards', 'CBC exams and report cards'],
      ['manual_fee_ledger', 'Manual fee ledger'],
    ],
  },
  {
    tier: 'growth',
    summary: 'Automated parent communications and school operations.',
    features: [
      ['mpesa_reconciliation', 'Daraja M-Pesa reconciliation'],
      ['whatsapp_parent_bot', 'WhatsApp parent bot'],
      ['online_admissions', 'Online admissions'],
      ['bulk_sms', 'Bulk SMS'],
      ['sickbay_library', 'Sickbay and library'],
      ['payroll', 'Statutory payroll'],
    ],
  },
  {
    tier: 'enterprise',
    summary: 'Advanced campus, transport, and gate security tools.',
    features: [
      ['custom_domain', 'Custom .ac.ke domain mapping'],
      ['live_bus_gps', 'Live bus GPS telemetry'],
      ['gate_pickup', 'OTP gate pickup security'],
      ['campus_analytics', 'Multi-campus analytics'],
    ],
  },
];

function kes(value: number) {
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);
}

function daysUntil(value: string) {
  const end = new Date(`${value.slice(0, 10)}T23:59:59+03:00`).getTime();
  return Math.max(0, Math.ceil((end - Date.now()) / 86_400_000));
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
    timeZone: 'Africa/Nairobi',
  }).format(new Date(value));
}

export default function BillingPage() {
  const router = useRouter();
  const [data, setData] = useState<BillingData | null>(null);
  const [selectedTier, setSelectedTier] = useState<SubscriptionTier | null>(null);
  const [customSeats, setCustomSeats] = useState<string>('');
  const [switchingPlan, setSwitchingPlan] = useState(false);
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    const response = await fetch('/api/dashboard/billing', { cache: 'no-store' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load subscription billing.');
    setData(result);
  }, []);

  useEffect(() => {
    let active = true;
    void loadData()
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load subscription billing.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadData]);

  const hasPendingInvoice = data?.invoices.some(
    (invoice) => invoice.status === 'unpaid' && Boolean(invoice.checkout_request_id),
  ) ?? false;

  useEffect(() => {
    if (!hasPendingInvoice) return;
    const intervalId = window.setInterval(() => {
      void loadData().catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : 'Could not refresh payment status.');
      });
    }, 10_000);
    return () => window.clearInterval(intervalId);
  }, [hasPendingInvoice, loadData]);

  async function switchTrialPlan(tier: SubscriptionTier) {
    setSwitchingPlan(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/billing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not switch trial plan.');
      setSelectedTier(tier);
      setNotice(`Your 1-month free trial is now on the ${tier.toUpperCase()} plan — all ${tier} modules are unlocked.`);
      await loadData();
      router.refresh();
    } catch (switchError: unknown) {
      setError(switchError instanceof Error ? switchError.message : 'Could not switch trial plan.');
    } finally {
      setSwitchingPlan(false);
    }
  }

  async function paySubscription(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const tier = selectedTier ?? data?.school.subscription_tier;
    if (!tier) return;
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier, phone, learnerCount: payableSeats }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not start the subscription payment.');
      setNotice(`${result.message} Invoice ${result.invoiceNumber}: ${kes(result.amountKes)} for ${result.learnerCount} active learners.`);
      await loadData();
    } catch (paymentError: unknown) {
      setError(paymentError instanceof Error ? paymentError.message : 'Could not start the subscription payment.');
      await loadData().catch(() => {});
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="flex items-center justify-center gap-2 p-16 text-sm text-slate-500"><LoaderCircle className="animate-spin" size={18} /> Loading subscription billing…</div>;
  }
  if (!data) {
    return <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error || 'Could not load subscription billing.'}</p>;
  }

  const effectiveStatus = getEffectiveSubscriptionStatus(data.school.subscription_status, data.school.trial_ends_at);
  const currentTermDueDate = data.currentTerm?.end_date ?? null;
  const currentTermDaysLeft = currentTermDueDate ? daysUntil(currentTermDueDate) : null;
  const currentRate = TIER_PRICING_KES[data.school.subscription_tier];
  const activeSelectedTier = selectedTier ?? data.school.subscription_tier;
  const isSamePlanTopUp =
    data.seatSummary.isTopUp && data.school.subscription_tier === activeSelectedTier;
  const minSeatsRequired = isSamePlanTopUp
    ? Math.max(data.minBillableLearners, data.seatSummary.additionalLearnersToPay)
    : data.seatSummary.billableLearners;
  const parsedCustomSeats = Number.parseInt(customSeats, 10);
  const payableSeats = Number.isFinite(parsedCustomSeats) && parsedCustomSeats >= minSeatsRequired
    ? parsedCustomSeats
    : minSeatsRequired;
  const payableAmountKes = payableSeats * TIER_PRICING_KES[activeSelectedTier];

  return (
    <div className="mx-auto max-w-7xl">
      <p className="text-sm font-semibold text-[#D97706]">SOMAA ACCOUNT</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Subscription &amp; billing</h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
        Manage your plan and pay Somaa's termly subscription by M-Pesa. Only active learners are counted (minimum 50 learner seats per term) — teachers and non-teaching staff are always unlimited and free.
      </p>

      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <section className="mt-6 grid gap-4 lg:grid-cols-3">
        <div className="glass-card p-5">
          <p className="text-sm font-medium text-slate-500">Current plan</p>
          <div className="mt-2 flex items-center justify-between gap-3">
            <h2 className="text-2xl font-bold capitalize text-[#0F172A]">{data.school.subscription_tier}</h2>
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold capitalize text-emerald-800">{effectiveStatus.replace('_', ' ')}</span>
          </div>
          <p className="mt-2 text-sm text-slate-600">{kes(currentRate)} per active learner per term</p>
        </div>
        <div className="glass-card p-5">
          <p className="text-sm font-medium text-slate-500">Active learners &amp; unlocked seats</p>
          <p className="mt-2 text-2xl font-bold text-[#0F172A]">
            {data.activeLearnerCount.toLocaleString('en-KE')}
            <span className="ml-2 text-sm font-medium text-slate-500">
              / {data.seatSummary.maxAllowedLearners.toLocaleString('en-KE')} max seats
            </span>
          </p>
          <p className="mt-2 text-xs text-slate-600">
            Billable seats: {data.seatSummary.billableLearners} (min {data.minBillableLearners}) · <span className="font-semibold text-[#065F46]">Staff unlimited &amp; free</span>
          </p>
        </div>
        <div className="glass-card p-5">
          <p className="text-sm font-medium text-slate-500">{effectiveStatus === 'trialing' ? 'Free trial' : 'Term renewal'}</p>
          {effectiveStatus === 'trialing' ? (
            <>
              <p className="mt-2 text-2xl font-bold text-[#0F172A]">{daysUntil(data.school.trial_ends_at)} days left</p>
              <p className="mt-2 text-sm text-slate-600">Trial ends {formatDate(data.school.trial_ends_at)}</p>
            </>
          ) : currentTermDueDate ? (
            <>
              <p className="mt-2 text-2xl font-bold text-[#0F172A]">{currentTermDaysLeft} days</p>
              <p className="mt-2 text-sm text-slate-600">Current term ends {formatDate(currentTermDueDate)}</p>
            </>
          ) : (
            <p className="mt-3 text-sm text-slate-600">No current term is configured.</p>
          )}
        </div>
      </section>

      <section className="mt-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-xl font-bold text-[#0F172A]">Choose a termly plan</h2>
            <p className="mt-1 text-sm text-slate-600">
              {effectiveStatus === 'trialing'
                ? 'During your 1-month free trial, you can upgrade or downgrade plans anytime before paying.'
                : 'A plan change takes effect after M-Pesa confirms payment.'}
            </p>
          </div>
          <div className="sm:w-72">
            <label className="block text-sm font-medium text-slate-700">
              Learner seats (minimum {minSeatsRequired})
              <input
                type="number"
                min={minSeatsRequired}
                max={100000}
                step={1}
                value={customSeats || String(minSeatsRequired)}
                onChange={(event) => setCustomSeats(event.target.value)}
                className="glass-input mt-1.5 block w-full font-bold text-[#0F172A]"
              />
            </label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[50, 100, 250, 500].filter((n) => n >= minSeatsRequired).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCustomSeats(String(preset))}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition active:scale-95 ${
                    payableSeats === preset
                      ? 'border-[#065F46] bg-[#065F46] text-white'
                      : 'border-white/80 bg-white/75 text-slate-700 hover:bg-white'
                  }`}
                >
                  {preset} seats
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          {TIER_DETAILS.map(({ tier, summary, features }) => (
            <div
              key={tier}
              className={`glass-card relative p-5 transition-all duration-200 ${activeSelectedTier === tier ? 'border-[#065F46] bg-white/90 ring-2 ring-emerald-500/25 shadow-[0_14px_38px_rgba(6,95,70,0.12)]' : 'hover:-translate-y-0.5 hover:border-emerald-300/80 hover:bg-white/85'}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2"><h3 className="text-lg font-extrabold capitalize text-[#0F172A]">{tier}</h3>{tier === 'growth' && <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-[#D97706]">Most Popular</span>}</div>
                  <p className="mt-1 text-sm text-slate-600">{summary}</p>
                </div>
                <button
                  type="button"
                  disabled={switchingPlan}
                  onClick={() => {
                    setSelectedTier(tier);
                    if (effectiveStatus === 'trialing' && data.school.subscription_tier !== tier) {
                      void switchTrialPlan(tier);
                    }
                  }}
                  aria-pressed={activeSelectedTier === tier}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold ${activeSelectedTier === tier ? 'bg-emerald-100 text-[#065F46]' : 'bg-slate-100 text-slate-700 hover:bg-emerald-50'}`}
                >
                  {activeSelectedTier === tier
                    ? <span className="inline-flex items-center gap-1"><BadgeCheck size={16} /> Selected</span>
                    : effectiveStatus === 'trialing'
                      ? 'Switch trial plan'
                      : 'Select'}
                </button>
              </div>
              <p className="mt-4 text-2xl font-extrabold text-[#065F46]">
                {kes(TIER_PRICING_KES[tier])}
                <span className="ml-1 text-sm font-medium text-slate-500">/ learner / term</span>
              </p>
              <p className="mt-2 text-sm font-semibold text-[#0F172A]">
                Termly total ({payableSeats} seats): {kes(payableSeats * TIER_PRICING_KES[tier])}
              </p>
              <ul className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                {features.map(([feature, label]) => {
                  const included = canAccessFeature(tier, 'active', feature);
                  return (
                    <li key={feature} className={`flex items-center gap-2 text-sm ${included ? 'text-slate-700' : 'text-slate-400'}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${included ? 'bg-[#065F46]' : 'bg-slate-300'}`} />
                      {label}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <form onSubmit={paySubscription} className="glass-panel mt-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:p-6">
        <label className="flex-1 text-sm font-medium text-slate-700">
          M-Pesa phone number
          <input
            className="glass-input mt-1.5 block w-full"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            required
            maxLength={24}
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="+254 7XX XXX XXX"
          />
        </label>
        <button
          disabled={submitting || !data.currentTerm || hasPendingInvoice || (data.seatSummary.isTopUp && activeSelectedTier === data.school.subscription_tier && data.seatSummary.additionalLearnersToPay === 0)}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#065F46] to-emerald-700 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-950/15 transition hover:brightness-105 active:scale-[0.98] disabled:opacity-50"
        >
          {submitting ? <LoaderCircle className="animate-spin" size={17} /> : <Smartphone size={17} />}
          {payableSeats > 0
            ? `Pay ${kes(payableAmountKes)} (${payableSeats} seats · ${activeSelectedTier}) via M-Pesa`
            : `All ${data.activeLearnerCount} active learners covered`}
        </button>
        {hasPendingInvoice && <p className="text-sm text-amber-800">An invoice is awaiting M-Pesa confirmation.</p>}
      </form>

      <section className="glass-card mt-9 overflow-hidden">
        <div className="border-b border-white/70 p-5">
          <h2 className="font-bold text-[#0F172A]">Termly invoice history</h2>
          <p className="mt-0.5 text-xs text-slate-500">All termly subscription invoices and M-Pesa confirmation receipts</p>
        </div>
        {/* Mobile stacked glass cards */}
        <div className="divide-y divide-slate-200/60 md:hidden">
          {data.invoices.map((invoice) => (
            <div key={invoice.id} className="space-y-2 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0F172A]">{invoice.invoice_number}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold capitalize ${invoice.status === 'paid' ? 'bg-emerald-100 text-emerald-800' : invoice.status === 'void' ? 'bg-slate-200/70 text-slate-600' : 'bg-amber-100 text-amber-800'}`}>
                  {invoice.status === 'unpaid' && invoice.checkout_request_id ? 'awaiting payment' : invoice.status}
                </span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-xs capitalize text-slate-600">
                  {invoice.tier} · {invoice.learner_count} × {kes(invoice.rate_per_learner)}
                </span>
                <span className="text-sm font-extrabold text-[#0F172A]">{kes(invoice.amount_kes)}</span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>Due {formatDate(invoice.due_date)}</span>
                {invoice.mpesa_receipt && <span className="font-mono font-semibold text-[#065F46]">{invoice.mpesa_receipt}</span>}
              </div>
            </div>
          ))}
        </div>
        {/* Desktop ledger table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-white/60 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Invoice</th>
                <th className="px-5 py-3">Plan</th>
                <th className="px-5 py-3">Learners × rate</th>
                <th className="px-5 py-3">Amount</th>
                <th className="px-5 py-3">Due</th>
                <th className="px-5 py-3">Status / receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.invoices.map((invoice) => (
                <tr key={invoice.id}>
                  <td className="whitespace-nowrap px-5 py-3 font-semibold text-slate-800">{invoice.invoice_number}</td>
                  <td className="whitespace-nowrap px-5 py-3 capitalize">{invoice.tier}</td>
                  <td className="whitespace-nowrap px-5 py-3">{invoice.learner_count} × {kes(invoice.rate_per_learner)}</td>
                  <td className="whitespace-nowrap px-5 py-3 font-semibold">{kes(invoice.amount_kes)}</td>
                  <td className="whitespace-nowrap px-5 py-3">{formatDate(invoice.due_date)}</td>
                  <td className="whitespace-nowrap px-5 py-3">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${invoice.status === 'paid' ? 'bg-emerald-100 text-emerald-800' : invoice.status === 'void' ? 'bg-slate-100 text-slate-600' : 'bg-amber-100 text-amber-800'}`}>
                      {invoice.status === 'unpaid' && invoice.checkout_request_id ? 'awaiting payment' : invoice.status}
                    </span>
                    {invoice.mpesa_receipt && <span className="ml-2 text-xs text-slate-500">{invoice.mpesa_receipt}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data.invoices.length && <p className="p-8 text-center text-sm text-slate-500">No subscription invoices yet.</p>}
      </section>
    </div>
  );
}
