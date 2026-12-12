'use client';

import { FormEvent, useState } from 'react';
import { LoaderCircle } from 'lucide-react';

const fieldClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

export function AdmissionsForm({
  schoolSlug,
  schoolName,
  primaryColor,
  availableGrades = [],
}: {
  schoolSlug: string;
  schoolName: string;
  primaryColor: string;
  availableGrades?: string[];
}) {
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  async function submitApplication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    const formData = new FormData(event.currentTarget);
    formData.set('school_slug', schoolSlug);
    formData.set('consent_given', 'true');

    try {
      const response = await fetch('/api/public/admissions', {
        method: 'POST',
        body: formData,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not submit the application.');
      setSubmitted(true);
      event.currentTarget.reset();
    } catch (submitError: unknown) {
      setError(submitError instanceof Error ? submitError.message : 'Could not submit the application.');
    } finally {
      setSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-8 text-center">
        <h2 className="text-xl font-bold text-emerald-900">Application submitted</h2>
        <p className="mt-2 text-sm leading-6 text-emerald-800">
          {schoolName} has received the application. The school will contact the guardian using the phone number provided.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submitApplication} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-semibold text-slate-700">
          Applicant first name
          <input name="applicant_first_name" required maxLength={120} autoComplete="given-name" className={fieldClass} />
        </label>
        <label className="text-sm font-semibold text-slate-700">
          Applicant last name
          <input name="applicant_last_name" required maxLength={120} autoComplete="family-name" className={fieldClass} />
        </label>
        <label className="text-sm font-semibold text-slate-700">
          Date of birth
          <input name="dob" type="date" required max={new Date().toISOString().slice(0, 10)} className={fieldClass} />
        </label>
        <label className="text-sm font-semibold text-slate-700">
          Gender
          <select name="gender" required defaultValue="" className={fieldClass}>
            <option value="" disabled>Select gender</option>
            <option value="F">Female</option>
            <option value="M">Male</option>
          </select>
        </label>
        <label className="text-sm font-semibold text-slate-700 sm:col-span-2">
          Grade / class applied for
          {availableGrades.length > 0 ? (
            <select name="target_grade" required defaultValue="" className={fieldClass}>
              <option value="" disabled>Select available class</option>
              {availableGrades.map((grade) => (
                <option key={grade} value={grade}>{grade}</option>
              ))}
            </select>
          ) : (
            <input name="target_grade" required maxLength={80} placeholder="e.g. Grade 4 or Form 1" className={fieldClass} />
          )}
        </label>
      </div>

      <div className="border-t border-slate-100 pt-5">
        <h2 className="font-bold text-[#0F172A]">Parent or legal guardian</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-semibold text-slate-700">
            Guardian full name
            <input name="guardian_name" required maxLength={120} autoComplete="name" className={fieldClass} />
          </label>
          <label className="text-sm font-semibold text-slate-700">
            Guardian phone
            <input name="guardian_phone" required type="tel" inputMode="tel" autoComplete="tel" placeholder="+254 7XX XXX XXX" maxLength={24} className={fieldClass} />
          </label>
          <label className="text-sm font-semibold text-slate-700 sm:col-span-2">
            Previous school <span className="font-normal text-slate-500">(optional)</span>
            <input name="previous_school" maxLength={160} className={fieldClass} />
          </label>
          <label className="text-sm font-semibold text-slate-700 sm:col-span-2">
            Birth certificate <span className="font-normal text-slate-500">(optional)</span>
            <input name="birth_certificate" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" className={`${fieldClass} file:mr-3 file:rounded-md file:border-0 file:bg-emerald-50 file:px-3 file:py-1.5 file:font-semibold file:text-[#065F46]`} />
            <span className="mt-1.5 block text-xs font-normal text-slate-500">PDF, JPEG, or PNG, up to 5 MB. Only authorized school staff can access the document.</span>
          </label>
        </div>
      </div>

      <label className="flex items-start gap-3 rounded-lg bg-slate-50 p-4 text-sm leading-6 text-slate-700">
        <input name="consent" type="checkbox" required className="mt-1 h-4 w-4 accent-[#065F46]" />
        <span>
          I confirm that I am the parent or legal guardian and consent to {schoolName} collecting and using this information, including the applicant&apos;s date of birth and any optional document, to assess and respond to this admission application under the Kenya Data Protection Act, 2019.
        </span>
      </label>

      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>}
      <button
        type="submit"
        disabled={submitting}
        className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-5 py-3 text-sm font-bold text-white disabled:opacity-60 sm:w-auto"
        style={{ backgroundColor: primaryColor }}
      >
        {submitting && <LoaderCircle size={17} className="animate-spin" />}
        {submitting ? 'Submitting…' : 'Submit admission application'}
      </button>
    </form>
  );
}
