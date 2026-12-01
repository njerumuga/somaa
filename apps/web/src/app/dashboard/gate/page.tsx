'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { BadgeCheck, LoaderCircle, ShieldAlert } from 'lucide-react';

interface Learner {
  id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
}

interface Pickup {
  id: string;
  learner_id: string;
  collector_name: string;
  collector_phone: string;
  expires_at: string;
  verified_at: string | null;
  created_at: string;
  learner: Learner | null;
}

interface GateData {
  school: string;
  role: string;
  learners: Learner[];
  pickups: Pickup[];
}

const fieldClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

function formatTime(value: string) {
  return new Intl.DateTimeFormat('en-KE', {
    timeZone: 'Africa/Nairobi',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export default function GatePage() {
  const [data, setData] = useState<GateData | null>(null);
  const [learnerId, setLearnerId] = useState('');
  const [collectorName, setCollectorName] = useState('');
  const [collectorPhone, setCollectorPhone] = useState('');
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    const response = await fetch('/api/dashboard/gate', { cache: 'no-store' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load gate records.');
    setData(result);
    setLearnerId((current) => current || result.learners[0]?.id || '');
  }, []);

  useEffect(() => {
    let active = true;
    void loadData()
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load gate records.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadData]);

  async function submit(action: Record<string, unknown>, successMessage: string): Promise<boolean> {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/gate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not complete gate action.');
      if (action.action === 'verify') {
        const pickup = result.pickup;
        setNotice(`Pickup verified: ${pickup.learner_name} released to ${pickup.collector_name} at ${formatTime(pickup.verified_at)}.`);
        setAdmissionNumber('');
        setCode('');
      } else {
        setNotice(successMessage);
        setCollectorName('');
        setCollectorPhone('');
      }
      await loadData();
      return true;
    } catch (submitError: unknown) {
      setError(submitError instanceof Error ? submitError.message : 'Could not complete gate action.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  function generateCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit({
      action: 'generate',
      learnerId,
      collectorName,
      collectorPhone,
    }, 'Pickup code sent to the registered guardian phone. It expires in 15 minutes.');
  }

  function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit({ action: 'verify', admissionNumber, code }, '');
  }

  if (loading) {
    return <div className="flex items-center justify-center gap-2 p-16 text-sm text-slate-500"><LoaderCircle className="animate-spin" size={18} /> Loading gate desk…</div>;
  }

  return (
    <div className="mx-auto max-w-7xl">
      <p className="text-sm font-semibold text-[#D97706]">CAMPUS SECURITY</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Gate pickup verification</h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
        Verify the learner&apos;s admission number and guardian-issued OTP before release. Each code expires after 15 minutes and is single-use.
      </p>

      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <div className="mt-7 grid gap-6 xl:grid-cols-2">
        {data?.role !== 'gate' && (
          <form onSubmit={generateCode} className="h-fit rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="font-bold text-[#0F172A]">Issue a pickup OTP</h2>
            <p className="mt-1 text-sm text-slate-500">The OTP is sent only to the learner&apos;s registered guardian phone.</p>
            <label className="mt-4 block text-sm font-medium text-slate-700">
              Learner
              <select className={fieldClass} required value={learnerId} onChange={(event) => setLearnerId(event.target.value)}>
                <option value="">Select learner</option>
                {data?.learners.map((learner) => (
                  <option key={learner.id} value={learner.id}>
                    {learner.admission_number} · {learner.first_name} {learner.last_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="mt-4 block text-sm font-medium text-slate-700">
              Authorized collector name
              <input className={fieldClass} required minLength={2} maxLength={120} value={collectorName} onChange={(event) => setCollectorName(event.target.value)} />
            </label>
            <label className="mt-4 block text-sm font-medium text-slate-700">
              Collector phone
              <input className={fieldClass} type="tel" required maxLength={24} value={collectorPhone} onChange={(event) => setCollectorPhone(event.target.value)} placeholder="+254 7XX XXX XXX" />
            </label>
            <button disabled={saving || !learnerId} className="mt-5 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? 'Sending…' : 'Send guardian OTP'}
            </button>
          </form>
        )}

        <form onSubmit={verifyCode} className="h-fit rounded-xl border border-emerald-200 bg-emerald-50/40 p-5 sm:p-6">
          <h2 className="flex items-center gap-2 font-bold text-[#0F172A]"><ShieldAlert size={18} className="text-[#D97706]" /> Verify and release</h2>
          <label className="mt-4 block text-sm font-medium text-slate-700">
            Learner admission number
            <input className={fieldClass} required maxLength={64} autoComplete="off" value={admissionNumber} onChange={(event) => setAdmissionNumber(event.target.value)} />
          </label>
          <label className="mt-4 block text-sm font-medium text-slate-700">
            Six-digit guardian OTP
            <input className={fieldClass} required minLength={6} maxLength={6} pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} />
          </label>
          <button disabled={saving} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {saving ? <LoaderCircle size={16} className="animate-spin" /> : <BadgeCheck size={16} />}
            Verify pickup
          </button>
        </form>
      </div>

      <section className="mt-7 overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 p-5">
          <h2 className="font-bold text-[#0F172A]">Recent pickup audit log</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Learner</th>
                <th className="px-5 py-3">Authorized collector</th>
                <th className="px-5 py-3">Issued</th>
                <th className="px-5 py-3">Expires</th>
                <th className="px-5 py-3">Release verified</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data?.pickups.map((pickup) => (
                <tr key={pickup.id}>
                  <td className="whitespace-nowrap px-5 py-3 font-semibold text-slate-800">
                    {pickup.learner ? `${pickup.learner.first_name} ${pickup.learner.last_name} · ${pickup.learner.admission_number}` : 'Learner record unavailable'}
                  </td>
                  <td className="whitespace-nowrap px-5 py-3">{pickup.collector_name}<br /><span className="text-xs text-slate-500">{pickup.collector_phone}</span></td>
                  <td className="whitespace-nowrap px-5 py-3">{formatTime(pickup.created_at)}</td>
                  <td className="whitespace-nowrap px-5 py-3">{formatTime(pickup.expires_at)}</td>
                  <td className="whitespace-nowrap px-5 py-3">{pickup.verified_at ? formatTime(pickup.verified_at) : 'Not verified'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data?.pickups.length && <p className="p-8 text-center text-sm text-slate-500">No pickup codes have been issued.</p>}
      </section>
    </div>
  );
}
