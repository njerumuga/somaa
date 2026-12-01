'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { StaffRole } from '@somaa/shared';
import { createBrowserSupabaseClient } from '../../lib/supabase-browser';

const staffRoles: StaffRole[] = [
  'admin',
  'principal',
  'bursar',
  'teacher',
  'nurse',
  'librarian',
  'gate',
  'driver',
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      const supabase = createBrowserSupabaseClient();
      const { data, error: loginError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (loginError || !data.user) {
        setError(loginError?.message ?? 'Could not sign in.');
        return;
      }

      const role = data.user.app_metadata.role;
      const isStaff =
        typeof role === 'string' && staffRoles.some((staffRole) => staffRole === role);
      if (!isStaff || typeof data.user.app_metadata.school_id !== 'string') {
        await supabase.auth.signOut();
        setError('This account does not have school staff access.');
        return;
      }

      router.replace('/dashboard');
      router.refresh();
    } catch {
      setError('Could not reach Somaa. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-9">
        <Link href="/" className="text-xl font-extrabold tracking-tight text-[#0F172A]">
          Somaa<span className="text-[#065F46]">.co.ke</span>
        </Link>
        <h1 className="mt-8 text-2xl font-bold text-[#0F172A]">Welcome back</h1>
        <p className="mt-2 text-sm text-slate-600">Sign in to manage your school workspace.</p>

        <form className="mt-7 space-y-5" onSubmit={submit}>
          <label className="block text-sm font-medium text-slate-700">
            Email
            <input
              className="mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Password
            <input
              className="mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </p>
          )}
          <button
            className="w-full rounded-lg bg-[#065F46] px-5 py-3 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            type="submit"
            disabled={submitting}
          >
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Need a workspace?{' '}
          <Link className="font-semibold text-[#065F46] hover:underline" href="/onboarding">
            Register your school
          </Link>
        </p>
      </section>
    </main>
  );
}
