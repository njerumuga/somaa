'use client';

import Link from 'next/link';
import { AlertTriangle, LoaderCircle, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

interface Learner {
  id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
}

interface Term {
  academic_year: number;
  term_number: number;
}

interface SuspensePayment {
  id: string;
  learner_id: string | null;
  trans_id: string;
  amount: number | string;
  payer_phone: string | null;
  payer_name: string | null;
  account_reference: string;
  paid_at: string;
  learner: Learner | null;
}

interface Invoice {
  id: string;
  balance: number | string;
  status: string;
  learner: Learner | null;
  term: Term | null;
}

function kes(value: string | number) {
  return new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES' }).format(Number(value));
}

export default function MpesaSuspensePage() {
  const [payments, setPayments] = useState<SuspensePayment[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [selectedInvoices, setSelectedInvoices] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [resolvingId, setResolvingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadSuspense = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/dashboard/fees/suspense');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load suspense payments.');
      setPayments(result.payments);
      setInvoices(result.invoices);
      setSelectedInvoices((prev) => {
        const next = { ...prev };
        for (const pmt of result.payments as SuspensePayment[]) {
          if (!next[pmt.id] && pmt.learner_id) {
            const match = (result.invoices as Invoice[]).find((inv) => inv.learner?.id === pmt.learner_id);
            if (match) next[pmt.id] = match.id;
          }
        }
        return next;
      });
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load suspense payments.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSuspense();
  }, [loadSuspense]);

  async function resolvePayment(payment: SuspensePayment) {
    const invoiceId = selectedInvoices[payment.id];
    if (!invoiceId) {
      setError('Select the invoice that should receive this payment.');
      return;
    }
    setResolvingId(payment.id);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/fees/suspense', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentId: payment.id, invoiceId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not resolve this payment.');
      setNotice(`${payment.trans_id} reconciled to the selected learner invoice.`);
      await loadSuspense();
    } catch (resolveError: unknown) {
      setError(resolveError instanceof Error ? resolveError.message : 'Could not resolve this payment.');
    } finally {
      setResolvingId('');
    }
  }

  async function dismissPayment(payment: SuspensePayment) {
    setResolvingId(payment.id);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/fees/suspense', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentId: payment.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not dismiss this receipt.');
      setNotice(`${payment.trans_id} dismissed from suspense.`);
      await loadSuspense();
    } catch (dismissError: unknown) {
      setError(dismissError instanceof Error ? dismissError.message : 'Could not dismiss this receipt.');
    } finally {
      setResolvingId('');
    }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-[#D97706]">FINANCE</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">M-Pesa Suspense</h1>
          <p className="mt-2 text-sm text-slate-600">Match unmatched Paybill references to the correct school fee invoice.</p>
        </div>
        <div className="flex gap-2">
          <Link href="/dashboard/fees" className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-white">
            Fee ledger
          </Link>
          <button onClick={() => void loadSuspense()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 disabled:opacity-50">
            <RefreshCw size={16} /> Refresh
          </button>
        </div>
      </div>

      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {loading ? (
        <div className="mt-12 flex items-center justify-center gap-2 text-sm text-slate-500">
          <LoaderCircle size={18} className="animate-spin" /> Loading unmatched payments…
        </div>
      ) : payments.length === 0 ? (
        <div className="mt-7 rounded-xl border border-emerald-200 bg-emerald-50 p-8 text-center">
          <p className="font-semibold text-emerald-900">No unmatched M-Pesa payments</p>
          <p className="mt-1 text-sm text-emerald-800">New unmatched Paybill receipts will appear here for bursar review.</p>
        </div>
      ) : (
        <div className="mt-7 space-y-4">
          {payments.map((payment) => (
            <article key={payment.id} className="rounded-xl border border-amber-200 bg-white p-5">
              <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={18} className="shrink-0 text-amber-600" />
                    <h2 className="font-bold text-[#0F172A]">{payment.trans_id}</h2>
                  </div>
                  <div className="mt-3 grid gap-x-8 gap-y-1.5 text-sm text-slate-600 sm:grid-cols-2">
                    <p><span className="font-semibold text-slate-800">Amount:</span> {kes(payment.amount)}</p>
                    <p><span className="font-semibold text-slate-800">Bill reference:</span> {payment.account_reference}</p>
                    <p><span className="font-semibold text-slate-800">Payer:</span> {payment.payer_name || '—'}</p>
                    <p><span className="font-semibold text-slate-800">Phone:</span> {payment.payer_phone || '—'}</p>
                    <p><span className="font-semibold text-slate-800">Learner match:</span> {payment.learner ? `${payment.learner.admission_number} · ${payment.learner.first_name} ${payment.learner.last_name}` : 'No admission number match'}</p>
                    <p><span className="font-semibold text-slate-800">Received:</span> {new Date(payment.paid_at).toLocaleString('en-KE')}</p>
                  </div>
                </div>
                <div className="flex w-full shrink-0 flex-col gap-2 xl:max-w-xl xl:flex-row">
                  <select
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46]"
                    aria-label={`Invoice for M-Pesa payment ${payment.trans_id}`}
                    value={selectedInvoices[payment.id] ?? ''}
                    onChange={(event) => setSelectedInvoices((current) => ({ ...current, [payment.id]: event.target.value }))}
                  >
                    <option value="">Select learner invoice…</option>
                    {invoices.map((invoice) => (
                      <option key={invoice.id} value={invoice.id}>
                        {invoice.learner
                          ? `${invoice.learner.admission_number} · ${invoice.learner.first_name} ${invoice.learner.last_name}`
                          : 'Learner unavailable'} · Term {invoice.term?.term_number ?? '?'} {invoice.term?.academic_year ?? ''} · Balance {kes(invoice.balance)}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => void resolvePayment(payment)}
                    disabled={resolvingId === payment.id || !invoices.length}
                    className="rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {resolvingId === payment.id ? 'Reconciling…' : 'Reconcile'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void dismissPayment(payment)}
                    disabled={resolvingId === payment.id}
                    className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                  >
                    Reject
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
