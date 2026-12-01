'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Building2, LoaderCircle, MailPlus, Users } from 'lucide-react';

interface Campus {
  campus_school_id: string;
  campus_name: string;
  active_learners: number | string;
  current_term_billed: number | string;
  current_term_paid: number | string;
  latest_approved_gross_payroll: number | string;
}

interface Invitation {
  id: string;
  created_at: string;
  owner: { name: string; slug: string } | null;
}

interface OutgoingInvitation {
  id: string;
  campus: { name: string; slug: string } | null;
}

interface GroupData {
  group: { id: string; name: string } | null;
  campuses: Campus[];
  invitations: Invitation[];
  outgoingInvitations: OutgoingInvitation[];
}

const fieldClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

function kes(value: string | number) {
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    maximumFractionDigits: 2,
  }).format(Number(value));
}

export default function CampusGroupPage() {
  const [data, setData] = useState<GroupData>({ group: null, campuses: [], invitations: [], outgoingInvitations: [] });
  const [groupName, setGroupName] = useState('');
  const [campusSlug, setCampusSlug] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    const response = await fetch('/api/dashboard/group', { cache: 'no-store' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load campus group analytics.');
    setData(result);
  }, []);

  useEffect(() => {
    let active = true;
    void loadData()
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load campus group analytics.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadData]);

  async function sendAction(action: Record<string, unknown>, successMessage: string) {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/group', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update campus group.');
      setNotice(successMessage);
      await loadData();
      return true;
    } catch (actionError: unknown) {
      setError(actionError instanceof Error ? actionError.message : 'Could not update campus group.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendAction({ action: 'create-group', name: groupName }, 'Campus group created.')
      .then((created) => {
        if (created) setGroupName('');
      });
  }

  function inviteCampus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendAction({ action: 'invite-campus', slug: campusSlug }, 'Invitation sent. Analytics appear after the campus approves.')
      .then((sent) => {
        if (sent) setCampusSlug('');
      });
  }

  function respond(invitationId: string, accept: boolean) {
    void sendAction(
      { action: 'respond', invitationId, accept },
      accept ? 'Campus group invitation accepted.' : 'Campus group invitation declined.',
    );
  }

  const totals = data.campuses.reduce((accumulator, campus) => ({
    learners: accumulator.learners + Number(campus.active_learners),
    billed: accumulator.billed + Number(campus.current_term_billed),
    paid: accumulator.paid + Number(campus.current_term_paid),
    payroll: accumulator.payroll + Number(campus.latest_approved_gross_payroll),
  }), { learners: 0, billed: 0, paid: 0, payroll: 0 });

  if (loading) {
    return <div className="flex items-center justify-center gap-2 p-16 text-sm text-slate-500"><LoaderCircle className="animate-spin" size={18} /> Loading campus analytics…</div>;
  }

  return (
    <div className="mx-auto max-w-7xl">
      <p className="text-sm font-semibold text-[#D97706]">ENTERPRISE</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Campus group</h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
        Invite campuses to join your group. A campus administrator must approve before its enrollment and financial rollups are included.
      </p>

      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {data.invitations.length > 0 && (
        <section className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-5">
          <h2 className="font-bold text-[#0F172A]">Campus invitations</h2>
          <div className="mt-3 space-y-3">
            {data.invitations.map((invitation) => (
              <div key={invitation.id} className="flex flex-col gap-3 rounded-lg bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-slate-700">
                  <strong>{invitation.owner?.name ?? 'Another campus group'}</strong> invited this school to join its network.
                </p>
                <div className="flex gap-2">
                  <button disabled={saving} onClick={() => respond(invitation.id, true)} className="rounded-lg bg-[#065F46] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Approve</button>
                  <button disabled={saving} onClick={() => respond(invitation.id, false)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">Decline</button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {!data.group ? (
        <form onSubmit={createGroup} className="mt-7 max-w-xl rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold text-[#0F172A]">Create your campus group</h2>
          <label className="mt-4 block text-sm font-medium text-slate-700">
            Group name
            <input className={fieldClass} required minLength={2} maxLength={160} value={groupName} onChange={(event) => setGroupName(event.target.value)} />
          </label>
          <button disabled={saving} className="mt-4 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {saving ? 'Creating…' : 'Create group'}
          </button>
        </form>
      ) : (
        <>
          <section className="mt-7 rounded-xl bg-[#0F172A] p-5 text-white sm:p-7">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/10 text-emerald-300"><Building2 size={22} /></span>
              <div>
                <h2 className="text-xl font-bold">{data.group.name}</h2>
                <p className="mt-1 text-sm text-slate-300">{data.campuses.length} approved campus{data.campuses.length === 1 ? '' : 'es'} · current term and latest approved payroll rollups</p>
              </div>
            </div>
            <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Metric label="Active learners" value={totals.learners.toLocaleString('en-KE')} />
              <Metric label="Current term billed" value={kes(totals.billed)} />
              <Metric label="Current term collected" value={kes(totals.paid)} />
              <Metric label="Latest approved gross payroll" value={kes(totals.payroll)} />
            </div>
          </section>

          <form onSubmit={inviteCampus} className="mt-6 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-end">
            <label className="flex-1 text-sm font-medium text-slate-700">
              Invite an Enterprise campus by school slug
              <input className={fieldClass} required maxLength={80} value={campusSlug} onChange={(event) => setCampusSlug(event.target.value)} placeholder="e.g. lakeside-academy" />
            </label>
            <button disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              <MailPlus size={16} /> Invite campus
            </button>
          </form>

          {data.outgoingInvitations.length > 0 && (
            <section className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-5">
              <h2 className="font-bold text-[#0F172A]">Awaiting campus approval</h2>
              <ul className="mt-3 space-y-2 text-sm text-slate-700">
                {data.outgoingInvitations.map((invitation) => (
                  <li key={invitation.id}>{invitation.campus?.name ?? invitation.campus?.slug ?? 'Campus'} — invitation pending</li>
                ))}
              </ul>
            </section>
          )}

          <section className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 p-5">
              <h2 className="font-bold text-[#0F172A]">Approved campuses</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Campus</th>
                    <th className="px-5 py-3">Active learners</th>
                    <th className="px-5 py-3">Term billed</th>
                    <th className="px-5 py-3">Term collected</th>
                    <th className="px-5 py-3">Latest gross payroll</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.campuses.map((campus) => (
                    <tr key={campus.campus_school_id}>
                      <td className="whitespace-nowrap px-5 py-3 font-semibold text-slate-800">{campus.campus_name}</td>
                      <td className="px-5 py-3">{Number(campus.active_learners).toLocaleString('en-KE')}</td>
                      <td className="px-5 py-3">{kes(campus.current_term_billed)}</td>
                      <td className="px-5 py-3">{kes(campus.current_term_paid)}</td>
                      <td className="px-5 py-3">{kes(campus.latest_approved_gross_payroll)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!data.campuses.length && <p className="p-8 text-center text-sm text-slate-500">No approved campuses are linked yet.</p>}
          </section>
        </>
      )}

      {!data.invitations.length && !data.group && (
        <p className="mt-6 flex items-start gap-2 text-xs leading-5 text-slate-500"><Users size={15} className="mt-0.5 shrink-0" /> Invitation responses and analytics are restricted to active school administrators. Campus data is not shared until an invitation is approved.</p>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-white/5 p-4">
      <p className="text-xs font-medium text-slate-300">{label}</p>
      <p className="mt-2 text-lg font-bold text-white">{value}</p>
    </div>
  );
}
