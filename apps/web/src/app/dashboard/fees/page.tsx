'use client';

import { LoaderCircle, Plus, ReceiptText, RefreshCw, X } from 'lucide-react';
import { Send } from 'lucide-react';
import Link from 'next/link';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';

interface Term {
  id: string;
  academic_year: number;
  term_number: number;
  is_current: boolean;
}

interface Stream {
  id: string;
  grade_level: string;
  stream_name: string;
}

interface FeeStructure {
  id: string;
  grade_level: string;
  boarding_status: 'day' | 'boarding';
  amount: number | string;
}

interface Learner {
  id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
  boarding_status: 'day' | 'boarding';
  stream_id: string;
  guardian_phone: string | null;
  stream: Stream | null;
}

interface Invoice {
  id: string;
  learner_id: string;
  billed_amount: number | string;
  paid_amount: number | string;
  balance: number | string;
  status: string;
  learner: Learner | null;
}

interface Payment {
  id: string;
  invoice_id: string | null;
  trans_id: string;
  payment_channel: string;
  amount: number | string;
  payer_name: string | null;
  paid_at: string;
}

interface Workspace {
  school: { name: string };
  terms: Term[];
  term: Term | null;
  streams: Stream[];
  structures: FeeStructure[];
  invoices: Invoice[];
  payments: Payment[];
}

interface ReceiptInvoice {
  id: string;
  learner: Learner | null;
  balance: number | string;
}

const fieldClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

function formatKes(amount: number | string) {
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    maximumFractionDigits: 2,
  }).format(Number(amount));
}

function learnerLabel(learner: Learner | null) {
  if (!learner) return 'Learner unavailable';
  return `${learner.admission_number} · ${learner.first_name} ${learner.last_name}`;
}

export default function FeesPage() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [termId, setTermId] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingStructure, setSavingStructure] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [savingReceipt, setSavingReceipt] = useState(false);
  const [sendingStk, setSendingStk] = useState(false);
  const [sendingReminders, setSendingReminders] = useState(false);
  const [reminderCampaignId, setReminderCampaignId] = useState('');
  const [gradeLevel, setGradeLevel] = useState('');
  const [boardingStatus, setBoardingStatus] = useState<'day' | 'boarding'>('day');
  const [amount, setAmount] = useState('');
  const [search, setSearch] = useState('');
  const [streamFilter, setStreamFilter] = useState('');
  const [receiptInvoice, setReceiptInvoice] = useState<ReceiptInvoice | null>(null);
  const [stkInvoice, setStkInvoice] = useState<Invoice | null>(null);
  const [stkPhone, setStkPhone] = useState('');
  const [receiptAmount, setReceiptAmount] = useState('');
  const [receiptMethod, setReceiptMethod] = useState<'cash' | 'bank' | 'mpesa_c2b'>('cash');
  const [receiptReference, setReceiptReference] = useState('');
  const [payerName, setPayerName] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const requestId = useRef(0);

  const loadWorkspace = useCallback(async (requestedTermId?: string) => {
    const request = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const url = requestedTermId
        ? `/api/dashboard/fees?termId=${encodeURIComponent(requestedTermId)}`
        : '/api/dashboard/fees';
      const response = await fetch(url);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load the fee ledger.');
      if (request === requestId.current) {
        setWorkspace(result);
        if (!requestedTermId && result.term?.id) setTermId(result.term.id);
      }
    } catch (loadError: unknown) {
      if (request === requestId.current) {
        setError(loadError instanceof Error ? loadError.message : 'Could not load the fee ledger.');
      }
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const activeTerm = workspace?.term?.is_current === true;
  const gradeOptions = useMemo(
    () => [...new Set((workspace?.streams ?? []).map((stream) => stream.grade_level))].sort(),
    [workspace?.streams],
  );
  const invoices = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (workspace?.invoices ?? []).filter((invoice) => {
      if (streamFilter && invoice.learner?.stream_id !== streamFilter) return false;
      if (!needle) return true;
      const learner = invoice.learner;
      return [
        learner?.admission_number,
        learner?.first_name,
        learner?.last_name,
        learner?.stream?.grade_level,
        learner?.stream?.stream_name,
      ].some((value) => value?.toLowerCase().includes(needle));
    });
  }, [search, streamFilter, workspace?.invoices]);

  const totals = useMemo(() => {
    return (workspace?.invoices ?? []).reduce(
      (summary, invoice) => {
        summary.billed += Number(invoice.billed_amount);
        summary.paid += Number(invoice.paid_amount);
        summary.balance += Number(invoice.balance);
        return summary;
      },
      { billed: 0, paid: 0, balance: 0 },
    );
  }, [workspace?.invoices]);

  async function saveStructure(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!termId || !gradeLevel.trim()) return;
    setSavingStructure(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/fees', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ termId, gradeLevel: gradeLevel.trim(), boardingStatus, amount }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save this fee structure.');
      setNotice(`Fee structure saved for ${gradeLevel.trim()} (${boardingStatus}).`);
      setAmount('');
      await loadWorkspace(termId);
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save the fee structure.');
    } finally {
      setSavingStructure(false);
    }
  }

  async function generateInvoices() {
    if (!termId) return;
    setGenerating(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/fees/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ termId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not generate fee invoices.');
      setNotice(`${result.created} invoice${result.created === 1 ? '' : 's'} generated. Existing invoices were left unchanged.`);
      await loadWorkspace(termId);
    } catch (generateError: unknown) {
      setError(generateError instanceof Error ? generateError.message : 'Could not generate invoices.');
    } finally {
      setGenerating(false);
    }
  }

  function openReceipt(invoice: Invoice) {
    setReceiptInvoice(invoice);
    setReceiptAmount(Number(invoice.balance) > 0 ? String(invoice.balance) : '');
    setReceiptMethod('cash');
    setReceiptReference('');
    setPayerName('');
    setError('');
  }

  async function saveReceipt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!receiptInvoice) return;
    setSavingReceipt(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/fees/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceId: receiptInvoice.id,
          amount: receiptAmount,
          method: receiptMethod,
          reference: receiptReference.trim(),
          payerName: payerName.trim(),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not record this receipt.');
      setReceiptInvoice(null);
      setNotice('Payment receipt recorded and invoice balance updated.');
      await loadWorkspace(termId);
    } catch (receiptError: unknown) {
      setError(receiptError instanceof Error ? receiptError.message : 'Could not record this receipt.');
    } finally {
      setSavingReceipt(false);
    }
  }

  function openStkPrompt(invoice: Invoice) {
    setStkInvoice(invoice);
    setStkPhone(invoice.learner?.guardian_phone ?? '');
    setError('');
  }

  async function sendStkPrompt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!stkInvoice) return;
    setSendingStk(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/payments/stk-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audience: 'staff', invoiceId: stkInvoice.id, phone: stkPhone.trim() }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not send the M-Pesa prompt.');
      setStkInvoice(null);
      setNotice('M-Pesa prompt sent. Ask the payer to complete it on their phone.');
    } catch (stkError: unknown) {
      setError(stkError instanceof Error ? stkError.message : 'Could not send the M-Pesa prompt.');
    } finally {
      setSendingStk(false);
    }
  }

  async function sendArrearsReminders() {
    if (!termId || !window.confirm('Queue SMS arrears reminders for guardians with outstanding balances in this term?')) return;
    const campaignId = reminderCampaignId || crypto.randomUUID();
    setReminderCampaignId(campaignId);
    setSendingReminders(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/fees/reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ termId, campaignId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not queue fee reminders.');
      setReminderCampaignId('');
      setNotice(`${result.queued} fee reminder${result.queued === 1 ? '' : 's'} queued${result.skipped ? `; ${result.skipped} invoice(s) had no guardian phone` : ''}.`);
    } catch (reminderError: unknown) {
      setError(reminderError instanceof Error ? reminderError.message : 'Could not queue fee reminders.');
    } finally {
      setSendingReminders(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-[#D97706]">FINANCE</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Fee Ledger</h1>
          <p className="mt-2 text-sm text-slate-600">Set term fees, issue invoices, and record cash, bank, and M-Pesa references in KES.</p>
        </div>
        <label className="w-full text-sm font-medium text-slate-700 sm:max-w-xs">
          Academic term
          <select
            className={fieldClass}
            value={termId}
            disabled={loading}
            onChange={(event) => {
              const nextId = event.target.value;
              setTermId(nextId);
              setNotice('');
              void loadWorkspace(nextId);
            }}
          >
            <option value="">Select term</option>
            {(workspace?.terms ?? []).map((term) => (
              <option key={term.id} value={term.id}>
                {term.academic_year} · Term {term.term_number}{term.is_current ? ' (Current)' : ''}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {loading ? (
        <div className="mt-10 flex items-center justify-center gap-2 text-sm text-slate-500">
          <LoaderCircle size={18} className="animate-spin" /> Loading fee ledger…
        </div>
      ) : !workspace?.term ? (
        <div className="mt-7 rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          No active term is configured. Add the current academic term before creating fee invoices.
        </div>
      ) : (
        <>
          <div className="mt-7 grid gap-4 sm:grid-cols-3">
            {[
              { label: 'Total billed', value: totals.billed },
              { label: 'Total received', value: totals.paid },
              { label: 'Outstanding balance', value: totals.balance },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-sm font-medium text-slate-500">{item.label}</p>
                <p className="mt-2 text-2xl font-bold text-[#0F172A]">{formatKes(item.value)}</p>
              </div>
            ))}
          </div>

          <section className="mt-7 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="font-bold text-[#0F172A]">Termly fee structures</h2>
                <p className="mt-1 text-sm text-slate-500">Set a fee amount for each grade and boarding status.</p>
              </div>
              {!activeTerm && (
                <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                  Editing and invoice generation are available for the active term only.
                </span>
              )}
            </div>
            <form onSubmit={saveStructure} className="mt-5 grid gap-4 md:grid-cols-[1.4fr_1fr_1fr_auto] md:items-end">
              <label className="text-sm font-medium text-slate-700">
                Grade level
                <input className={fieldClass} list="fee-grade-levels" value={gradeLevel} onChange={(event) => setGradeLevel(event.target.value)} maxLength={80} required />
                <datalist id="fee-grade-levels">
                  {gradeOptions.map((grade) => <option key={grade} value={grade} />)}
                </datalist>
              </label>
              <label className="text-sm font-medium text-slate-700">
                Boarding status
                <select className={fieldClass} value={boardingStatus} onChange={(event) => setBoardingStatus(event.target.value as 'day' | 'boarding')}>
                  <option value="day">Day</option>
                  <option value="boarding">Boarding</option>
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">
                Amount (KES)
                <input className={fieldClass} type="number" min="0.01" max="9999999999.99" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required />
              </label>
              <button
                type="submit"
                disabled={!activeTerm || savingStructure}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {savingStructure ? <LoaderCircle size={16} className="animate-spin" /> : <Plus size={16} />}
                Save fee
              </button>
            </form>

            {workspace.structures.length > 0 && (
              <div className="mt-5 overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="border-y border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Grade</th>
                      <th className="px-4 py-2.5">Boarding status</th>
                      <th className="px-4 py-2.5">Term fee</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {workspace.structures.map((structure) => (
                      <tr key={structure.id}>
                        <td className="px-4 py-3 font-medium text-slate-800">{structure.grade_level}</td>
                        <td className="px-4 py-3 capitalize text-slate-600">{structure.boarding_status}</td>
                        <td className="px-4 py-3 text-slate-700">{formatKes(structure.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-col gap-4 border-b border-slate-200 p-5 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="font-bold text-[#0F172A]">Learner invoices</h2>
                <p className="mt-1 text-sm text-slate-500">Generate invoices for active learners using their grade and boarding status.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/dashboard/fees/suspense"
                  className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  M-Pesa suspense
                </Link>
                <button
                  onClick={sendArrearsReminders}
                  disabled={sendingReminders || !workspace.invoices.some((invoice) => Number(invoice.balance) > 0)}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-[#065F46] px-3 py-2.5 text-sm font-semibold text-[#065F46] hover:bg-emerald-50 disabled:opacity-50"
                >
                  {sendingReminders ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} />}
                  {sendingReminders ? 'Queuing…' : 'Send arrears SMS'}
                </button>
                <button
                  onClick={generateInvoices}
                  disabled={!activeTerm || generating || workspace.streams.length === 0}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#D97706] px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  {generating ? <LoaderCircle size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                  {generating ? 'Generating…' : 'Generate term invoices'}
                </button>
              </div>
            </div>

            <div className="grid gap-3 p-5 md:grid-cols-[1fr_16rem]">
              <input
                className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46]"
                placeholder="Search learner or admission number"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Search fee invoices"
              />
              <select
                className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46]"
                value={streamFilter}
                onChange={(event) => setStreamFilter(event.target.value)}
                aria-label="Filter invoices by stream"
              >
                <option value="">All streams</option>
                {workspace.streams.map((stream) => (
                  <option key={stream.id} value={stream.id}>{stream.grade_level} · {stream.stream_name}</option>
                ))}
              </select>
            </div>

            {invoices.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Learner</th>
                      <th className="px-5 py-3">Stream</th>
                      <th className="px-5 py-3">Billed</th>
                      <th className="px-5 py-3">Paid</th>
                      <th className="px-5 py-3">Balance</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoices.map((invoice) => (
                      <tr key={invoice.id}>
                        <td className="whitespace-nowrap px-5 py-3 font-medium text-slate-800">{learnerLabel(invoice.learner)}</td>
                        <td className="whitespace-nowrap px-5 py-3 text-slate-600">
                          {invoice.learner?.stream
                            ? `${invoice.learner.stream.grade_level} · ${invoice.learner.stream.stream_name}`
                            : '—'}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 text-slate-700">{formatKes(invoice.billed_amount)}</td>
                        <td className="whitespace-nowrap px-5 py-3 text-slate-700">{formatKes(invoice.paid_amount)}</td>
                        <td className="whitespace-nowrap px-5 py-3 font-semibold text-slate-900">{formatKes(invoice.balance)}</td>
                        <td className="px-5 py-3">
                          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                            invoice.status === 'paid' ? 'bg-emerald-50 text-emerald-700' :
                              invoice.status === 'overpaid' ? 'bg-blue-50 text-blue-700' :
                                invoice.status === 'partial' ? 'bg-amber-50 text-amber-700' :
                                  'bg-slate-100 text-slate-600'
                          }`}>{invoice.status}</span>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 text-right">
                          <div className="inline-flex gap-2">
                            <button
                              onClick={() => openStkPrompt(invoice)}
                              disabled={Number(invoice.balance) <= 0}
                              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-[#065F46] hover:bg-emerald-50 disabled:opacity-50"
                            >
                              <Send size={14} /> Send STK
                            </button>
                            <button
                              onClick={() => openReceipt(invoice)}
                              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <ReceiptText size={14} /> Record receipt
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="px-5 pb-8 text-center text-sm text-slate-500">
                {workspace.invoices.length
                  ? 'No invoices match this search.'
                  : 'No invoices found for this term. Set fee structures, then generate invoices.'}
              </p>
            )}
          </section>

          <section className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 p-5">
              <h2 className="font-bold text-[#0F172A]">Payment receipts</h2>
              <p className="mt-1 text-sm text-slate-500">Manual receipts and references recorded against this term&apos;s invoices.</p>
            </div>
            {workspace.payments.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Reference</th>
                      <th className="px-5 py-3">Payer</th>
                      <th className="px-5 py-3">Method</th>
                      <th className="px-5 py-3">Amount</th>
                      <th className="px-5 py-3">Received</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {workspace.payments.map((payment) => (
                      <tr key={payment.id}>
                        <td className="px-5 py-3 font-medium text-slate-800">{payment.trans_id}</td>
                        <td className="px-5 py-3 text-slate-600">{payment.payer_name || '—'}</td>
                        <td className="px-5 py-3 capitalize text-slate-600">{payment.payment_channel.replace('_', ' ')}</td>
                        <td className="px-5 py-3 text-slate-700">{formatKes(payment.amount)}</td>
                        <td className="whitespace-nowrap px-5 py-3 text-slate-600">
                          {new Date(payment.paid_at).toLocaleString('en-KE')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="p-8 text-center text-sm text-slate-500">No receipts have been recorded for this term.</p>
            )}
          </section>
        </>
      )}

      {receiptInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !savingReceipt) setReceiptInvoice(null);
        }}>
          <section role="dialog" aria-modal="true" aria-labelledby="receipt-title" className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="receipt-title" className="text-lg font-bold text-[#0F172A]">Record payment receipt</h2>
                <p className="mt-1 text-sm text-slate-500">{learnerLabel(receiptInvoice.learner)}</p>
              </div>
              <button type="button" aria-label="Close dialog" disabled={savingReceipt} onClick={() => setReceiptInvoice(null)} className="rounded-md p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-50">
                <X size={20} />
              </button>
            </div>
            <form className="mt-5 space-y-4" onSubmit={saveReceipt}>
              <label className="block text-sm font-medium text-slate-700">
                Amount (KES)
                <input className={fieldClass} type="number" min="0.01" max="9999999999.99" step="0.01" required value={receiptAmount} onChange={(event) => setReceiptAmount(event.target.value)} />
                <span className="mt-1 block text-xs text-slate-500">Current balance: {formatKes(receiptInvoice.balance)}</span>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Payment method
                <select className={fieldClass} value={receiptMethod} onChange={(event) => setReceiptMethod(event.target.value as 'cash' | 'bank' | 'mpesa_c2b')}>
                  <option value="cash">Cash</option>
                  <option value="bank">Bank</option>
                  <option value="mpesa_c2b">M-Pesa</option>
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Receipt / transaction reference
                <input className={fieldClass} maxLength={120} required value={receiptReference} onChange={(event) => setReceiptReference(event.target.value)} />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Payer name (optional)
                <input className={fieldClass} maxLength={120} value={payerName} onChange={(event) => setPayerName(event.target.value)} />
              </label>
              {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <div className="flex justify-end gap-3 pt-1">
                <button type="button" onClick={() => setReceiptInvoice(null)} disabled={savingReceipt} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50">
                  Cancel
                </button>
                <button type="submit" disabled={savingReceipt} className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                  {savingReceipt && <LoaderCircle size={16} className="animate-spin" />}
                  {savingReceipt ? 'Saving…' : 'Save receipt'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {stkInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !sendingStk) setStkInvoice(null);
          }}
        >
          <section role="dialog" aria-modal="true" aria-labelledby="stk-title" className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="stk-title" className="text-lg font-bold text-[#0F172A]">Send M-Pesa payment prompt</h2>
                <p className="mt-1 text-sm text-slate-500">{learnerLabel(stkInvoice.learner)}</p>
              </div>
              <button type="button" aria-label="Close dialog" disabled={sendingStk} onClick={() => setStkInvoice(null)} className="rounded-md p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-50">
                <X size={20} />
              </button>
            </div>
            <form className="mt-5 space-y-4" onSubmit={sendStkPrompt}>
              <label className="block text-sm font-medium text-slate-700">
                Kenyan mobile number
                <input
                  className={fieldClass}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="+254 7XX XXX XXX"
                  maxLength={24}
                  required
                  value={stkPhone}
                  onChange={(event) => setStkPhone(event.target.value)}
                />
              </label>
              <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                M-Pesa will request <strong>{formatKes(stkInvoice.balance)}</strong>, the invoice&apos;s current full balance.
              </p>
              {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setStkInvoice(null)} disabled={sendingStk} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50">
                  Cancel
                </button>
                <button type="submit" disabled={sendingStk} className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                  {sendingStk && <LoaderCircle size={16} className="animate-spin" />}
                  {sendingStk ? 'Sending…' : 'Send prompt'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
