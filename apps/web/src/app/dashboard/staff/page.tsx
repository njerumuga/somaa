'use client';

import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle, Trash2, UserPlus } from 'lucide-react';

interface StaffMember {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role: 'admin' | 'principal' | 'teacher' | 'bursar' | 'staff' | 'nurse' | 'librarian' | 'gate' | 'driver';
  is_active: boolean;
  pendingInvite: boolean;
}

interface SchoolNotice {
  id: string;
  title: string;
  body: string;
  is_published: boolean;
  published_at: string | null;
}

const inputClass =
  'mt-1.5 block w-full glass-input outline-none focus:border-[#065F46]';

export default function StaffPage() {
  const [members, setMembers] = useState<StaffMember[]>([]);
  const [notices, setNotices] = useState<SchoolNotice[]>([]);
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [publishNotice, setPublishNotice] = useState(true);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<'teacher' | 'bursar' | 'admin' | 'nurse' | 'librarian' | 'gate' | 'driver' | 'staff'>('teacher');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [editingPhoneId, setEditingPhoneId] = useState('');
  const [editingPhoneValue, setEditingPhoneValue] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadStaff = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/dashboard/staff');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load staff.');
      setMembers(result.staff);
      const noticeResponse = await fetch('/api/dashboard/notices');
      const noticeResult = await noticeResponse.json();
      if (!noticeResponse.ok) throw new Error(noticeResult.error || 'Could not load school notices.');
      setNotices(noticeResult.notices);
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load staff.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  async function inviteStaff(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, phone, role }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not invite this staff member.');
      setFullName('');
      setEmail('');
      setPhone('');
      setNotice('Invitation sent. The staff member can sign in after setting a password.');
      await loadStaff();
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not invite this staff member.');
    } finally {
      setSaving(false);
    }
  }

  async function updateMember(member: StaffMember, changes: { role?: StaffMember['role']; is_active?: boolean; phone?: string }) {
    setBusyId(member.id);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/staff', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: member.id,
          role: changes.role ?? member.role,
          isActive: changes.is_active ?? member.is_active,
          ...(changes.phone !== undefined ? { phone: changes.phone } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update this staff member.');
      await loadStaff();
    } catch (updateError: unknown) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update this staff member.');
    } finally {
      setBusyId('');
    }
  }

  async function removeMember(member: StaffMember) {
    if (!window.confirm(`Remove ${member.full_name} (${member.role}) from the school system? If they have linked records, deactivate them instead.`)) {
      return;
    }
    setBusyId(member.id);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/dashboard/staff?id=${encodeURIComponent(member.id)}`, {
        method: 'DELETE',
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not remove this staff member.');
      setNotice(`${member.full_name} was removed from school staff.`);
      await loadStaff();
    } catch (removeError: unknown) {
      setError(removeError instanceof Error ? removeError.message : 'Could not remove this staff member.');
    } finally {
      setBusyId('');
    }
  }

  async function resendInvite(member: StaffMember) {
    setBusyId(member.id);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/dashboard/staff/${member.id}/resend`, { method: 'POST' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not resend this invitation.');
      setNotice(`A fresh password setup link was sent to ${member.email}.`);
    } catch (resendError: unknown) {
      setError(resendError instanceof Error ? resendError.message : 'Could not resend this invitation.');
    } finally {
      setBusyId('');
    }
  }

  async function createNotice(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/notices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: noticeTitle, body: noticeBody, isPublished: publishNotice }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save this notice.');
      setNoticeTitle('');
      setNoticeBody('');
      setNotice('School notice saved.');
      const noticeResponse = await fetch('/api/dashboard/notices');
      const noticeResult = await noticeResponse.json();
      if (!noticeResponse.ok) throw new Error(noticeResult.error || 'Could not reload school notices.');
      setNotices(noticeResult.notices);
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save this notice.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      <p className="text-sm font-semibold text-[#D97706]">SCHOOL ADMINISTRATION</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Staff &amp; Roles</h1>
      <p className="mt-2 text-sm text-slate-600">Invite school staff and control their workspace access.</p>

      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <section className="mt-6 glass-card p-5">
        <h2 className="font-bold text-[#0F172A]">Invite a staff member</h2>
        <form onSubmit={inviteStaff} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-sm font-medium text-slate-700">Full name
            <input className={inputClass} required maxLength={120} value={fullName} onChange={(event) => setFullName(event.target.value)} />
          </label>
          <label className="text-sm font-medium text-slate-700">Email
            <input className={inputClass} type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label className="text-sm font-medium text-slate-700">Phone
            <input className={inputClass} type="tel" required maxLength={40} value={phone} onChange={(event) => setPhone(event.target.value)} />
          </label>
          <label className="text-sm font-medium text-slate-700">Role
            <select className={inputClass} value={role} onChange={(event) => setRole(event.target.value as typeof role)}>
              <option value="teacher">Teacher</option>
              <option value="bursar">Bursar</option>
              <option value="nurse">Nurse</option>
              <option value="librarian">Librarian</option>
              <option value="gate">Gate Security</option>
              <option value="driver">Driver</option>
              <option value="staff">Support Staff</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          <button type="submit" disabled={saving} className="mt-auto inline-flex items-center justify-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">
            {saving ? <LoaderCircle size={16} className="animate-spin" /> : <UserPlus size={16} />}
            Send invitation
          </button>
        </form>
      </section>

      <section className="mt-6 glass-card overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="font-bold text-[#0F172A]">School staff</h2>
        </div>
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-sm text-slate-500">
            <LoaderCircle size={18} className="animate-spin" /> Loading staff…
          </div>
        ) : members.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">No staff members found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="bg-white/60 text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-5 py-3">Staff member</th><th className="px-5 py-3">Phone</th><th className="px-5 py-3">Role</th><th className="px-5 py-3">Status</th><th className="px-5 py-3">Invite</th><th className="px-5 py-3 text-right">Action</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {members.map((member) => (
                  <tr key={member.id}>
                    <td className="px-5 py-4"><p className="font-semibold text-slate-800">{member.full_name}</p><p className="text-xs text-slate-500">{member.email}</p></td>
                    <td className="px-5 py-4 text-slate-600">
                      {editingPhoneId === member.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="tel"
                            className="w-36 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                            value={editingPhoneValue}
                            onChange={(e) => setEditingPhoneValue(e.target.value)}
                          />
                          <button
                            type="button"
                            disabled={busyId === member.id}
                            onClick={async () => {
                              await updateMember(member, { phone: editingPhoneValue.trim() });
                              setEditingPhoneId('');
                            }}
                            className="rounded bg-[#065F46] px-2 py-1 text-xs font-semibold text-white"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPhoneId('')}
                            className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-600"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span>{member.phone || '—'}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPhoneId(member.id);
                              setEditingPhoneValue(member.phone || '');
                            }}
                            className="text-xs font-semibold text-[#065F46] hover:underline"
                          >
                            Edit
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <select
                        aria-label={`Role for ${member.full_name}`}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1.5 capitalize"
                        value={member.role}
                        disabled={busyId === member.id}
                        onChange={(event) => void updateMember(member, { role: event.target.value as StaffMember['role'] })}
                      >
                        <option value="teacher">Teacher</option><option value="bursar">Bursar</option><option value="admin">Admin</option>
                        {member.role === 'principal' && <option value="principal">Principal</option>}
                        {member.role === 'staff' && <option value="staff">Staff</option>}
                        {member.role === 'nurse' && <option value="nurse">Nurse</option>}
                        {member.role === 'librarian' && <option value="librarian">Librarian</option>}
                        {member.role === 'gate' && <option value="gate">Gate</option>}
                        {member.role === 'driver' && <option value="driver">Driver</option>}
                      </select>
                    </td>
                    <td className="px-5 py-4">
                      <button
                        type="button"
                        disabled={busyId === member.id}
                        onClick={() => void updateMember(member, { is_active: !member.is_active })}
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold ${member.is_active ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}
                      >
                        {busyId === member.id ? 'Saving…' : member.is_active ? 'Active' : 'Inactive'}
                      </button>
                    </td>
                    <td className="px-5 py-4">
                      {member.pendingInvite ? (
                        <button
                          type="button"
                          disabled={busyId === member.id}
                          onClick={() => void resendInvite(member)}
                          className="rounded-lg border border-[#065F46] px-3 py-1.5 text-xs font-semibold text-[#065F46] hover:bg-emerald-50 disabled:opacity-60"
                        >
                          {busyId === member.id ? 'Sending…' : 'Resend invite'}
                        </button>
                      ) : <span className="text-xs text-slate-400">—</span>}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <button
                        type="button"
                        disabled={busyId === member.id}
                        onClick={() => void removeMember(member)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                      >
                        <Trash2 size={13} /> Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mt-6 glass-card p-5">
        <h2 className="font-bold text-[#0F172A]">School notices</h2>
        <p className="mt-1 text-sm text-slate-600">Published notices appear in the read-only student portal.</p>
        <form onSubmit={createNotice} className="mt-4 grid gap-3">
          <input className={inputClass} required maxLength={160} placeholder="Notice title" value={noticeTitle} onChange={(event) => setNoticeTitle(event.target.value)} />
          <textarea className={inputClass} required rows={4} maxLength={5000} placeholder="Notice details" value={noticeBody} onChange={(event) => setNoticeBody(event.target.value)} />
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={publishNotice} onChange={(event) => setPublishNotice(event.target.checked)} />
            Publish now
          </label>
          <button type="submit" disabled={saving} className="w-fit rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
            {saving ? 'Saving…' : 'Save notice'}
          </button>
        </form>
        <div className="mt-5 space-y-3">
          {notices.map((notice) => (
            <article key={notice.id} className="rounded-lg bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-slate-800">{notice.title}</h3>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${notice.is_published ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
                  {notice.is_published ? 'Published' : 'Draft'}
                </span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{notice.body}</p>
            </article>
          ))}
          {!notices.length && <p className="text-sm text-slate-500">No notices yet.</p>}
        </div>
      </section>
    </div>
  );
}
