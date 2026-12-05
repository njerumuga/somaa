'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import type { StaffRole } from '@somaa/shared';
import { createBrowserSupabaseClient } from '../../lib/supabase-browser';

const staffRoles: StaffRole[] = [
  'admin',
  'principal',
  'bursar',
  'teacher',
  'staff',
  'nurse',
  'librarian',
  'gate',
  'driver',
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [inviteMode, setInviteMode] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.slice(1));
    if (params.get('invite') === '1') setInviteMode(true);
    if (params.get('invite') === 'invalid') setError('This invitation link is invalid or has expired. Ask your school administrator to send another.');
    const authError = hashParams.get('error_code') || hashParams.get('error');
    if (authError) {
      setError(
        authError === 'access_denied' || authError === 'otp_expired'
          ? 'This sign-in or invitation link has expired or has already been used. Sign in, request a password reset, or ask your school administrator to resend the invite.'
          : 'We could not verify this authentication link. Please try again or request a new link.',
      );
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
    }
  }, []);

  async function routeAccount(user: User) {
    const role = user.app_metadata.role;
    const isStaff = typeof role === 'string' && staffRoles.some((staffRole) => staffRole === role);
    if (isStaff && typeof user.app_metadata.school_id === 'string') {
      router.replace('/dashboard');
      router.refresh();
      return;
    }

    const supabase = createBrowserSupabaseClient();
    const { data: linkedRoles, error: linkingError } = await supabase.rpc('link_portal_user');
    if (linkingError) {
      setError('Could not verify parent or student portal access. Please try again.');
      return;
    }
    const portalRoles = Array.isArray(linkedRoles) ? linkedRoles : [];
    const destination = portalRoles.includes('parent')
      ? '/portal/parent'
      : portalRoles.includes('student')
        ? '/portal/student'
        : null;
    if (!destination) {
      await supabase.auth.signOut();
      setError('This account is not linked to a school portal.');
      return;
    }

    router.replace(destination);
    router.refresh();
  }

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

      await routeAccount(data.user);
    } catch {
      setError('Could not reach Somaa. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function setInvitePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password.length < 8) {
      setError('Use a password with at least 8 characters.');
      return;
    }
    if (password !== passwordConfirm) {
      setError('The passwords do not match.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const supabase = createBrowserSupabaseClient();
      const { data, error: userError } = await supabase.auth.getUser();
      if (userError || !data.user) {
        setError('This invitation link is invalid or has expired. Ask your school administrator to send another.');
        return;
      }
      const { data: updated, error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError || !updated.user) {
        setError(updateError?.message ?? 'Could not set your password.');
        return;
      }
      await routeAccount(updated.user);
    } catch {
      setError('Could not reach Somaa. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function sendPasswordReset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    setResetSent(false);
    try {
      const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://somaa.sokohubonline.co.ke').replace(/\/+$/, '');
      const { error: resetError } = await createBrowserSupabaseClient().auth.resetPasswordForEmail(email, {
        redirectTo: `${siteUrl}/auth/set-password`,
      });
      if (resetError) {
        setError(resetError.message);
        return;
      }
      setResetSent(true);
    } catch {
      setError('Could not send a password reset link. Check your connection and try again.');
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
        <h1 className="mt-8 text-2xl font-bold text-[#0F172A]">{inviteMode ? 'Set your password' : resetMode ? 'Reset your password' : 'Welcome back'}</h1>
        <p className="mt-2 text-sm text-slate-600">{inviteMode ? 'Choose a password to activate your school account.' : resetMode ? 'We’ll email you a secure link to set a new password.' : 'Sign in to your school workspace or learner portal.'}</p>

        <form className="mt-7 space-y-5" onSubmit={inviteMode ? setInvitePassword : resetMode ? sendPasswordReset : submit}>
          {(!inviteMode || resetMode) && <label className="block text-sm font-medium text-slate-700">
            Email
            <input
              className="mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>}
          {!resetMode && <label className="block text-sm font-medium text-slate-700">
            {inviteMode ? 'New password' : 'Password'}
            <input
              className="mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
              type="password"
              autoComplete={inviteMode ? 'new-password' : 'current-password'}
              minLength={inviteMode ? 8 : undefined}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>}
          {inviteMode && !resetMode && <label className="block text-sm font-medium text-slate-700">
            Confirm password
            <input
              className="mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={passwordConfirm}
              onChange={(event) => setPasswordConfirm(event.target.value)}
            />
          </label>}
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </p>
          )}
          {resetSent && <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">If an account exists for this email, a password reset link has been sent.</p>}
          <button
            className="w-full rounded-lg bg-[#065F46] px-5 py-3 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            type="submit"
            disabled={submitting}
          >
            {submitting ? (resetMode ? 'Sending…' : inviteMode ? 'Saving…' : 'Signing in…') : resetMode ? 'Send reset link' : inviteMode ? 'Set password' : 'Sign in'}
          </button>
        </form>

        {!inviteMode && <button
          type="button"
          className="mt-5 w-full text-center text-sm font-semibold text-[#065F46] hover:underline"
          onClick={() => {
            setResetMode((current) => !current);
            setResetSent(false);
            setError('');
          }}
        >
          {resetMode ? 'Back to sign in' : 'Forgot / Set Password'}
        </button>}

        {!inviteMode && <p className="mt-6 text-center text-sm text-slate-600">
          Need a workspace?{' '}
          <Link className="font-semibold text-[#065F46] hover:underline" href="/onboarding">
            Register your school
          </Link>
        </p>}
      </section>
    </main>
  );
}
