'use client';

import { FormEvent, useState } from 'react';
import { LoaderCircle } from 'lucide-react';

export function PublicFeePaymentWidget({
  schoolSlug,
  primaryColor,
  defaultAdmissionNumber = '',
}: {
  schoolSlug: string;
  primaryColor: string;
  defaultAdmissionNumber?: string;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);

  async function sendPrompt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setMessage('');
    setError(false);
    const formData = new FormData(event.currentTarget);
    try {
      const response = await fetch('/api/payments/stk-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolSlug,
          admissionNumber: String(formData.get('admission_number') ?? '').trim(),
          phone: String(formData.get('phone') ?? '').trim(),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not send the payment prompt.');
      setMessage('Payment prompt sent. Check the phone and complete the request to pay this learner’s outstanding balance.');
      event.currentTarget.reset();
    } catch (submitError: unknown) {
      setError(true);
      setMessage(submitError instanceof Error ? submitError.message : 'Could not send the payment prompt.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section id="pay-fees" className="rounded-2xl border border-slate-200 bg-white p-6">
      <h2 className="text-lg font-bold">Pay Fees with M-Pesa</h2>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        Enter the learner admission number and the Kenyan mobile number that should receive the payment prompt.
      </p>
      <form onSubmit={sendPrompt} className="mt-4 space-y-3">
        <label className="block text-sm font-medium text-slate-700">
          Admission number
          <input
            name="admission_number"
            required
            maxLength={64}
            autoComplete="off"
            defaultValue={defaultAdmissionNumber}
            className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46]"
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          M-Pesa phone number
          <input
            name="phone"
            type="tel"
            inputMode="tel"
            placeholder="+254 7XX XXX XXX"
            required
            maxLength={24}
            className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46]"
          />
        </label>
        {message && (
          <p role={error ? 'alert' : 'status'} className={`rounded-lg px-3 py-2 text-sm ${error ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'}`}>
            {message}
          </p>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
          style={{ backgroundColor: primaryColor }}
        >
          {submitting && <LoaderCircle size={16} className="animate-spin" />}
          {submitting ? 'Sending prompt…' : 'Send M-Pesa prompt'}
        </button>
      </form>
    </section>
  );
}
