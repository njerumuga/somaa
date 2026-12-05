'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarCheck, GraduationCap, LoaderCircle, Wallet } from 'lucide-react';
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
    school: { name: string; phone: string | null; email: string | null };
    term: string | null;
    invoice: null | { billed_amount: number; paid_amount: number; balance: number; status: string };
    payments: Array<{ trans_id: string; payment_channel: string; amount: number; paid_at: string }>;
    assessments: Array<{ subject_name: string; raw_score: number | null; cbc_level: string | null; teacher_remarks: string | null; updated_at: string }>;
    attendance: Array<{ date: string; status: 'present' | 'absent' | 'late' }>;
    mpesa: null | { mpesa_business_type: string; mpesa_shortcode: string | null };
    enterprise: boolean;
  };
}

const money = (amount: number | string | null | undefined) =>
  new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 }).format(Number(amount ?? 0));

export default function ParentPortalPage() {
  const [data, setData] = useState<ParentData>({ children: [], selectedChild: null });
  const [selectedChildId, setSelectedChildId] = useState('');
  const [collectorName, setCollectorName] = useState('');
  const [collectorPhone, setCollectorPhone] = useState('');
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
      if (result.selectedChild) setSelectedChildId(result.selectedChild.id);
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

  async function requestPickupCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data.selectedChild) return;
    setPickupBusy(true);
    setError('');
    setNotice('');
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
      setNotice(`Pickup code sent to the registered guardian phone. It expires at ${new Date(result.expiresAt).toLocaleTimeString('en-KE')}.`);
      setCollectorName('');
      setCollectorPhone('');
    } catch (pickupError: unknown) {
      setError(pickupError instanceof Error ? pickupError.message : 'Could not request a pickup code.');
    } finally {
      setPickupBusy(false);
    }
  }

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
              <h2 className="text-xl font-bold text-[#0F172A]">{data.selectedChild.name}</h2>
              <p className="mt-1 text-sm text-slate-600">{data.selectedChild.school.name} · {data.selectedChild.grade} · Admission {data.selectedChild.admissionNumber}</p>
            </section>

            <AssessmentHub role="parent" />

            <div className="mt-5 grid gap-4 md:grid-cols-3">
              <section className="print:hidden rounded-xl border border-slate-200 bg-white p-5">
                <Wallet className="text-[#065F46]" size={20} />
                <p className="mt-3 text-sm text-slate-500">Current term balance</p>
                <p className="mt-1 text-2xl font-bold text-[#0F172A]">{money(data.selectedChild.invoice?.balance)}</p>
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
                <h2 className="font-bold text-[#0F172A]">Fee payments</h2>
                {data.selectedChild.mpesa?.mpesa_shortcode && (
                  <p className="mt-2 text-sm text-slate-600">
                    Pay via M-Pesa {data.selectedChild.mpesa.mpesa_business_type}: <strong>{data.selectedChild.mpesa.mpesa_shortcode}</strong> · Account/reference: <strong>{data.selectedChild.admissionNumber}</strong>
                  </p>
                )}
                <p className="mt-2 text-xs text-slate-500">Billed {money(data.selectedChild.invoice?.billed_amount)} · Paid {money(data.selectedChild.invoice?.paid_amount)}</p>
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
                  <p className="mt-1 text-sm text-slate-600">Request a one-time code. It will be sent to the registered guardian phone and expires after 15 minutes.</p>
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
