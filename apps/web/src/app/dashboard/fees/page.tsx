'use client';

import { Ban, Download, FileText, LoaderCircle, Plus, Printer, ReceiptText, RefreshCw, X } from 'lucide-react';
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
  voided_at: string | null;
  void_reason: string | null;
}

interface CreditRollover {
  id: string;
  source_invoice_id: string;
  target_invoice_id: string;
  amount: number | string;
  created_at: string;
}

interface Workspace {
  school: { name: string };
  terms: Term[];
  term: Term | null;
  streams: Stream[];
  structures: FeeStructure[];
  invoices: Invoice[];
  payments: Payment[];
  creditRollovers: CreditRollover[];
  creditRolloversOut: CreditRollover[];
}

interface ReceiptInvoice {
  id: string;
  learner: Learner | null;
  balance: number | string;
}

const fieldClass =
  'mt-1.5 block w-full glass-input outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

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
  const [reportGrade, setReportGrade] = useState('');
  const [reportStream, setReportStream] = useState('');
  const [reportBalanceStatus, setReportBalanceStatus] = useState<'all' | 'arrears' | 'cleared'>('all');
  const [selectedStatementIds, setSelectedStatementIds] = useState<string[]>([]);
  const [printStatementIds, setPrintStatementIds] = useState<string[]>([]);
  const [printPayment, setPrintPayment] = useState<Payment | null>(null);
  const [receiptInvoice, setReceiptInvoice] = useState<ReceiptInvoice | null>(null);
  const [stkInvoice, setStkInvoice] = useState<Invoice | null>(null);
  const [stkPhone, setStkPhone] = useState('');
  const [receiptAmount, setReceiptAmount] = useState('');
  const [receiptMethod, setReceiptMethod] = useState<'cash' | 'bank' | 'mpesa_c2b' | 'in_kind_food'>('cash');
  const [foodItem, setFoodItem] = useState('');
  const [foodQuantity, setFoodQuantity] = useState('');
  const [receiptReference, setReceiptReference] = useState('');
  const [payerName, setPayerName] = useState('');
  const [voidingPayment, setVoidingPayment] = useState<Payment | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [savingVoid, setSavingVoid] = useState(false);
  const [rolloverOpen, setRolloverOpen] = useState(false);
  const [newTermYear, setNewTermYear] = useState<number>(new Date().getFullYear());
  const [newTermNum, setNewTermNum] = useState<1 | 2 | 3>(1);
  const [newTermStart, setNewTermStart] = useState(`${new Date().getFullYear()}-01-06`);
  const [newTermEnd, setNewTermEnd] = useState(`${new Date().getFullYear()}-04-04`);
  const [autoRolloverInvoices, setAutoRolloverInvoices] = useState(true);
  const [creatingTerm, setCreatingTerm] = useState(false);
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
        setSelectedStatementIds([]);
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

  useEffect(() => {
    const clearPrintView = () => {
      setPrintStatementIds([]);
      setPrintPayment(null);
    };
    window.addEventListener('afterprint', clearPrintView);
    return () => window.removeEventListener('afterprint', clearPrintView);
  }, []);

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

  const invoiceById = useMemo(
    () => new Map((workspace?.invoices ?? []).map((invoice) => [invoice.id, invoice] as const)),
    [workspace?.invoices],
  );

  const lastPaymentByInvoice = useMemo(() => {
    const latest = new Map<string, Payment>();
    for (const payment of workspace?.payments ?? []) {
      if (payment.voided_at || !payment.invoice_id) continue;
      if (!latest.has(payment.invoice_id)) {
        latest.set(payment.invoice_id, payment);
      }
    }
    return latest;
  }, [workspace?.payments]);

  const statementRows = useMemo(() => (workspace?.invoices ?? []).filter((invoice) => {
    const learner = invoice.learner;
    if (reportGrade && learner?.stream?.grade_level !== reportGrade) return false;
    if (reportStream && learner?.stream_id !== reportStream) return false;
    const balance = Number(invoice.balance);
    if (reportBalanceStatus === 'arrears' && balance <= 0) return false;
    if (reportBalanceStatus === 'cleared' && balance > 0) return false;
    return true;
  }), [reportBalanceStatus, reportGrade, reportStream, workspace?.invoices]);

  const arrearsRows = useMemo(() => (workspace?.invoices ?? []).filter((invoice) =>
    Number(invoice.balance) > 0
    && (!reportGrade || invoice.learner?.stream?.grade_level === reportGrade)
    && (!reportStream || invoice.learner?.stream_id === reportStream),
  ), [reportGrade, reportStream, workspace?.invoices]);

  const creditByInvoice = useMemo(() => {
    const credits = new Map<string, number>();
    for (const rollover of workspace?.creditRollovers ?? []) {
      credits.set(
        rollover.target_invoice_id,
        (credits.get(rollover.target_invoice_id) ?? 0) + Number(rollover.amount),
      );
    }
    return credits;
  }, [workspace?.creditRollovers]);
  const creditOutByInvoice = useMemo(() => {
    const credits = new Map<string, number>();
    for (const rollover of workspace?.creditRolloversOut ?? []) {
      credits.set(
        rollover.source_invoice_id,
        (credits.get(rollover.source_invoice_id) ?? 0) + Number(rollover.amount),
      );
    }
    return credits;
  }, [workspace?.creditRolloversOut]);
  const totals = useMemo(() => (workspace?.invoices ?? []).reduce(
    (summary, invoice) => {
      summary.billed += Number(invoice.billed_amount);
      summary.paid += Number(invoice.paid_amount);
      summary.balance += Number(invoice.balance) + (creditOutByInvoice.get(invoice.id) ?? 0);
      return summary;
    },
    { billed: 0, paid: 0, balance: 0 },
  ), [creditOutByInvoice, workspace?.invoices]);
  const statementTotals = useMemo(() => statementRows.reduce(
    (summary, invoice) => {
      const currentBalance = Number(invoice.balance) + (creditOutByInvoice.get(invoice.id) ?? 0);
      summary.billed += Number(invoice.billed_amount);
      summary.paid += Number(invoice.paid_amount);
      summary.balance += currentBalance;
      summary.credit += Math.max(-currentBalance, 0);
      return summary;
    },
    { billed: 0, paid: 0, balance: 0, credit: 0 },
  ), [creditOutByInvoice, statementRows]);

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
      const appliedCredit = Number(result.creditApplied ?? 0);
      setNotice(
        `${result.created} invoice${result.created === 1 ? '' : 's'} generated.`
        + (appliedCredit > 0 ? ` ${formatKes(appliedCredit)} in prior-term credit was applied automatically.` : ' Any available prior-term credit was checked and applied.'),
      );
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
    setFoodItem('');
    setFoodQuantity('');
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
          foodItem: foodItem.trim(),
          foodQuantity: foodQuantity.trim(),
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

  function openVoidModal(payment: Payment) {
    setVoidingPayment(payment);
    setVoidReason('');
    setError('');
  }

  async function confirmVoidPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!voidingPayment) return;
    setSavingVoid(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/dashboard/fees/payments/${voidingPayment.id}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not void this payment receipt.');
      setVoidingPayment(null);
      setVoidReason('');
      setNotice(`Receipt ${voidingPayment.trans_id} voided and invoice balance restored.`);
      await loadWorkspace(termId);
    } catch (voidError: unknown) {
      setError(voidError instanceof Error ? voidError.message : 'Could not void this payment receipt.');
    } finally {
      setSavingVoid(false);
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

  function exportArrearsCsv() {
    if (!workspace) return;
    const cell = (value: string | number) => {
      const text = String(value);
      const safe = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
      return `"${safe.replaceAll('"', '""')}"`;
    };
    const rows = [
      ['Admission Number', 'Learner Name', 'Grade', 'Stream', 'Billed (KES)', 'Paid (KES)', 'Arrears (KES)', 'Last Payment Reference', 'Last Payment Method'],
      ...arrearsRows.map((invoice) => {
        const payment = lastPaymentByInvoice.get(invoice.id);
        return [
          invoice.learner?.admission_number ?? '',
          invoice.learner ? `${invoice.learner.first_name} ${invoice.learner.last_name}` : '',
          invoice.learner?.stream?.grade_level ?? '',
          invoice.learner?.stream?.stream_name ?? '',
          Number(invoice.billed_amount).toFixed(2),
          Number(invoice.paid_amount).toFixed(2),
          Number(invoice.balance).toFixed(2),
          payment?.trans_id ?? '',
          payment?.payment_channel.replaceAll('_', ' ') ?? '',
        ];
      }),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(cell).join(',')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `arrears-${workspace.term?.academic_year}-term-${workspace.term?.term_number}.csv`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function printStatements(invoiceIds: string[]) {
    if (!invoiceIds.length) return;
    setPrintPayment(null);
    setPrintStatementIds(invoiceIds);
    window.setTimeout(() => window.print(), 150);
  }

  function handlePrintReceipt(payment: Payment) {
    setPrintStatementIds([]);
    setPrintPayment(payment);
    window.setTimeout(() => window.print(), 150);
  }

  function toggleStatementSelection(invoiceId: string) {
    setSelectedStatementIds((current) => current.includes(invoiceId)
      ? current.filter((id) => id !== invoiceId)
      : [...current, invoiceId]);
  }

  async function createTermRollover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreatingTerm(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/fees/terms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          academicYear: Number(newTermYear),
          termNumber: newTermNum,
          startDate: newTermStart,
          endDate: newTermEnd,
          autoGenerateInvoices: autoRolloverInvoices,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not start new academic term.');
      setRolloverOpen(false);
      setTermId(result.term.id);
      setNotice(
        `Activated ${result.term.academic_year} · Term ${result.term.term_number}.` +
          (autoRolloverInvoices
            ? ` Issued ${result.invoicesCreated} invoice(s) with prior balances & credits carried forward.`
            : ''),
      );
      await loadWorkspace(result.term.id);
    } catch (rollErr: unknown) {
      setError(rollErr instanceof Error ? rollErr.message : 'Could not start new academic term.');
    } finally {
      setCreatingTerm(false);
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
        <div className="flex w-full flex-col gap-2 sm:max-w-md sm:flex-row sm:items-end">
          <label className="flex-1 text-sm font-medium text-slate-700">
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
          <button
            type="button"
            onClick={() => setRolloverOpen(true)}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#065F46] bg-white/85 px-3.5 py-2.5 text-sm font-semibold text-[#065F46] shadow-sm hover:bg-emerald-50"
          >
            <Plus size={15} /> New Term &amp; Rollover
          </button>
        </div>
      </div>

      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {loading ? (
        <div className="mt-10 flex items-center justify-center gap-2 text-sm text-slate-500">
          <LoaderCircle size={18} className="animate-spin" /> Loading fee ledger…
        </div>
      ) : !workspace?.term ? (
        <div className="mt-7 glass-card p-8 text-center text-sm text-slate-600">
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
              <div key={item.label} className="glass-card p-5">
                <p className="text-sm font-medium text-slate-500">{item.label}</p>
                <p className="mt-2 text-2xl font-bold text-[#0F172A]">{formatKes(item.value)}</p>
              </div>
            ))}
          </div>

          <section className="mt-7 glass-card p-5">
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
                Grade / class level
                {gradeOptions.length > 0 ? (
                  <select
                    className={fieldClass}
                    value={gradeLevel}
                    onChange={(event) => setGradeLevel(event.target.value)}
                    required
                  >
                    <option value="" disabled>Select available class</option>
                    {gradeOptions.map((grade) => (
                      <option key={grade} value={grade}>{grade}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    className={fieldClass}
                    placeholder="Create streams first (e.g. Grade 3)"
                    value={gradeLevel}
                    onChange={(event) => setGradeLevel(event.target.value)}
                    maxLength={80}
                    required
                  />
                )}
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

          <section className="mt-6 glass-card overflow-hidden">
            <div className="border-b border-slate-200 p-5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <h2 className="font-bold text-[#0F172A]">Termly Fee Statements &amp; Arrears Report</h2>
                  <p className="mt-1 text-sm text-slate-500">Filter this term’s learner statements, review current credits, and print or export the filtered arrears.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={exportArrearsCsv}
                    disabled={!arrearsRows.length}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#065F46] px-3 py-2 text-sm font-semibold text-[#065F46] disabled:opacity-50"
                  >
                    <Download size={15} /> Export Arrears List (CSV)
                  </button>
                  <button
                    type="button"
                    onClick={() => printStatements(statementRows.map((invoice) => invoice.id))}
                    disabled={!statementRows.length}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#065F46] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    <Printer size={15} /> Print All Filtered
                  </button>
                  <button
                    type="button"
                    onClick={() => printStatements(selectedStatementIds.filter((id) => statementRows.some((invoice) => invoice.id === id)))}
                    disabled={!selectedStatementIds.length}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
                  >
                    <FileText size={15} /> Print Selected ({selectedStatementIds.length})
                  </button>
                </div>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <label className="text-sm font-medium text-slate-700">
                  Grade
                  <select className={fieldClass} value={reportGrade} onChange={(event) => {
                    setReportGrade(event.target.value);
                    setReportStream('');
                  }}>
                    <option value="">All grades</option>
                    {gradeOptions.map((grade) => <option key={grade} value={grade}>{grade}</option>)}
                  </select>
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Stream
                  <select className={fieldClass} value={reportStream} onChange={(event) => setReportStream(event.target.value)}>
                    <option value="">All streams</option>
                    {workspace.streams.filter((stream) => !reportGrade || stream.grade_level === reportGrade).map((stream) => (
                      <option key={stream.id} value={stream.id}>{stream.grade_level} · {stream.stream_name}</option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Balance status
                  <select className={fieldClass} value={reportBalanceStatus} onChange={(event) => setReportBalanceStatus(event.target.value as 'all' | 'arrears' | 'cleared')}>
                    <option value="all">All</option>
                    <option value="arrears">With Arrears</option>
                    <option value="cleared">Cleared / Overpaid</option>
                  </select>
                </label>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: 'Total billed', value: statementTotals.billed },
                  { label: 'Total paid / applied', value: statementTotals.paid },
                  { label: 'Current balance', value: statementTotals.balance },
                  { label: 'Available credit', value: statementTotals.credit },
                ].map((item) => (
                  <div key={item.label} className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs font-medium text-slate-500">{item.label}</p>
                    <p className="mt-1 font-bold text-slate-900">{formatKes(item.value)}</p>
                  </div>
                ))}
              </div>
            </div>
            {statementRows.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-white/60 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">
                        <input
                          type="checkbox"
                          aria-label="Select all filtered fee statements"
                          checked={statementRows.length > 0 && statementRows.every((invoice) => selectedStatementIds.includes(invoice.id))}
                          onChange={(event) => setSelectedStatementIds((current) => event.target.checked
                            ? [...new Set([...current, ...statementRows.map((invoice) => invoice.id)])]
                            : current.filter((id) => !statementRows.some((invoice) => invoice.id === id)))}
                        />
                      </th>
                      <th className="px-4 py-3">Learner</th>
                      <th className="px-4 py-3">Grade / Stream</th>
                      <th className="px-4 py-3">Billed</th>
                      <th className="px-4 py-3">Paid / Applied</th>
                      <th className="px-4 py-3">Balance / Credit</th>
                      <th className="px-4 py-3">Last Payment Reference</th>
                      <th className="px-4 py-3"><span className="sr-only">Print</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {statementRows.map((invoice) => {
                      const lastPayment = lastPaymentByInvoice.get(invoice.id);
                      const balance = Number(invoice.balance) + (creditOutByInvoice.get(invoice.id) ?? 0);
                      const creditAmount = creditByInvoice.get(invoice.id) ?? 0;
                      const carriedForward = creditOutByInvoice.get(invoice.id) ?? 0;
                      return (
                        <tr key={invoice.id}>
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              aria-label={`Select statement for ${learnerLabel(invoice.learner)}`}
                              checked={selectedStatementIds.includes(invoice.id)}
                              onChange={() => toggleStatementSelection(invoice.id)}
                            />
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-800">{learnerLabel(invoice.learner)}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-600">{invoice.learner?.stream ? `${invoice.learner.stream.grade_level} · ${invoice.learner.stream.stream_name}` : '—'}</td>
                          <td className="whitespace-nowrap px-4 py-3">{formatKes(invoice.billed_amount)}</td>
                          <td className="whitespace-nowrap px-4 py-3">{formatKes(invoice.paid_amount)}</td>
                          <td className={`whitespace-nowrap px-4 py-3 font-semibold ${balance < 0 ? 'text-blue-700' : balance > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                            {balance < 0 ? `${formatKes(Math.abs(balance))} credit` : formatKes(balance)}
                            {creditAmount > 0 && <span className="block text-xs font-normal text-slate-500">includes {formatKes(creditAmount)} rollover</span>}
                            {carriedForward > 0 && <span className="block text-xs font-normal text-slate-500">{formatKes(carriedForward)} carried forward</span>}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {lastPayment ? <><span className="font-medium">{lastPayment.trans_id}</span><span className="block capitalize">{lastPayment.payment_channel.replaceAll('_', ' ')}</span></> : '—'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button type="button" onClick={() => printStatements([invoice.id])} aria-label={`Print statement for ${learnerLabel(invoice.learner)}`} className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                              <Printer size={13} /> Print
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="p-8 text-center text-sm text-slate-500">No learner statements match the current report filters.</p>
            )}
          </section>

          <section className="mt-6 glass-card overflow-hidden">
            <div className="flex flex-col gap-4 border-b border-slate-200 p-5 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="font-bold text-[#0F172A]">Learner invoices</h2>
                <p className="mt-1 text-sm text-slate-500">Generate invoices for active learners using their grade and boarding status.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  href="/dashboard/fees/suspense"
                  className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  M-Pesa suspense
                </Link>
                <button
                  type="button"
                  onClick={sendArrearsReminders}
                  disabled={!activeTerm || sendingReminders || !arrearsRows.length}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#065F46] px-3.5 py-2.5 text-sm font-semibold text-[#065F46] hover:bg-emerald-50 disabled:opacity-50"
                >
                  {sendingReminders ? <LoaderCircle size={15} className="animate-spin" /> : <Send size={15} />}
                  Send arrears SMS
                </button>
                <button
                  type="button"
                  onClick={generateInvoices}
                  disabled={!activeTerm || generating}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#D97706] px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  {generating ? <LoaderCircle size={15} className="animate-spin" /> : <RefreshCw size={15} />}
                  Generate term invoices
                </button>
              </div>
            </div>

            <div className="grid gap-3 border-b border-slate-100 p-5 sm:grid-cols-[1fr_220px]">
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search learner or admission number"
                className="block w-full glass-input outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
              />
              <select
                value={streamFilter}
                onChange={(event) => setStreamFilter(event.target.value)}
                className="block w-full glass-input outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
              >
                <option value="">All streams</option>
                {workspace.streams.map((stream) => (
                  <option key={stream.id} value={stream.id}>
                    {stream.grade_level} · {stream.stream_name}
                  </option>
                ))}
              </select>
            </div>

            {invoices.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-white/60 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Learner</th>
                      <th className="px-5 py-3">Stream</th>
                      <th className="px-5 py-3">Billed</th>
                      <th className="px-5 py-3">Paid</th>
                      <th className="px-5 py-3">Balance</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoices.map((invoice) => (
                      <tr key={invoice.id}>
                        <td className="whitespace-nowrap px-5 py-3 font-medium text-slate-800">{learnerLabel(invoice.learner)}</td>
                        <td className="whitespace-nowrap px-5 py-3 text-slate-600">
                          {invoice.learner?.stream ? `${invoice.learner.stream.grade_level} · ${invoice.learner.stream.stream_name}` : '—'}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3">{formatKes(invoice.billed_amount)}</td>
                        <td className="whitespace-nowrap px-5 py-3">{formatKes(invoice.paid_amount)}</td>
                        <td className="whitespace-nowrap px-5 py-3 font-semibold text-slate-900">{formatKes(invoice.balance)}</td>
                        <td className="px-5 py-3">
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            invoice.status === 'paid' || invoice.status === 'overpaid'
                              ? 'bg-emerald-100 text-[#065F46]'
                              : invoice.status === 'partial'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-700'
                          }`}>
                            {invoice.status}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openStkPrompt(invoice)}
                              disabled={Number(invoice.balance) <= 0}
                              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-[#065F46] hover:bg-emerald-50 disabled:opacity-50"
                            >
                              <Send size={14} /> Send STK
                            </button>
                            <button
                              type="button"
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

          <section className="mt-6 glass-card overflow-hidden">
            <div className="border-b border-slate-200 p-5">
              <h2 className="font-bold text-[#0F172A]">Payment receipts</h2>
              <p className="mt-1 text-sm text-slate-500">Manual receipts and references recorded against this term&apos;s invoices.</p>
            </div>
            {workspace.payments.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-white/60 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Reference</th>
                      <th className="px-5 py-3">Learner</th>
                      <th className="px-5 py-3">Method</th>
                      <th className="px-5 py-3">Amount</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3">Received</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {workspace.payments.map((payment) => {
                      const linkedInvoice = payment.invoice_id ? invoiceById.get(payment.invoice_id) : undefined;
                      const isVoided = Boolean(payment.voided_at);
                      return (
                        <tr key={payment.id} className={isVoided ? 'bg-slate-50/70 text-slate-400' : undefined}>
                          <td className="px-5 py-3 font-medium text-slate-800">
                            <span className={isVoided ? 'line-through text-slate-400' : undefined}>{payment.trans_id}</span>
                            {payment.payer_name && (
                              <span className="block text-xs font-normal text-slate-500">Payer: {payment.payer_name}</span>
                            )}
                          </td>
                          <td className="px-5 py-3 text-slate-600">
                            {linkedInvoice?.learner ? learnerLabel(linkedInvoice.learner) : '—'}
                          </td>
                          <td className="px-5 py-3 capitalize text-slate-600">{payment.payment_channel.replace('_', ' ')}</td>
                          <td className={`px-5 py-3 font-medium ${isVoided ? 'line-through text-slate-400' : 'text-slate-700'}`}>
                            {formatKes(payment.amount)}
                          </td>
                          <td className="px-5 py-3">
                            {isVoided ? (
                              <div>
                                <span className="inline-flex rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700">
                                  Voided
                                </span>
                                {payment.void_reason && (
                                  <p className="mt-1 max-w-xs text-xs text-slate-500" title={payment.void_reason}>
                                    {payment.void_reason}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-[#065F46]">
                                Posted
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-5 py-3 text-slate-600">
                            {new Date(payment.paid_at).toLocaleString('en-KE')}
                          </td>
                          <td className="whitespace-nowrap px-5 py-3 text-right">
                            {isVoided ? (
                              <span className="text-xs text-slate-400">
                                Reversed {new Date(payment.voided_at!).toLocaleDateString('en-KE')}
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handlePrintReceipt(payment)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <Printer size={13} /> Print
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openVoidModal(payment)}
                                  className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                                >
                                  <Ban size={13} /> Void
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="p-8 text-center text-sm text-slate-500">No receipts have been recorded for this term.</p>
            )}
          </section>
        </>
      )}

      {workspace && printStatementIds.length > 0 && (
        <div id="fee-statements-print" className="hidden">
          {workspace.invoices.filter((invoice) => printStatementIds.includes(invoice.id)).map((invoice) => {
            const lastPayment = lastPaymentByInvoice.get(invoice.id);
            const rolledCredit = creditByInvoice.get(invoice.id) ?? 0;
            const carriedForward = creditOutByInvoice.get(invoice.id) ?? 0;
            const balance = Number(invoice.balance) + carriedForward;
            return (
              <article key={invoice.id} className="fee-statement-page mx-auto max-w-3xl bg-white p-8 text-slate-900">
                <header className="border-b-2 border-[#065F46] pb-5 text-center">
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D97706]">OFFICIAL FEE STATEMENT</p>
                  <h1 className="mt-2 text-2xl font-extrabold uppercase text-[#065F46]">{workspace.school.name}</h1>
                  <p className="mt-2 text-sm">Academic Year {workspace.term?.academic_year} · Term {workspace.term?.term_number}</p>
                </header>
                <section className="mt-6 grid grid-cols-2 gap-4 text-sm">
                  <p><strong>Learner:</strong> {invoice.learner ? `${invoice.learner.first_name} ${invoice.learner.last_name}` : 'Learner unavailable'}</p>
                  <p><strong>Admission No.:</strong> {invoice.learner?.admission_number ?? '—'}</p>
                  <p><strong>Grade / Stream:</strong> {invoice.learner?.stream ? `${invoice.learner.stream.grade_level} · ${invoice.learner.stream.stream_name}` : '—'}</p>
                  <p><strong>Boarding:</strong> {invoice.learner?.boarding_status ?? '—'}</p>
                </section>
                <table className="mt-7 w-full border-collapse text-sm">
                  <tbody>
                    <tr><th className="border border-slate-300 bg-slate-50 p-3 text-left">Term charges</th><td className="border border-slate-300 p-3 text-right">{formatKes(invoice.billed_amount)}</td></tr>
                    <tr><th className="border border-slate-300 bg-slate-50 p-3 text-left">Payments / credits applied</th><td className="border border-slate-300 p-3 text-right">{formatKes(invoice.paid_amount)}</td></tr>
                    {rolledCredit > 0 && <tr><th className="border border-slate-300 bg-slate-50 p-3 text-left">Prior-term credit rolled over</th><td className="border border-slate-300 p-3 text-right">{formatKes(rolledCredit)}</td></tr>}
                    {carriedForward > 0 && <tr><th className="border border-slate-300 bg-slate-50 p-3 text-left">Credit carried forward</th><td className="border border-slate-300 p-3 text-right">{formatKes(carriedForward)}</td></tr>}
                    <tr><th className="border border-slate-300 bg-slate-50 p-3 text-left">{balance < 0 ? 'Credit available' : 'Outstanding balance'}</th><td className="border border-slate-300 p-3 text-right font-bold">{formatKes(Math.abs(balance))}</td></tr>
                  </tbody>
                </table>
                <section className="mt-6 text-sm">
                  <h2 className="font-bold">Most recent payment</h2>
                  {lastPayment ? (
                    <p className="mt-2">{lastPayment.trans_id} · {lastPayment.payment_channel.replaceAll('_', ' ')} · {formatKes(lastPayment.amount)} · {new Date(lastPayment.paid_at).toLocaleDateString('en-KE')}</p>
                  ) : <p className="mt-2 text-slate-600">No payment receipt is recorded for this term.</p>}
                </section>
                <footer className="mt-14 grid grid-cols-2 gap-12 text-center text-xs">
                  <div><div className="h-8 border-b border-slate-500" /><p className="mt-2">Bursar&apos;s Signature / Date</p></div>
                  <div><div className="h-8 border-b border-slate-500" /><p className="mt-2">Parent / Guardian Signature / Date</p></div>
                </footer>
              </article>
            );
          })}
        </div>
      )}

      {workspace && printPayment && (() => {
        const linkedInvoice = printPayment.invoice_id ? invoiceById.get(printPayment.invoice_id) : undefined;
        const currentBalance = linkedInvoice
          ? Number(linkedInvoice.balance) + (creditOutByInvoice.get(linkedInvoice.id) ?? 0)
          : null;
        return (
          <div id="fee-receipt-print" className="hidden">
            <article className="mx-auto max-w-2xl bg-white p-8 text-slate-900">
              <header className="border-b-2 border-[#065F46] pb-5 text-center">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D97706]">OFFICIAL FEE PAYMENT RECEIPT</p>
                <h1 className="mt-2 text-2xl font-extrabold uppercase text-[#065F46]">{workspace.school.name}</h1>
                <p className="mt-1 text-sm text-slate-600">
                  Academic Year {workspace.term?.academic_year} · Term {workspace.term?.term_number}
                </p>
              </header>

              <section className="mt-6 grid grid-cols-2 gap-4 text-sm">
                <p><strong>Receipt No.:</strong> {printPayment.trans_id}</p>
                <p><strong>Date Paid:</strong> {new Date(printPayment.paid_at).toLocaleString('en-KE')}</p>
                <p><strong>Learner:</strong> {linkedInvoice?.learner ? `${linkedInvoice.learner.first_name} ${linkedInvoice.learner.last_name}` : '—'}</p>
                <p><strong>Admission No.:</strong> {linkedInvoice?.learner?.admission_number ?? '—'}</p>
                <p><strong>Grade / Stream:</strong> {linkedInvoice?.learner?.stream ? `${linkedInvoice.learner.stream.grade_level} · ${linkedInvoice.learner.stream.stream_name}` : '—'}</p>
                <p className="capitalize"><strong>Payment Method:</strong> {printPayment.payment_channel.replaceAll('_', ' ')}</p>
                {printPayment.payer_name && (
                  <p className="col-span-2"><strong>Received From:</strong> {printPayment.payer_name}</p>
                )}
              </section>

              <table className="mt-7 w-full border-collapse text-sm">
                <tbody>
                  <tr>
                    <th className="border border-slate-300 bg-slate-50 p-3 text-left">Amount Received</th>
                    <td className="border border-slate-300 p-3 text-right text-base font-bold text-[#065F46]">
                      {formatKes(printPayment.amount)}
                    </td>
                  </tr>
                  {linkedInvoice && currentBalance !== null && (
                    <>
                      <tr>
                        <th className="border border-slate-300 bg-slate-50 p-3 text-left">Total Term Billed</th>
                        <td className="border border-slate-300 p-3 text-right">{formatKes(linkedInvoice.billed_amount)}</td>
                      </tr>
                      <tr>
                        <th className="border border-slate-300 bg-slate-50 p-3 text-left">Total Paid to Date</th>
                        <td className="border border-slate-300 p-3 text-right">{formatKes(linkedInvoice.paid_amount)}</td>
                      </tr>
                      <tr>
                        <th className="border border-slate-300 bg-slate-50 p-3 text-left">
                          {currentBalance < 0 ? 'Credit Balance Available' : 'Remaining Term Balance'}
                        </th>
                        <td className="border border-slate-300 p-3 text-right font-bold">
                          {formatKes(Math.abs(currentBalance))}
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>

              <footer className="mt-14 grid grid-cols-2 gap-12 text-center text-xs">
                <div>
                  <div className="h-8 border-b border-slate-500" />
                  <p className="mt-2">Bursar / Cashier Signature &amp; Stamp</p>
                </div>
                <div>
                  <div className="h-8 border-b border-slate-500" />
                  <p className="mt-2">Parent / Guardian Signature</p>
                </div>
              </footer>
            </article>
          </div>
        );
      })()}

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
                <select className={fieldClass} value={receiptMethod} onChange={(event) => setReceiptMethod(event.target.value as 'cash' | 'bank' | 'mpesa_c2b' | 'in_kind_food')}>
                  <option value="cash">Cash</option>
                  <option value="bank">Bank</option>
                  <option value="mpesa_c2b">M-Pesa</option>
                  <option value="in_kind_food">In-Kind Food / Produce (Beans, Maize, etc.)</option>
                </select>
              </label>
              {receiptMethod === 'in_kind_food' && (
                <div className="grid gap-3 rounded-lg border border-amber-200 bg-amber-50/70 p-3 sm:grid-cols-2">
                  <label className="block text-sm font-medium text-slate-700">
                    Food / produce item
                    <input className={fieldClass} maxLength={80} required placeholder="e.g. Beans, Maize, Sugar, Firewood" value={foodItem} onChange={(event) => setFoodItem(event.target.value)} />
                  </label>
                  <label className="block text-sm font-medium text-slate-700">
                    Quantity &amp; unit
                    <input className={fieldClass} maxLength={60} placeholder="e.g. 1 Bag (90kg) or 50 kg" value={foodQuantity} onChange={(event) => setFoodQuantity(event.target.value)} />
                  </label>
                </div>
              )}
              <label className="block text-sm font-medium text-slate-700">
                {receiptMethod === 'in_kind_food' ? 'Store voucher / delivery note ref (optional)' : 'Receipt / transaction reference'}
                <input className={fieldClass} maxLength={120} required={receiptMethod !== 'in_kind_food'} placeholder={receiptMethod === 'in_kind_food' ? 'Auto-generated if left blank' : ''} value={receiptReference} onChange={(event) => setReceiptReference(event.target.value)} />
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

      {voidingPayment && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !savingVoid) setVoidingPayment(null);
          }}
        >
          <section role="dialog" aria-modal="true" aria-labelledby="void-title" className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="void-title" className="text-lg font-bold text-[#0F172A]">Void payment receipt</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Reference <strong>{voidingPayment.trans_id}</strong> · {formatKes(voidingPayment.amount)}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close dialog"
                disabled={savingVoid}
                onClick={() => setVoidingPayment(null)}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-50"
              >
                <X size={20} />
              </button>
            </div>
            <form className="mt-5 space-y-4" onSubmit={confirmVoidPayment}>
              <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                Voiding keeps this receipt in the audit log as <strong>Voided</strong> and adds{' '}
                <strong>{formatKes(voidingPayment.amount)}</strong> back to the learner&apos;s invoice balance.
              </p>
              <label className="block text-sm font-medium text-slate-700">
                Reason for voiding (required for audit log)
                <textarea
                  className={fieldClass}
                  rows={3}
                  minLength={3}
                  maxLength={300}
                  required
                  placeholder="e.g. Entered 50,000 instead of 20,000 on receipt TEST-REC-001"
                  value={voidReason}
                  onChange={(event) => setVoidReason(event.target.value)}
                />
              </label>
              {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setVoidingPayment(null)}
                  disabled={savingVoid}
                  className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingVoid}
                  className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {savingVoid && <LoaderCircle size={16} className="animate-spin" />}
                  {savingVoid ? 'Voiding…' : 'Confirm void'}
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

      <style jsx global>{`
        @media print {
          @page { size: A4; margin: 14mm; }
          body { background: white !important; }
          body * { visibility: hidden !important; }
          #fee-statements-print, #fee-statements-print *,
          #fee-receipt-print, #fee-receipt-print * { visibility: visible !important; }
          #fee-statements-print, #fee-receipt-print {
            display: block !important;
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            max-width: none !important;
          }
          .fee-statement-page { max-width: none !important; padding: 0 !important; }
          .fee-statement-page:not(:last-child) { break-after: page; page-break-after: always; }
          aside, nav, button { display: none !important; }
          main { padding: 0 !important; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>

      {rolloverOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setRolloverOpen(false);
          }}
        >
          <form
            onSubmit={createTermRollover}
            className="glass-panel my-auto w-full max-w-lg space-y-4 p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#D97706]">Academic Rollover</p>
                <h2 className="mt-1 text-xl font-bold text-[#0F172A]">Start New Term &amp; Carry Forward Balances</h2>
                <p className="mt-1 text-xs text-slate-600">
                  Sets the new term as current and automatically rolls over prior-term fee arrears and overpayments.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRolloverOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700">
                Academic Year
                <input
                  type="number"
                  min={2020}
                  max={2100}
                  required
                  className={fieldClass}
                  value={newTermYear}
                  onChange={(e) => setNewTermYear(Number(e.target.value))}
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Term
                <select
                  className={fieldClass}
                  value={newTermNum}
                  onChange={(e) => setNewTermNum(Number(e.target.value) as 1 | 2 | 3)}
                >
                  <option value={1}>Term 1 (Opening Year)</option>
                  <option value={2}>Term 2</option>
                  <option value={3}>Term 3</option>
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">
                Opening Date
                <input
                  type="date"
                  required
                  className={fieldClass}
                  value={newTermStart}
                  onChange={(e) => setNewTermStart(e.target.value)}
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Closing Date
                <input
                  type="date"
                  required
                  className={fieldClass}
                  value={newTermEnd}
                  onChange={(e) => setNewTermEnd(e.target.value)}
                />
              </label>
            </div>

            <label className="flex items-start gap-2.5 rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={autoRolloverInvoices}
                onChange={(e) => setAutoRolloverInvoices(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#065F46] focus:ring-[#065F46]"
              />
              <span>
                <strong>Auto-issue invoices &amp; carry forward balances now</strong> using configured grade fee structures (unpaid arrears and credit overpayments carry over automatically).
              </span>
            </label>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={creatingTerm}
                onClick={() => setRolloverOpen(false)}
                className="rounded-xl border border-slate-300 bg-white/80 px-4 py-2 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingTerm}
                className="inline-flex items-center gap-2 rounded-xl bg-[#065F46] px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {creatingTerm ? <LoaderCircle size={15} className="animate-spin" /> : <RefreshCw size={15} />}
                {creatingTerm ? 'Activating Term…' : 'Activate Term & Rollover'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}