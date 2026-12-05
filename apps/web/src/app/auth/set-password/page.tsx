'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { Eye, EyeOff } from 'lucide-react';
import type { StaffRole } from '@somaa/shared';
import { createBrowserSupabaseClient } from '../../../lib/supabase-browser';

const staffRoles: StaffRole[] = [
  'admin',
  'principal',
  'teacher',
  'bursar',
  'staff',
  'nurse',
  'librarian',
  'gate',
  'driver',
];

function friendlyAuthError(code: string): string {
  if (code === 'access_denied' || code === 'otp_expired' || code === 'expired_token') {
    return 'This invite link has expired or has already been used. Sign in if you have set a password, or ask your school administrator to resend the invite.';
  }
  return 'We could not verify this invite link. It may have expired or already been used. Please ask your school administrator to resend it.';
}

export default function SetPasswordPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showPasswordConfirm, setShowPasswordConfirm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    const supabase = createBrowserSupabaseClient();
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.slice(1));
    const callbackError =
      hashParams.get('error_code') ||
      hashParams.get('error') ||
      params.get('error_code') ||
      params.get('error');

    if (callbackError) {
      setError(friendlyAuthError(callbackError));
      setLoading(false);
      return () => {
        active = false;
      };
    }

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active && session?.user) {
        setEmail(session.user.email ?? '');
        setLoading(false);
      }
    });

    async function establishSession() {
      const code = params.get('code');
      if (code) {
        const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (!active) return;
        if (exchangeError || !data.user) {
          setError(friendlyAuthError(exchangeError?.code ?? 'otp_expired'));
          setLoading(false);
          return;
        }
        window.history.replaceState({}, '', '/auth/set-password');
        setEmail(data.user.email ?? '');
        setLoading(false);
        return;
      }

      const { data, error: sessionError } = await supabase.auth.getSession();
      if (!active) return;
      if (sessionError) {
        console.error('Invite session lookup failed:', sessionError.message);
        setError('We could not verify this invite link. Please ask your school administrator to resend it.');
        setLoading(false);
        return;
      }
      if (!data.session?.user) {
        setError('This invite link has expired or has already been used. Ask your school administrator to resend it.');
        setLoading(false);
        return;
      }
      window.history.replaceState({}, '', '/auth/set-password');
      setEmail(data.session.user.email ?? '');
      setLoading(false);
    }

    void establishSession();
    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  async function destinationFor(user: User): Promise<string | null> {
    const role = user.app_metadata.role;
    if (typeof role === 'string' && staffRoles.some((staffRole) => staffRole === role)) {
      return typeof user.app_metadata.school_id === 'string' ? '/dashboard' : null;
    }

    const { data: linkedRoles, error: linkingError } = await createBrowserSupabaseClient()
      .rpc('link_portal_user');
    if (linkingError) throw linkingError;
    const roles = Array.isArray(linkedRoles) ? linkedRoles : [];
    if (roles.includes('parent')) return '/portal/parent';
    if (roles.includes('student')) return '/portal/student';
    return null;
  }

  async function handleSetPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    if (password.length < 8) {
      setError('Your password must be at least 8 characters long.');
      return;
    }
    if (password !== passwordConfirm) {
      setError('The passwords do not match.');
      return;
    }

    setSaving(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const { data: updated, error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError || !updated.user) {
        setError(updateError?.message ?? 'Could not set your password. Please try again.');
        return;
      }

      setMessage('Your password has been set. Redirecting to your portal…');
      setPassword('');
      setPasswordConfirm('');
      let destination: string | null;
      try {
        destination = await destinationFor(updated.user);
      } catch (routeError: unknown) {
        console.error('Portal route lookup failed after password setup:', routeError instanceof Error ? routeError.message : 'unknown error');
        setMessage('Your password has been set. Sign in or contact your school administrator to confirm your portal access.');
        return;
      }
      if (!destination) {
        setMessage('Your password has been set. Sign in or contact your school administrator to confirm your portal access.');
        return;
      }
      window.setTimeout(() => {
        router.replace(destination);
        router.refresh();
      }, 1200);
    } catch (saveError: unknown) {
      console.error('Password setup failed:', saveError instanceof Error ? saveError.message : 'unknown error');
      setError('Your password could not be saved or your portal could not be verified. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-9">
        <Link href="/" className="text-xl font-extrabold tracking-tight text-[#0F172A]">
          Somaa<span className="text-[#065F46]">.co.ke</span>
        </Link>
        <h1 className="mt-8 text-2xl font-bold text-[#0F172A]">Set Your Account Password</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Create a secure password to finish setting up your school account.
        </p>

        {loading ? (
          <p className="mt-7 text-sm text-slate-500">Verifying your invite link…</p>
        ) : error && !email ? (
          <div className="mt-6 space-y-4">
            <p role="alert" className="rounded-lg bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">{error}</p>
            <p className="text-sm text-slate-600">If this is a staff account, your school administrator can send you a fresh invite.</p>
            <Link href="/login" className="inline-flex rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">
              Go to login
            </Link>
          </div>
        ) : (
          <>
            <p className="mt-5 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700">
              Account: <strong>{email || 'Verified account'}</strong>
            </p>
            <form className="mt-5 space-y-4" onSubmit={handleSetPassword}>
              <label className="block text-sm font-medium text-slate-700">
                New Password
                <span className="relative mt-1.5 block">
                  <input
                    id="set-password"
                    className="block w-full rounded-lg border border-slate-300 px-3 py-2.5 pr-11 outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={8}
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    aria-controls="set-password"
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="absolute inset-y-0 right-0 inline-flex items-center px-3 text-slate-500 hover:text-slate-800"
                  >
                    {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </span>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Confirm Password
                <span className="relative mt-1.5 block">
                  <input
                    id="set-password-confirm"
                    className="block w-full rounded-lg border border-slate-300 px-3 py-2.5 pr-11 outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                    type={showPasswordConfirm ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={8}
                    required
                    value={passwordConfirm}
                    onChange={(event) => setPasswordConfirm(event.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={showPasswordConfirm ? 'Hide confirmation password' : 'Show confirmation password'}
                    aria-pressed={showPasswordConfirm}
                    aria-controls="set-password-confirm"
                    onClick={() => setShowPasswordConfirm((visible) => !visible)}
                    className="absolute inset-y-0 right-0 inline-flex items-center px-3 text-slate-500 hover:text-slate-800"
                  >
                    {showPasswordConfirm ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </span>
              </label>
              {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
              {message && <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</p>}
              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-lg bg-[#065F46] px-5 py-3 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {saving ? 'Saving password…' : 'Set password'}
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
