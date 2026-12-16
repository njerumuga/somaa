'use client';
import type { FormEvent } from 'react';
import { FileCheck2 } from 'lucide-react';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, CalendarCheck, Check, Copy, GraduationCap, LoaderCircle, MessageCircle, Phone, Smartphone, UserCheck, Wallet } from 'lucide-react';
import { AssessmentHub } from '../../../components/portal/assessment-hub';

interface ChildOption {
  id: string;
  schoolId: string;
  admissionNumber: string;
  name: string;
  schoolName: string;
}

interface ParentData {
  children: ChildOption[];
  selectedChild: null | {
    id: string;
    schoolId: string;
    name: string;
    admissionNumber: string;
    grade: string;
    classTeacher: null | { fullName: string; phone: string | null };
    school: { name: string; phone: string | null; email: string | null };
    term: string | null;
    invoice: null | { billed_amount: number; paid_amount: number; balance: number; status: string };
    payments: Array<{ trans_id: string; payment_channel: string; amount: number; paid_at: string }>;
    assessments: Array<{ subject_name: string; raw_score: number | null; cbc_level: string | null; teacher_remarks: string | null; updated_at: string }>;
    attendance: Array<{ date: string; status: 'present' | 'absent' | 'late' }>;
    mpesa: null | {
      mpesa_collection_mode?: 'managed' | 'bank_instructions' | 'custom_daraja';
      mpesa_business_type: string;
      mpesa_shortcode: string | null;
      bank_name: string | null;
      bank_branch: string | null;
      bank_paybill: string | null;
      bank_account_number: string | null;
      bank_account_name: string | null;
    };
    enterprise: boolean;
  };
}

interface IssuedParentPickup {
  pickupCode: string;
  learnerName: string;
  admissionNumber: string;
  collectorName: string;
  collectorPhone: string;
  expiresAt: string;
}

function buildCollectorWhatsAppUrl(schoolName: string, pickup: IssuedParentPickup): string {
  const digits = pickup.collectorPhone.replace(/\D/g, '');
  const formattedExpiry = new Intl.DateTimeFormat('en-KE', {
    timeZone: 'Africa/Nairobi',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(pickup.expiresAt));
  const text = [
    `*${schoolName} — Gate Pickup Pass*`,
    `Learner: ${pickup.learnerName} (${pickup.admissionNumber})`,
    `Authorized Collector: ${pickup.collectorName}`,
    `Pickup Code: *${pickup.pickupCode}*`,
    `Valid until: ${formattedExpiry}`,
    `Present this code and your ID at the school gate.`,
  ].join('\n');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function buildClassTeacherWhatsAppUrl(
  schoolName: string,
  childName: string,
  admissionNumber: string,
  grade: string,
  teacherPhone: string,
): string {
  const digits = teacherPhone.replace(/\D/g, '');
  const intl = digits.startsWith('0') ? `254${digits.slice(1)}` : digits;
  const text = `Hello Teacher, I am the parent/guardian of ${childName} (${admissionNumber}, ${grade}) at ${schoolName}.`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

const money = (amount: number | string | null | undefined) =>
  new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 }).format(Number(amount ?? 0));

export default function ParentPortalPage() {
  const [data, setData] = useState<ParentData>({ children: [], selectedChild: null });
  const [selectedChildId, setSelectedChildId] = useState('');
  const [collectorName, setCollectorName] = useState('');
  const [collectorPhone, setCollectorPhone] = useState('');
  const [issuedPickup, setIssuedPickup] = useState<IssuedParentPickup | null>(null);
  const [payPhone, setPayPhone] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payBusy, setPayBusy] = useState(false);
  const [copiedField, setCopiedField] = useState('');
  const [showBankProof, setShowBankProof] = useState(false);
  const [bankAmount, setBankAmount] = useState('');
  const [bankRef, setBankRef] = useState('');
  const [bankPayerName, setBankPayerName] = useState('');
  const [bankBusy, setBankBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pickupBusy, setPickupBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async (childId?: string) => {
    setLoading(true);
    setError('');
    try {
      const query = childId ? `?childId=${encodeURIComponent(childId)}` : '';
      const response = await fetch(`/api/portal/parent${query}`, { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load the parent portal.');
      setData(result);
      if (result.selectedChild) {
        setSelectedChildId(result.selectedChild.id);
        const bal = Math.floor(Number(result.selectedChild.invoice?.balance ?? 0));
        setPayAmount(bal > 0 ? String(bal) : '');
      }
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load the parent portal.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const attendanceSummary = useMemo(() => {
    const records = data.selectedChild?.attendance ?? [];
    return {
      present: records.filter((record) => record.status === 'present').length,
      absent: records.filter((record) => record.status === 'absent').length,
      late: records.filter((record) => record.status === 'late').length,
    };
  }, [data.selectedChild?.attendance]);

  function copyValue(label: string, value: string) {
    void navigator.clipboard?.writeText(value);
    setCopiedField(label);
    setTimeout(() => setCopiedField(''), 2000);
  }

  async function submitParentBankProof(event: FormEvent) {
    event.preventDefault();
    if (!data.selectedChild) return;
    setBankBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/payments/bank-proof', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audience: 'parent',
          learnerId: data.selectedChild.id,
          amount: Math.floor(Number(bankAmount)),
          reference: bankRef.trim(),
          payerName: bankPayerName.trim(),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not submit bank receipt.');
      setNotice('Bank receipt submitted! Once the bursar confirms the credit, your balance and next-term credit update automatically.');
      setBankAmount('');
      setBankRef('');
      setShowBankProof(false);
    } catch (submitError: unknown) {
      setError(submitError instanceof Error ? submitError.message : 'Could not submit bank receipt.');
    } finally {
      setBankBusy(false);
    }
  }

  async function sendParentStkPrompt(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data.selectedChild) return;
    setPayBusy(true);
    setError('');
    setNotice('');
    const parsedAmount = payAmount.trim() ? Math.floor(Number(payAmount)) : undefined;
    try {
      const response = await fetch('/api/payments/stk-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audience: 'parent',
          learnerId: data.selectedChild.id,
          phone: payPhone.trim(),
          ...(parsedAmount && Number.isFinite(parsedAmount) ? { amount: parsedAmount } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not send M-Pesa payment prompt.');
      setNotice(
        parsedAmount
          ? `M-Pesa prompt for Ksh ${parsedAmount.toLocaleString('en-KE')} sent to ${payPhone}. Enter your M-Pesa PIN on your phone.`
          : `M-Pesa prompt sent to ${payPhone}. Enter your M-Pesa PIN on your phone.`,
      );
    } catch (payError: unknown) {
      setError(payError instanceof Error ? payError.message : 'Could not send M-Pesa payment prompt.');
    } finally {
      setPayBusy(false);
    }
  }

  async function requestPickupCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data.selectedChild) return;
    setPickupBusy(true);
    setError('');
    setNotice('');
    setIssuedPickup(null);
    try {
      const response = await fetch('/api/portal/parent/pickup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          learnerId: data.selectedChild.id,
          collectorName,
          collectorPhone,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not request a pickup code.');
      const channelLabel = result.channel === 'whatsapp' ? 'via WhatsApp' : 'to the registered guardian phone';
      const baseMsg = `Pickup code sent ${channelLabel}. It expires at ${new Date(result.expiresAt).toLocaleTimeString('en-KE')}.`;
      setNotice(result.previewOtp ? `${baseMsg} (Test Pickup OTP: ${result.previewOtp})` : baseMsg);
      if (result.pickupCode) {
        setIssuedPickup({
          pickupCode: result.pickupCode,
          learnerName: result.learnerName,
          admissionNumber: result.admissionNumber,
          collectorName: result.collectorName,
          collectorPhone: result.collectorPhone,
          expiresAt: result.expiresAt,
        });
      }
      setCollectorName('');
      setCollectorPhone('');
    } catch (pickupError: unknown) {
      setError(pickupError instanceof Error ? pickupError.message : 'Could not request a pickup code.');
    } finally {
      setPickupBusy(false);
    }
  }

  const collectionMode = data.selectedChild?.mpesa?.mpesa_collection_mode ?? 'managed';
  const balanceDue = Math.floor(Number(data.selectedChild?.invoice?.balance ?? 0));

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <header className="print:hidden rounded-2xl bg-[#0F172A] p-6 text-white sm:flex sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-emerald-300">SOMAA PARENT PORTAL</p>
            <h1 className="mt-2 text-2xl font-bold">Your child’s school updates</h1>
            <p className="mt-1 text-sm text-slate-300">Fees, CBC results, attendance and secure pickup codes.</p>
          </div>
          {data.children.length > 1 && (
            <label className="mt-5 block text-sm font-medium sm:mt-0">
              Switch child
              <select
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 sm:min-w-64"
                value={selectedChildId}
                onChange={(event) => {
                  setSelectedChildId(event.target.value);
                  setIssuedPickup(null);
                  void loadData(event.target.value);
                }}
              >
                {data.children.map((child) => <option key={child.id} value={child.id}>{child.name} · {child.schoolName}</option>)}
              </select>
            </label>
          )}
        </header>

        {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
        {loading ? (
          <div className="mt-12 flex items-center justify-center gap-2 text-sm text-slate-500"><LoaderCircle size={18} className="animate-spin" /> Loading your records…</div>
        ) : !data.selectedChild ? (
          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-8 text-center">
            <h2 className="font-bold text-slate-900">No linked children yet</h2>
            <p className="mt-2 text-sm text-slate-600">Sign in with the verified email or phone registered with your child’s school.</p>
          </section>
        ) : (
          <>
            <section className="print:hidden mt-5 rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-xl font-bold text-[#0F172A]">{data.selectedChild.name}</h2>
                  <p className="mt-1 text-sm text-slate-600">{data.selectedChild.school.name} · {data.selectedChild.grade} · Admission {data.selectedChild.admissionNumber}</p>
                </div>
                {data.selectedChild.classTeacher && (
                  <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-4 py-3">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#065F46]">
                        <UserCheck size={13} /> Class Teacher
                      </p>
                      <p className="text-sm font-bold text-slate-900">{data.selectedChild.classTeacher.fullName}</p>
                      {data.selectedChild.classTeacher.phone ? (
                        <p className="font-mono text-xs text-slate-600">{data.selectedChild.classTeacher.phone}</p>
                      ) : (
                        <p className="text-xs text-slate-500">Phone not listed yet</p>
                      )}
                    </div>
                    {data.selectedChild.classTeacher.phone && (
                      <div className="flex items-center gap-2">
                        <a
                          href={`tel:${data.selectedChild.classTeacher.phone}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 shadow-sm hover:bg-slate-50"
                        >
                          <Phone size={14} className="text-[#065F46]" /> Call
                        </a>
                        <a
                          href={buildClassTeacherWhatsAppUrl(
                            data.selectedChild.school.name,
                            data.selectedChild.name,
                            data.selectedChild.admissionNumber,
                            data.selectedChild.grade,
                            data.selectedChild.classTeacher.phone,
                          )}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#25D366] px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#1ebe5d]"
                        >
                          <MessageCircle size={14} /> WhatsApp
                        </a>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            <AssessmentHub role="parent" />

            <div className="mt-5 grid gap-4 md:grid-cols-3">
              <section className="print:hidden rounded-xl border border-slate-200 bg-white p-5">
                <Wallet className="text-[#065F46]" size={20} />
                <p className="mt-3 text-sm text-slate-500">
                  {Number(data.selectedChild.invoice?.balance ?? 0) < 0 ? 'Available credit' : 'Current term balance'}
                </p>
                <p className={`mt-1 text-2xl font-bold ${Number(data.selectedChild.invoice?.balance ?? 0) < 0 ? 'text-[#065F46]' : 'text-[#0F172A]'}`}>
                  {Number(data.selectedChild.invoice?.balance ?? 0) < 0
                    ? `${money(Math.abs(Number(data.selectedChild.invoice?.balance ?? 0)))} credit`
                    : money(data.selectedChild.invoice?.balance)}
                </p>
                <p className="mt-1 text-xs text-slate-500">{data.selectedChild.term ?? 'No current term fee invoice'}</p>
              </section>
              <section className="print:hidden rounded-xl border border-slate-200 bg-white p-5">
                <GraduationCap className="text-[#065F46]" size={20} />
                <p className="mt-3 text-sm text-slate-500">CBC assessments</p>
                <p className="mt-1 text-2xl font-bold text-[#0F172A]">{data.selectedChild.assessments.length}</p>
                <p className="mt-1 text-xs text-slate-500">Recent subject results</p>
              </section>
              <section className="print:hidden rounded-xl border border-slate-200 bg-white p-5">
                <CalendarCheck className="text-[#065F46]" size={20} />
                <p className="mt-3 text-sm text-slate-500">Attendance · last 30 days</p>
                <p className="mt-1 text-lg font-bold text-[#0F172A]">{attendanceSummary.present} present · {attendanceSummary.absent} absent · {attendanceSummary.late} late</p>
              </section>
            </div>

            <div className="mt-5 grid gap-5 lg:grid-cols-2 print:block">
              <section className="print:hidden rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-bold text-[#0F172A]">Fee payments</h2>
                  <span className="text-xs text-slate-500">
                    Billed {money(data.selectedChild.invoice?.billed_amount)} · Paid {money(data.selectedChild.invoice?.paid_amount)}
                  </span>
                </div>

                {collectionMode !== 'bank_instructions' && (
                  <form onSubmit={sendParentStkPrompt} className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#065F46]">
                      <Smartphone size={15} />
                      <span>PAY NOW WITH M-PESA EXPRESS</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      Enter your M-Pesa phone number and any amount you wish to pay. Any overpayment rolls forward automatically as credit for next term.
                    </p>
                    <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                      <input
                        type="tel"
                        inputMode="tel"
                        required
                        placeholder="+254 7XX XXX XXX"
                        value={payPhone}
                        onChange={(event) => setPayPhone(event.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#065F46]"
                      />
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={250000}
                        step={1}
                        required
                        placeholder="Amount (KES)"
                        value={payAmount}
                        onChange={(event) => setPayAmount(event.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#065F46]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={payBusy}
                      className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#065F46] px-4 py-2 text-sm font-semibold text-white hover:bg-[#054d39] disabled:opacity-60"
                    >
                      {payBusy && <LoaderCircle size={15} className="animate-spin" />}
                      {payBusy ? 'Sending M-Pesa prompt…' : `Pay ${payAmount ? money(payAmount) : (balanceDue > 0 ? money(balanceDue) : 'Fees')} via M-Pesa`}
                    </button>
                  </form>
                )}

                {data.selectedChild.mpesa?.bank_name && data.selectedChild.mpesa?.bank_account_number && (
                  <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                      <Building2 size={15} />
                      <span>{collectionMode === 'bank_instructions' ? 'SCHOOL BANK / PAYBILL PAYMENT DETAILS' : 'ALTERNATIVE BANK / PAYBILL DETAILS'}</span>
                    </div>
                    <dl className="mt-2.5 space-y-1.5 text-xs">
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Bank:</dt>
                        <dd className="font-semibold text-slate-900">
                          {data.selectedChild.mpesa.bank_name}{data.selectedChild.mpesa.bank_branch ? ` (${data.selectedChild.mpesa.bank_branch})` : ''}
                        </dd>
                      </div>
                      {data.selectedChild.mpesa.bank_account_name && (
                        <div className="flex justify-between gap-2">
                          <dt className="text-slate-500">Account name:</dt>
                          <dd className="font-semibold text-slate-900">{data.selectedChild.mpesa.bank_account_name}</dd>
                        </div>
                      )}
                      {data.selectedChild.mpesa.bank_paybill && (
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-slate-500">M-Pesa Paybill:</dt>
                          <dd className="flex items-center gap-1.5 font-mono font-bold text-slate-900">
                            <span>{data.selectedChild.mpesa.bank_paybill}</span>
                            <button
                              type="button"
                              onClick={() => copyValue('paybill', data.selectedChild!.mpesa!.bank_paybill!)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-sans text-[11px] font-medium text-slate-700"
                            >
                              {copiedField === 'paybill' ? <Check size={11} /> : <Copy size={11} />}
                              {copiedField === 'paybill' ? 'Copied' : 'Copy'}
                            </button>
                          </dd>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-slate-500">Account number:</dt>
                        <dd className="flex items-center gap-1.5 font-mono font-bold text-slate-900">
                          <span>{data.selectedChild.mpesa.bank_account_number}</span>
                          <button
                            type="button"
                            onClick={() => copyValue('account', data.selectedChild!.mpesa!.bank_account_number!)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-sans text-[11px] font-medium text-slate-700"
                          >
                            {copiedField === 'account' ? <Check size={11} /> : <Copy size={11} />}
                            {copiedField === 'account' ? 'Copied' : 'Copy'}
                          </button>
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Reference:</dt>
                        <dd className="font-semibold text-slate-900">{data.selectedChild.admissionNumber}</dd>
                      </div>
                    </dl>
                    {collectionMode === 'bank_instructions' && (
                      <div className="mt-3 border-t border-slate-200 pt-3">
                        {!showBankProof ? (
                          <button
                            type="button"
                            onClick={() => setShowBankProof(true)}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#065F46] px-3 py-2 text-xs font-semibold text-white hover:bg-[#054d39]"
                          >
                            <FileCheck2 size={14} />
                            Already Paid? Submit Bank / Paybill Receipt
                          </button>
                        ) : (
                          <form onSubmit={submitParentBankProof} className="space-y-2.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-slate-900">Submit Payment Reference</span>
                              <button type="button" onClick={() => setShowBankProof(false)} className="text-[11px] font-medium text-slate-500 hover:text-slate-700">
                                Cancel
                              </button>
                            </div>
                            <div className="grid gap-2 sm:grid-cols-2">
                              <input
                                type="number"
                                inputMode="numeric"
                                min={1}
                                max={2500000}
                                step={1}
                                required
                                placeholder="Amount paid (KES)"
                                value={bankAmount}
                                onChange={(event) => setBankAmount(event.target.value)}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#065F46]"
                              />
                              <input
                                type="text"
                                required
                                maxLength={64}
                                placeholder="M-Pesa / Bank ref code"
                                value={bankRef}
                                onChange={(event) => setBankRef(event.target.value)}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs uppercase outline-none focus:border-[#065F46]"
                              />
                            </div>
                            <input
                              type="text"
                              required
                              maxLength={120}
                              placeholder="Payer full name"
                              value={bankPayerName}
                              onChange={(event) => setBankPayerName(event.target.value)}
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#065F46]"
                            />
                            <button
                              type="submit"
                              disabled={bankBusy}
                              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#065F46] px-3 py-2 text-xs font-semibold text-white disabled:opacity-60"
                            >
                              {bankBusy && <LoaderCircle size={14} className="animate-spin" />}
                              {bankBusy ? 'Submitting…' : 'Submit Receipt for Verification'}
                            </button>
                          </form>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {data.selectedChild.mpesa?.mpesa_shortcode && collectionMode === 'custom_daraja' && (
                  <p className="mt-3 text-xs text-slate-500">
                    Manual M-Pesa {data.selectedChild.mpesa.mpesa_business_type}: <strong>{data.selectedChild.mpesa.mpesa_shortcode}</strong> · Reference: <strong>{data.selectedChild.admissionNumber}</strong>
                  </p>
                )}

                <ul className="mt-4 divide-y divide-slate-100">
                  {data.selectedChild.payments.map((payment) => (
                    <li key={payment.trans_id} className="flex justify-between gap-3 py-2 text-sm">
                      <span className="text-slate-600">{payment.trans_id} · {new Date(payment.paid_at).toLocaleDateString('en-KE')}</span>
                      <span className="font-semibold text-slate-800">{money(payment.amount)}</span>
                    </li>
                  ))}
                  {!data.selectedChild.payments.length && <li className="py-2 text-sm text-slate-500">No payments recorded for this term.</li>}
                </ul>
              </section>
              <section className="rounded-xl border border-slate-200 bg-white p-5 print:border-0 print:shadow-none">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="hidden text-sm font-semibold text-slate-500 print:block">{data.selectedChild.school.name}</p>
                    <h2 className="font-bold text-[#0F172A]">CBC Report Card</h2>
                    <p className="text-sm text-slate-500">{data.selectedChild.name} · {data.selectedChild.grade} · {data.selectedChild.term ?? 'Current term'}</p>
                  </div>
                  <button type="button" onClick={() => window.print()} className="print:hidden rounded-lg border border-[#065F46] px-3 py-2 text-sm font-semibold text-[#065F46] hover:bg-emerald-50">
                    Print report card
                  </button>
                </div>
                <div className="mt-3 space-y-3">
                  {data.selectedChild.assessments.map((assessment, index) => (
                    <article key={`${assessment.subject_name}-${assessment.updated_at}-${index}`} className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3 last:border-0">
                      <div><p className="font-semibold text-slate-800">{assessment.subject_name}</p><p className="text-xs text-slate-500">{assessment.teacher_remarks || '—'}</p></div>
                      <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-sm font-bold text-emerald-800">{assessment.cbc_level ?? (assessment.raw_score === null ? '—' : `${assessment.raw_score}%`)}</span>
                    </article>
                  ))}
                  {!data.selectedChild.assessments.length && <p className="text-sm text-slate-500">No results have been published yet.</p>}
                </div>
              </section>
            </div>

            <section className="print:hidden mt-5 rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="font-bold text-[#0F172A]">Daily attendance</h2>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {data.selectedChild.attendance.map((record) => (
                  <div key={record.date} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
                    <span>{new Date(`${record.date}T00:00:00`).toLocaleDateString('en-KE')}</span>
                    <span className={`font-semibold capitalize ${record.status === 'present' ? 'text-emerald-700' : record.status === 'absent' ? 'text-red-700' : 'text-amber-700'}`}>{record.status}</span>
                  </div>
                ))}
                {!data.selectedChild.attendance.length && <p className="text-sm text-slate-500">No attendance recorded yet.</p>}
              </div>
            </section>

            <section className="print:hidden mt-5 rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="font-bold text-[#0F172A]">Gate pickup code</h2>
              {data.selectedChild.enterprise ? (
                <>
                  <p className="mt-1 text-sm text-slate-600">Request a one-time code. It will be sent via WhatsApp or SMS to the registered guardian phone and expires after 15 minutes.</p>
                  {issuedPickup && (
                    <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">Active Gate Pickup Pass</p>
                          <p className="mt-1 text-lg font-extrabold tracking-widest text-[#0F172A]">
                            Code: {issuedPickup.pickupCode}
                          </p>
                          <p className="mt-1 text-sm text-slate-700">
                            {issuedPickup.learnerName} ({issuedPickup.admissionNumber}) · Collector: <strong>{issuedPickup.collectorName}</strong> ({issuedPickup.collectorPhone})
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Expires at {new Date(issuedPickup.expiresAt).toLocaleTimeString('en-KE')}
                          </p>
                        </div>
                        <a
                          href={buildCollectorWhatsAppUrl(data.selectedChild.school.name, issuedPickup)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-2 rounded-lg bg-[#25D366] px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#1ebe5d]"
                        >
                          <MessageCircle size={17} /> Send to Collector via WhatsApp
                        </a>
                      </div>
                    </div>
                  )}
                  <form onSubmit={requestPickupCode} className="mt-4 grid gap-3 sm:grid-cols-3">
                    <input className="rounded-lg border border-slate-300 px-3 py-2 text-sm" required maxLength={120} placeholder="Collector full name" value={collectorName} onChange={(event) => setCollectorName(event.target.value)} />
                    <input className="rounded-lg border border-slate-300 px-3 py-2 text-sm" required type="tel" placeholder="Collector phone" value={collectorPhone} onChange={(event) => setCollectorPhone(event.target.value)} />
                    <button disabled={pickupBusy} className="rounded-lg bg-[#065F46] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{pickupBusy ? 'Requesting…' : 'Send pickup code'}</button>
                  </form>
                </>
              ) : <p className="mt-1 text-sm text-slate-600">Secure pickup codes are not enabled for this school plan.</p>}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
