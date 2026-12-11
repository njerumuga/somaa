'use client';

import { FormEvent, useState } from 'react';
import { Building2, Check, Copy, FileCheck2, LoaderCircle, Smartphone } from 'lucide-react';

export interface PublicCollectionDetails {
  mode: 'managed' | 'bank_instructions' | 'custom_daraja';
  bankName: string | null;
  bankBranch: string | null;
  bankPaybill: string | null;
  bankAccountNumber: string | null;
  bankAccountName: string | null;
}

export function PublicFeePaymentWidget({
  schoolSlug,
  primaryColor,
  defaultAdmissionNumber = '',
  collection,
}: {
  schoolSlug: string;
  primaryColor: string;
  defaultAdmissionNumber?: string;
  collection?: PublicCollectionDetails;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const [copiedField, setCopiedField] = useState('');
  const [showProofForm, setShowProofForm] = useState(false);

  const mode = collection?.mode ?? 'managed';
  const hasBankDetails = Boolean(collection?.bankName && collection?.bankAccountNumber);

  function copyValue(label: string, value: string) {
    void navigator.clipboard?.writeText(value);
    setCopiedField(label);
    setTimeout(() => setCopiedField(''), 2000);
  }

  async function sendPrompt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setMessage('');
    setError(false);
    const formData = new FormData(event.currentTarget);
    const rawAmount = String(formData.get('amount') ?? '').trim();
    const amount = rawAmount ? Number(rawAmount) : undefined;
    try {
      const response = await fetch('/api/payments/stk-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audience: 'public',
          schoolSlug,
          admissionNumber: String(formData.get('admission_number') ?? '').trim(),
          phone: String(formData.get('phone') ?? '').trim(),
          ...(amount && Number.isFinite(amount) ? { amount: Math.floor(amount) } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not send the payment prompt.');
      setMessage(
        amount
          ? `Payment prompt for Ksh ${Math.floor(amount).toLocaleString('en-KE')} sent. Check your phone and enter your M-Pesa PIN.`
          : 'Payment prompt sent. Check your phone and enter your M-Pesa PIN to pay the outstanding balance.',
      );
    } catch (submitError: unknown) {
      setError(true);
      setMessage(submitError instanceof Error ? submitError.message : 'Could not send the payment prompt.');
    } finally {
      setSubmitting(false);
    }
  }

  async function submitBankProof(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setMessage('');
    setError(false);
    const formData = new FormData(event.currentTarget);
    try {
      const response = await fetch('/api/payments/bank-proof', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audience: 'public',
          schoolSlug,
          admissionNumber: String(formData.get('admission_number') ?? '').trim(),
          amount: Number(formData.get('amount') ?? 0),
          reference: String(formData.get('reference') ?? '').trim(),
          payerName: String(formData.get('payer_name') ?? '').trim(),
          payerPhone: String(formData.get('payer_phone') ?? '').trim(),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not submit payment receipt.');
      setMessage(
        'Bank receipt submitted! Once the bursar confirms the bank credit, the learner fee balance and next-term credit update automatically.',
      );
      setShowProofForm(false);
    } catch (submitError: unknown) {
      setError(true);
      setMessage(submitError instanceof Error ? submitError.message : 'Could not submit payment receipt.');
    } finally {
      setSubmitting(false);
    }
  }

  if (mode === 'bank_instructions' && hasBankDetails && collection) {
    return (
      <section id="pay-fees" className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: primaryColor }}>
          <Building2 size={18} />
          <span>OFFICIAL SCHOOL FEE ACCOUNT</span>
        </div>
        <h2 className="mt-2 text-lg font-bold text-slate-900">Pay School Fees via Bank / M-Pesa Paybill</h2>
        <p className="mt-1.5 text-sm leading-6 text-slate-600">
          Send any amount directly from your M-Pesa or banking app using the official school settlement details below. Use the learner&apos;s <strong>Admission Number</strong> as the reference.
        </p>
        <dl className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-1 text-sm">
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-slate-500">Bank</dt>
            <dd className="font-semibold text-slate-900">
              {collection.bankName}{collection.bankBranch ? ` (${collection.bankBranch})` : ''}
            </dd>
          </div>
          {collection.bankAccountName && (
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-slate-500">Account name</dt>
              <dd className="font-semibold text-slate-900">{collection.bankAccountName}</dd>
            </div>
          )}
          {collection.bankPaybill && (
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-slate-500">M-Pesa Paybill</dt>
              <dd className="flex items-center gap-2 font-mono font-bold text-slate-900">
                <span>{collection.bankPaybill}</span>
                <button
                  type="button"
                  onClick={() => copyValue('paybill', collection.bankPaybill!)}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 font-sans text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  {copiedField === 'paybill' ? <Check size={12} /> : <Copy size={12} />}
                  {copiedField === 'paybill' ? 'Copied' : 'Copy'}
                </button>
              </dd>
            </div>
          )}
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-slate-500">Account number</dt>
            <dd className="flex items-center gap-2 font-mono font-bold text-slate-900">
              <span>{collection.bankAccountNumber}</span>
              <button
                type="button"
                onClick={() => copyValue('account', collection.bankAccountNumber!)}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 font-sans text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                {copiedField === 'account' ? <Check size={12} /> : <Copy size={12} />}
                {copiedField === 'account' ? 'Copied' : 'Copy'}
              </button>
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-slate-500">Payment reference</dt>
            <dd className="font-semibold text-slate-900">{defaultAdmissionNumber || 'Learner Admission Number'}</dd>
          </div>
        </dl>

        {message && (
          <p role={error ? 'alert' : 'status'} className={`mt-4 rounded-lg px-3 py-2 text-sm ${error ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'}`}>
            {message}
          </p>
        )}

        <div className="mt-4">
          {!showProofForm ? (
            <button
              type="button"
              onClick={() => setShowProofForm(true)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: primaryColor }}
            >
              <FileCheck2 size={16} />
              Already Paid? Submit Bank / Paybill Receipt
            </button>
          ) : (
            <form onSubmit={submitBankProof} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold text-slate-900">Submit Payment Reference</p>
                <button type="button" onClick={() => setShowProofForm(false)} className="text-xs font-medium text-slate-500 hover:text-slate-700">
                  Cancel
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-slate-700">
                  Admission number
                  <input
                    name="admission_number"
                    required
                    maxLength={64}
                    defaultValue={defaultAdmissionNumber}
                    placeholder="e.g. 001/26"
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#065F46]"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Amount paid (KES)
                  <input
                    name="amount"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={2500000}
                    step={1}
                    required
                    placeholder="e.g. 15000"
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#065F46]"
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-slate-700">
                  M-Pesa / Bank ref code
                  <input
                    name="reference"
                    required
                    maxLength={64}
                    placeholder="e.g. QK89X21L9P"
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm uppercase outline-none focus:border-[#065F46]"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Payer full name
                  <input
                    name="payer_name"
                    required
                    maxLength={120}
                    placeholder="e.g. Jane Mwangi"
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#065F46]"
                  />
                </label>
              </div>
              <label className="block text-xs font-medium text-slate-700">
                Payer phone number <span className="font-normal text-slate-500">(optional, for SMS receipt)</span>
                <input
                  name="payer_phone"
                  type="tel"
                  inputMode="tel"
                  maxLength={24}
                  placeholder="+254 7XX XXX XXX"
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#065F46]"
                />
              </label>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                style={{ backgroundColor: primaryColor }}
              >
                {submitting && <LoaderCircle size={16} className="animate-spin" />}
                {submitting ? 'Submitting receipt…' : 'Submit Receipt for Verification'}
              </button>
            </form>
          )}
        </div>
      </section>
    );
  }

  return (
    <section id="pay-fees" className="rounded-2xl border border-slate-200 bg-white p-6">
      <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: primaryColor }}>
        <Smartphone size={18} />
        <span>INSTANT M-PESA EXPRESS</span>
      </div>
      <h2 className="mt-2 text-lg font-bold text-slate-900">Pay Fees with M-Pesa</h2>
      <p className="mt-1.5 text-sm leading-6 text-slate-600">
        Enter the learner admission number, your M-Pesa phone number, and any amount you wish to pay today. Any extra payment rolls forward as credit for next term.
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
            placeholder="e.g. 001/26"
            className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46]"
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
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
          <label className="block text-sm font-medium text-slate-700">
            Amount in KES <span className="font-normal text-slate-500">(optional)</span>
            <input
              name="amount"
              type="number"
              inputMode="numeric"
              min={1}
              max={250000}
              step={1}
              placeholder="Full balance"
              className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46]"
            />
          </label>
        </div>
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
