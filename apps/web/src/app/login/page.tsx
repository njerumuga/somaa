'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { normalizeKenyanPhone, type StaffRole } from '@somaa/shared';
import { createBrowserSupabaseClient } from '../../lib/supabase-browser';
import { parentPhoneAlias } from '../../lib/kenyan-phone';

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
  const [loginTab, setLoginTab] = useState<'parent' | 'student' | 'staff'>('parent');
  const [parentActivation, setParentActivation] = useState(false);
  const [studentActivation, setStudentActivation] = useState(false);
  const [studentVerification, setStudentVerification] = useState<'guardian_phone' | 'date_of_birth'>('guardian_phone');
  const [schoolSlug, setSchoolSlug] = useState('');
  const [studentPassword, setStudentPassword] = useState('');
  const [studentPasswordConfirm, setStudentPasswordConfirm] = useState('');
  const [studentGuardianPhone, setStudentGuardianPhone] = useState('');
  const [studentDateOfBirth, setStudentDateOfBirth] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [visiblePasswordFields, setVisiblePasswordFields] = useState<Record<string, boolean>>({});
  const [phone, setPhone] = useState('');
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [parentPassword, setParentPassword] = useState('');
  const [parentPasswordConfirm, setParentPasswordConfirm] = useState('');
  const [inviteMode, setInviteMode] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function togglePasswordVisibility(field: string) {
    setVisiblePasswordFields((current) => ({ ...current, [field]: !current[field] }));
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.slice(1));
    if (params.get('invite') === '1') {
      setInviteMode(true);
      setLoginTab('staff');
    }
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

  async function finishParentSignIn(e164Phone: string, passwordValue: string) {
    const supabase = createBrowserSupabaseClient();
    const { data, error: loginError } = await supabase.auth.signInWithPassword({
      email: parentPhoneAlias(e164Phone),
      password: passwordValue,
    });
    if (loginError || !data.user) {
      setError('Phone number or password is incorrect.');
      return;
    }

    const { data: linkedRoles, error: linkingError } = await supabase.rpc('link_portal_user');
    if (linkingError) {
      await supabase.auth.signOut();
      setError('Could not verify parent portal access. Please try again.');
      return;
    }
    if (!Array.isArray(linkedRoles) || !linkedRoles.includes('parent')) {
      await supabase.auth.signOut();
      setError('This phone number is not linked to an active learner. Activate parent access using the learner’s admission number.');
      return;
    }

    router.replace('/portal/parent');
    router.refresh();
  }

  async function studentEmailAlias(slug: string, admission: string): Promise<string | null> {
    const response = await fetch('/api/auth/student-alias', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ school_slug: slug, admission_number: admission }),
    });
    const result = await response.json();
    if (!response.ok || typeof result.email !== 'string') {
      setError(result.error || 'School slug, admission number, or PIN is incorrect.');
      return null;
    }
    return result.email;
  }

  async function finishStudentSignIn(emailAlias: string, passwordValue: string) {
    const supabase = createBrowserSupabaseClient();
    const { data, error: loginError } = await supabase.auth.signInWithPassword({
      email: emailAlias,
      password: passwordValue,
    });
    if (loginError || !data.user) {
      setError('School slug, admission number, or PIN is incorrect.');
      return;
    }
    const { data: linkedRoles, error: linkingError } = await supabase.rpc('link_portal_user');
    if (linkingError || !Array.isArray(linkedRoles) || !linkedRoles.includes('student')) {
      await supabase.auth.signOut();
      setError('Could not verify student portal access. Contact the school office if this continues.');
      return;
    }
    router.replace('/portal/student');
    router.refresh();
  }

  async function submitStudentLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const emailAlias = await studentEmailAlias(schoolSlug, admissionNumber);
      if (emailAlias) await finishStudentSignIn(emailAlias, studentPassword);
    } catch {
      setError('Could not reach Somaa. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function activateStudent(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    if (studentPassword.length < 6) {
      setError('Choose a PIN or password with at least 6 characters.');
      setSubmitting(false);
      return;
    }
    if (studentPassword !== studentPasswordConfirm) {
      setError('The PINs or passwords do not match.');
      setSubmitting(false);
      return;
    }
    try {
      const response = await fetch('/api/auth/student-activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          school_slug: schoolSlug,
          admission_number: admissionNumber,
          guardian_phone: studentVerification === 'guardian_phone' ? studentGuardianPhone : '',
          date_of_birth: studentVerification === 'date_of_birth' ? studentDateOfBirth : '',
          password: studentPassword,
        }),
      });
      const result = await response.json();
      if (!response.ok || typeof result.email !== 'string') {
        setError(result.error || 'Could not activate student access.');
        return;
      }
      await finishStudentSignIn(result.email, studentPassword);
    } catch {
      setError('Could not reach Somaa. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function submitParentLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const e164Phone = normalizeKenyanPhone(phone);
      if (!e164Phone) {
        setError('Enter a valid Kenyan mobile number, such as 0712 345 678.');
        return;
      }
      await finishParentSignIn(e164Phone, parentPassword);
    } catch {
      setError('Could not reach Somaa. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function activateParent(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    if (parentPassword.length < 6) {
      setError('Choose a password or PIN with at least 6 characters.');
      setSubmitting(false);
      return;
    }
    if (parentPassword !== parentPasswordConfirm) {
      setError('The passwords or PINs do not match.');
      setSubmitting(false);
      return;
    }

    try {
      const e164Phone = normalizeKenyanPhone(phone);
      if (!e164Phone) {
        setError('Enter a valid Kenyan mobile number, such as 0712 345 678.');
        return;
      }
      const response = await fetch('/api/auth/parent-activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, admission_number: admissionNumber, password: parentPassword }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || 'Could not activate parent access.');
        return;
      }
      await finishParentSignIn(e164Phone, parentPassword);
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
        <div className="mt-7 grid grid-cols-3 rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Choose login type">
          <button
            type="button"
            role="tab"
            aria-selected={loginTab === 'parent'}
            onClick={() => {
              setLoginTab('parent');
              setResetMode(false);
              setResetSent(false);
              setError('');
            }}
            className={`min-w-0 rounded-lg px-1 py-2 text-[11px] font-semibold sm:px-2 sm:py-2.5 sm:text-sm ${loginTab === 'parent' ? 'bg-white text-[#065F46] shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
          >
            <span className="block">Parent</span><span className="block text-[10px] font-normal sm:text-xs">Phone</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={loginTab === 'student'}
            onClick={() => {
              setLoginTab('student');
              setResetMode(false);
              setResetSent(false);
              setError('');
            }}
            className={`min-w-0 rounded-lg px-1 py-2 text-[11px] font-semibold sm:px-2 sm:py-2.5 sm:text-sm ${loginTab === 'student' ? 'bg-white text-[#065F46] shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
          >
            <span className="block">Student</span><span className="block text-[10px] font-normal sm:text-xs">Adm. No.</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={loginTab === 'staff'}
            onClick={() => {
              setLoginTab('staff');
              setResetMode(false);
              setResetSent(false);
              setError('');
            }}
            className={`min-w-0 rounded-lg px-1 py-2 text-[11px] font-semibold sm:px-2 sm:py-2.5 sm:text-sm ${loginTab === 'staff' ? 'bg-white text-[#065F46] shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
          >
            <span className="block">Staff</span><span className="block text-[10px] font-normal sm:text-xs">Email</span>
          </button>
        </div>

        {error && (
          <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </p>
        )}

        {loginTab === 'parent' ? (
          <section role="tabpanel">
            <h1 className="mt-6 text-2xl font-bold text-[#0F172A]">{parentActivation ? 'Activate Parent Access' : 'Parent Portal Login'}</h1>
            <p className="mt-2 text-sm text-slate-600">{parentActivation ? 'Verify your child’s admission details and create a password or PIN.' : 'Sign in using the phone number registered with your child’s school.'}</p>
            <form className="mt-5 space-y-5" onSubmit={parentActivation ? activateParent : submitParentLogin}>
              <label className="block text-sm font-medium text-slate-700">
                Phone Number
                <input
                  className="mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="07XX XXX XXX"
                  required
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                />
              </label>
              {parentActivation && <label className="block text-sm font-medium text-slate-700">
                Child’s Admission Number
                <input
                  className="mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                  autoComplete="off"
                  placeholder="e.g. 001/26"
                  required
                  value={admissionNumber}
                  onChange={(event) => setAdmissionNumber(event.target.value)}
                />
              </label>}
              <label className="block text-sm font-medium text-slate-700">
                {parentActivation ? 'Create Password / PIN' : 'Password / PIN'}
                <span className="relative mt-2 block">
                  <input
                    id="parent-password"
                    className="block w-full rounded-lg border border-slate-300 px-3 py-2.5 pr-11 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                    type={visiblePasswordFields.parent ? 'text' : 'password'}
                    autoComplete={parentActivation ? 'new-password' : 'current-password'}
                    minLength={parentActivation ? 6 : undefined}
                    required
                    value={parentPassword}
                    onChange={(event) => setParentPassword(event.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={visiblePasswordFields.parent ? 'Hide password or PIN' : 'Show password or PIN'}
                    aria-pressed={Boolean(visiblePasswordFields.parent)}
                    aria-controls="parent-password"
                    onClick={() => togglePasswordVisibility('parent')}
                    className="absolute inset-y-0 right-0 inline-flex items-center px-3 text-slate-500 hover:text-slate-800"
                  >
                    {visiblePasswordFields.parent ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </span>
              </label>
              {parentActivation && <label className="block text-sm font-medium text-slate-700">
                Confirm Password / PIN
                <span className="relative mt-2 block">
                  <input
                    id="parent-password-confirm"
                    className="block w-full rounded-lg border border-slate-300 px-3 py-2.5 pr-11 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                    type={visiblePasswordFields.parentConfirm ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={6}
                    required
                    value={parentPasswordConfirm}
                    onChange={(event) => setParentPasswordConfirm(event.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={visiblePasswordFields.parentConfirm ? 'Hide confirmation password or PIN' : 'Show confirmation password or PIN'}
                    aria-pressed={Boolean(visiblePasswordFields.parentConfirm)}
                    aria-controls="parent-password-confirm"
                    onClick={() => togglePasswordVisibility('parentConfirm')}
                    className="absolute inset-y-0 right-0 inline-flex items-center px-3 text-slate-500 hover:text-slate-800"
                  >
                    {visiblePasswordFields.parentConfirm ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </span>
              </label>}
              <button
                className="w-full rounded-lg bg-[#065F46] px-5 py-3 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                type="submit"
                disabled={submitting}
              >
                {submitting ? 'Please wait…' : parentActivation ? 'Activate and continue' : 'Sign in'}
              </button>
            </form>
            <button
              type="button"
              className="mt-5 w-full text-center text-sm font-semibold text-[#065F46] hover:underline"
              onClick={() => {
                setParentActivation((current) => !current);
                setError('');
              }}
            >
              {parentActivation ? 'Back to Parent Login' : 'First time? Activate with Child’s Admission No.'}
            </button>
          </section>
        ) : loginTab === 'student' ? (
          <section role="tabpanel">
            <h1 className="mt-6 text-2xl font-bold text-[#0F172A]">{studentActivation ? 'Activate Student Portal' : 'Student Portal Login'}</h1>
            <p className="mt-2 text-sm text-slate-600">
              {studentActivation
                ? 'Verify your school and admission details, then create a private PIN or password.'
                : 'Sign in using the school slug and admission number on your school records.'}
            </p>
            <form className="mt-5 space-y-4" onSubmit={studentActivation ? activateStudent : submitStudentLogin}>
              <label className="block text-sm font-medium text-slate-700">
                School Slug / Code
                <input
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                  autoComplete="organization"
                  placeholder="e.g. green-valley"
                  maxLength={63}
                  required
                  value={schoolSlug}
                  onChange={(event) => setSchoolSlug(event.target.value.toLowerCase().trim())}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Admission Number
                <input
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                  autoComplete="username"
                  placeholder="e.g. 001/26"
                  maxLength={32}
                  required
                  value={admissionNumber}
                  onChange={(event) => setAdmissionNumber(event.target.value)}
                />
              </label>
              {studentActivation && (
                <>
                  <fieldset>
                    <legend className="text-sm font-medium text-slate-700">Verify your learner record with</legend>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-xs sm:text-sm">
                        <input type="radio" name="student-verification" value="guardian_phone" checked={studentVerification === 'guardian_phone'} onChange={() => setStudentVerification('guardian_phone')} />
                        Guardian phone
                      </label>
                      <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-xs sm:text-sm">
                        <input type="radio" name="student-verification" value="date_of_birth" checked={studentVerification === 'date_of_birth'} onChange={() => setStudentVerification('date_of_birth')} />
                        Date of birth
                      </label>
                    </div>
                  </fieldset>
                  {studentVerification === 'guardian_phone' ? (
                    <label className="block text-sm font-medium text-slate-700">
                      Registered Guardian Phone Number
                      <input
                        className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        placeholder="07XX XXX XXX"
                        required
                        value={studentGuardianPhone}
                        onChange={(event) => setStudentGuardianPhone(event.target.value)}
                      />
                    </label>
                  ) : (
                    <label className="block text-sm font-medium text-slate-700">
                      Learner Date of Birth
                      <input
                        className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                        type="date"
                        required
                        value={studentDateOfBirth}
                        onChange={(event) => setStudentDateOfBirth(event.target.value)}
                      />
                    </label>
                  )}
                </>
              )}
              <label className="block text-sm font-medium text-slate-700">
                {studentActivation ? 'Create PIN / Password' : 'PIN / Password'}
                <span className="relative mt-1.5 block">
                  <input
                    id="student-password"
                    className="block w-full rounded-lg border border-slate-300 px-3 py-2.5 pr-11 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                    type={visiblePasswordFields.student ? 'text' : 'password'}
                    autoComplete={studentActivation ? 'new-password' : 'current-password'}
                    minLength={studentActivation ? 6 : undefined}
                    required
                    value={studentPassword}
                    onChange={(event) => setStudentPassword(event.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={visiblePasswordFields.student ? 'Hide student PIN or password' : 'Show student PIN or password'}
                    aria-pressed={Boolean(visiblePasswordFields.student)}
                    aria-controls="student-password"
                    onClick={() => togglePasswordVisibility('student')}
                    className="absolute inset-y-0 right-0 inline-flex items-center px-3 text-slate-500 hover:text-slate-800"
                  >
                    {visiblePasswordFields.student ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </span>
              </label>
              {studentActivation && (
                <label className="block text-sm font-medium text-slate-700">
                  Confirm PIN / Password
                  <span className="relative mt-1.5 block">
                    <input
                      id="student-password-confirm"
                      className="block w-full rounded-lg border border-slate-300 px-3 py-2.5 pr-11 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                      type={visiblePasswordFields.studentConfirm ? 'text' : 'password'}
                      autoComplete="new-password"
                      minLength={6}
                      required
                      value={studentPasswordConfirm}
                      onChange={(event) => setStudentPasswordConfirm(event.target.value)}
                    />
                    <button
                      type="button"
                      aria-label={visiblePasswordFields.studentConfirm ? 'Hide confirmation PIN or password' : 'Show confirmation PIN or password'}
                      aria-pressed={Boolean(visiblePasswordFields.studentConfirm)}
                      aria-controls="student-password-confirm"
                      onClick={() => togglePasswordVisibility('studentConfirm')}
                      className="absolute inset-y-0 right-0 inline-flex items-center px-3 text-slate-500 hover:text-slate-800"
                    >
                      {visiblePasswordFields.studentConfirm ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                    </button>
                  </span>
                </label>
              )}
              <button
                className="w-full rounded-lg bg-[#065F46] px-5 py-3 font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                type="submit"
                disabled={submitting}
              >
                {submitting ? 'Please wait…' : studentActivation ? 'Activate and continue' : 'Sign in'}
              </button>
            </form>
            <button
              type="button"
              className="mt-5 w-full text-center text-sm font-semibold text-[#065F46] hover:underline"
              onClick={() => {
                setStudentActivation((current) => !current);
                setError('');
              }}
            >
              {studentActivation ? 'Back to Student Login' : 'First time? Activate Student Portal'}
            </button>
          </section>
        ) : (
          <section role="tabpanel">
            <h1 className="mt-6 text-2xl font-bold text-[#0F172A]">{inviteMode ? 'Set your password' : resetMode ? 'Reset your password' : 'Staff & Admin Login'}</h1>
            <p className="mt-2 text-sm text-slate-600">{inviteMode ? 'Choose a password to activate your school account.' : resetMode ? 'We’ll email you a secure link to set a new password.' : 'Sign in to your school workspace using your staff email.'}</p>
            <form className="mt-5 space-y-5" onSubmit={inviteMode ? setInvitePassword : resetMode ? sendPasswordReset : submit}>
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
                <span className="relative mt-2 block">
                  <input
                    id="staff-password"
                    className="block w-full rounded-lg border border-slate-300 px-3 py-2.5 pr-11 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                    type={visiblePasswordFields.staff ? 'text' : 'password'}
                    autoComplete={inviteMode ? 'new-password' : 'current-password'}
                    minLength={inviteMode ? 8 : undefined}
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={visiblePasswordFields.staff ? 'Hide password' : 'Show password'}
                    aria-pressed={Boolean(visiblePasswordFields.staff)}
                    aria-controls="staff-password"
                    onClick={() => togglePasswordVisibility('staff')}
                    className="absolute inset-y-0 right-0 inline-flex items-center px-3 text-slate-500 hover:text-slate-800"
                  >
                    {visiblePasswordFields.staff ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </span>
              </label>}
              {inviteMode && !resetMode && <label className="block text-sm font-medium text-slate-700">
                Confirm password
                <span className="relative mt-2 block">
                  <input
                    id="staff-password-confirm"
                    className="block w-full rounded-lg border border-slate-300 px-3 py-2.5 pr-11 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                    type={visiblePasswordFields.staffConfirm ? 'text' : 'password'}
                    autoComplete="new-password"
                    minLength={8}
                    required
                    value={passwordConfirm}
                    onChange={(event) => setPasswordConfirm(event.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={visiblePasswordFields.staffConfirm ? 'Hide confirmation password' : 'Show confirmation password'}
                    aria-pressed={Boolean(visiblePasswordFields.staffConfirm)}
                    aria-controls="staff-password-confirm"
                    onClick={() => togglePasswordVisibility('staffConfirm')}
                    className="absolute inset-y-0 right-0 inline-flex items-center px-3 text-slate-500 hover:text-slate-800"
                  >
                    {visiblePasswordFields.staffConfirm ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </span>
              </label>}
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
        )}
      </section>
    </main>
  );
}
