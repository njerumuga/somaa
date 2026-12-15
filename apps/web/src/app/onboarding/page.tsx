'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { isValidSchoolSlug, TIER_PRICING_KES, type SchoolOnboardingInput, type SubscriptionTier } from '@somaa/shared';

type OnboardingForm = SchoolOnboardingInput & { tier: SubscriptionTier };

const initialForm: OnboardingForm = {
  name: '',
  slug: '',
  county: '',
  principalName: '',
  email: '',
  phone: '',
  password: '',
  tier: 'growth',
};

function toSlug(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 63)
    .replace(/-$/, '');
}

function normalizeKenyanPhone(raw: string): string {
  const digits = raw.replace(/[\s()-]/g, '');
  if (/^\+254[17]\d{8}$/.test(digits)) return digits;
  if (/^254[17]\d{8}$/.test(digits)) return `+${digits}`;
  if (/^0[17]\d{8}$/.test(digits)) return `+254${digits.slice(1)}`;
  return digits;
}

export default function OnboardingPage() {
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'somaa.sokohubonline.co.ke';
  const [form, setForm] = useState(initialForm);
  const [slugEdited, setSlugEdited] = useState(false);
  const [availability, setAvailability] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [complete, setComplete] = useState(false);

  useEffect(() => {
    if (!form.slug) {
      setAvailability('idle');
      return;
    }

    if (!isValidSchoolSlug(form.slug)) {
      setAvailability('invalid');
      return;
    }

    setAvailability('checking');
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/onboarding?slug=${encodeURIComponent(form.slug)}`);
        const result = await response.json();
        setAvailability(response.ok && result.available ? 'available' : 'taken');
      } catch {
        setAvailability('idle');
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [form.slug]);

  function updateField(field: keyof OnboardingForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      const response = await fetch('/api/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, phone: normalizeKenyanPhone(form.phone) }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || 'Could not complete school setup.');
        return;
      }
      setForm((current) => ({ ...current, password: '' }));
      setComplete(true);
    } catch {
      setError('Could not reach Somaa. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  const inputClass =
    'mt-2 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 sm:px-6">
      <div className="mx-auto max-w-2xl">
        <Link href="/" className="text-xl font-extrabold tracking-tight text-[#0F172A]">
          Somaa<span className="text-[#065F46]">.co.ke</span>
        </Link>

        <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-9">
          {complete ? (
            <div className="py-8 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-2xl text-[#065F46]">
                ✓
              </div>
              <h1 className="mt-5 text-2xl font-bold text-[#0F172A]">Your school workspace is ready</h1>
              <p className="mt-3 text-sm leading-6 text-slate-600">
                Your administrator account for <strong>{form.email}</strong> is ready. Sign in to
                customize your school website and start setting up your school records.
              </p>
              <Link
                href="/login"
                className="mt-6 inline-flex rounded-lg bg-[#065F46] px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                Go to login
              </Link>
            </div>
          ) : (
            <>
              <p className="text-sm font-semibold uppercase tracking-wide text-[#D97706]">
                Phase 1 · School setup
              </p>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">
                Create your school workspace
              </h1>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Set up your school profile and administrator account. Your starter website will be
                available on its own Somaa subdomain.
              </p>

              <form className="mt-8 space-y-5" onSubmit={submit}>
                <div>
                  <span className="block text-sm font-medium text-slate-700">
                    Choose your 1-month free trial plan (upgrade or downgrade anytime)
                  </span>
                  <div className="mt-2 grid gap-3 sm:grid-cols-3">
                    {([
                      { tier: 'starter', title: 'Starter', desc: 'Website, students, attendance & CBC exams' },
                      { tier: 'growth', title: 'Growth', desc: 'M-Pesa, WhatsApp, SMS, sickbay & payroll' },
                      { tier: 'enterprise', title: 'Enterprise', desc: 'Live bus GPS, gate OTP & multi-campus' },
                    ] as const).map((item) => {
                      const active = form.tier === item.tier;
                      return (
                        <button
                          key={item.tier}
                          type="button"
                          onClick={() => updateField('tier', item.tier)}
                          className={`rounded-xl border p-3.5 text-left transition ${
                            active
                              ? 'border-[#065F46] bg-emerald-50/70 ring-2 ring-emerald-100'
                              : 'border-slate-200 bg-white hover:border-emerald-300'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-[#0F172A]">{item.title}</span>
                            <span className="text-xs font-bold text-[#065F46]">
                              KSh {TIER_PRICING_KES[item.tier]}/learner
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-5 text-slate-600">{item.desc}</p>
                        </button>
                      );
                    })}
                  </div>
                  <span className="mt-1.5 block text-xs text-slate-500">
                    Full 30-day free trial included before your first termly M-Pesa payment.
                  </span>
                </div>

                <label className="block text-sm font-medium text-slate-700">
                  School name
                  <input
                    className={inputClass}
                    autoComplete="organization"
                    required
                    minLength={2}
                    maxLength={120}
                    value={form.name}
                    onChange={(event) => {
                      updateField('name', event.target.value);
                      if (!slugEdited) updateField('slug', toSlug(event.target.value));
                    }}
                  />
                </label>

                <div>
                  <label htmlFor="school-slug" className="block text-sm font-medium text-slate-700">
                    School subdomain
                  </label>
                  <div className="mt-2 flex overflow-hidden rounded-lg border border-slate-300 focus-within:border-[#065F46] focus-within:ring-2 focus-within:ring-emerald-100">
                    <input
                      id="school-slug"
                      className="min-w-0 flex-1 border-0 px-3 py-2.5 text-sm outline-none"
                      autoComplete="off"
                      required
                      minLength={1}
                      maxLength={63}
                      pattern="[a-z0-9]+([\-][a-z0-9]+)*"
                      value={form.slug}
                      onChange={(event) => {
                        setSlugEdited(true);
                        updateField('slug', event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                      }}
                    />
                    <span className="flex items-center bg-slate-100 px-3 text-sm text-slate-500">
                      .{rootDomain}
                    </span>
                  </div>
                  <p
                    className={`mt-2 text-xs ${
                      availability === 'available'
                        ? 'text-emerald-700'
                        : availability === 'taken' || availability === 'invalid'
                          ? 'text-red-600'
                          : 'text-slate-500'
                    }`}
                    aria-live="polite"
                  >
                    {availability === 'checking' && 'Checking availability…'}
                    {availability === 'available' && 'This subdomain is available.'}
                    {availability === 'taken' && 'This subdomain is taken or could not be checked.'}
                    {availability === 'invalid' && "Use 1–63 lowercase letters, numbers, or hyphens; reserved names like 'admin' cannot be used."}
                    {availability === 'idle' && 'Use lowercase letters, numbers, and hyphens.'}
                  </p>
                </div>

                <label className="block text-sm font-medium text-slate-700">
                  County
                  <input
                    className={inputClass}
                    autoComplete="address-level1"
                    placeholder="e.g. Kiambu"
                    required
                    value={form.county}
                    onChange={(event) => updateField('county', event.target.value)}
                  />
                </label>

                <div className="grid gap-5 sm:grid-cols-2">
                  <label className="block text-sm font-medium text-slate-700">
                    Principal / admin name
                    <input
                      className={inputClass}
                      autoComplete="name"
                      required
                      value={form.principalName}
                      onChange={(event) => updateField('principalName', event.target.value)}
                    />
                  </label>
                  <label className="block text-sm font-medium text-slate-700">
                    Phone
                    <input
                      className={inputClass}
                      type="tel"
                      autoComplete="tel"
                      placeholder="0712345678 or +254712345678"
                      pattern="(?:\+254|254|0)[17][0-9]{8}"
                      title="Enter a valid Kenyan phone number starting with 07, 01, 254, or +254"
                      required
                      value={form.phone}
                      onChange={(event) => updateField('phone', event.target.value.replace(/[^0-9+\s-]/g, ''))}
                    />
                    <span className="mt-1 block text-xs font-normal text-slate-500">
                      Starts with 07, 01, or +254.
                    </span>
                  </label>
                </div>

                <label className="block text-sm font-medium text-slate-700">
                  Administrator email
                  <input
                    className={inputClass}
                    type="email"
                    autoComplete="email"
                    required
                    value={form.email}
                    onChange={(event) => updateField('email', event.target.value)}
                  />
                </label>

                <div>
                  <label htmlFor="admin-password" className="block text-sm font-medium text-slate-700">
                    Password
                  </label>
                  <div className="relative mt-2">
                    <input
                      id="admin-password"
                      className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 pr-16 text-sm text-slate-900 outline-none transition focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      minLength={12}
                      maxLength={128}
                      required
                      value={form.password}
                      onChange={(event) => updateField('password', event.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-xs font-semibold text-[#065F46] hover:text-emerald-800"
                    >
                      {showPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  <span className="mt-1 block text-xs font-normal text-slate-500">
                    Use at least 12 characters. Click Show to verify your password.
                  </span>
                </div>

                {error && (
                  <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={
                    submitting ||
                    availability === 'checking' ||
                    availability === 'taken' ||
                    availability === 'invalid'
                  }
                  className="w-full rounded-lg bg-[#065F46] px-5 py-3 font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? 'Creating your workspace…' : 'Create school workspace'}
                </button>
              </form>

              <p className="mt-6 text-center text-sm text-slate-600">
                Already set up?{' '}
                <Link href="/login" className="font-semibold text-[#065F46] hover:underline">
                  Sign in
                </Link>
              </p>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
