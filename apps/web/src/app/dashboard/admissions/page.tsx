'use client';

import { CheckCircle2, ExternalLink, LoaderCircle, XCircle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

interface Application {
  id: string;
  applicant_first_name: string;
  applicant_last_name: string;
  dob: string;
  gender: 'M' | 'F';
  target_grade: string;
  target_stream_id: string | null;
  guardian_name: string;
  guardian_phone: string;
  previous_school: string | null;
  birth_cert_url: string | null;
  consent_given: boolean;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

interface Stream {
  id: string;
  grade_level: string;
  stream_name: string;
}

const fieldClass =
  'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#065F46]';

export default function AdmissionsPage() {
  const [applications, setApplications] = useState<Application[]>([]);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [canApprove, setCanApprove] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [selectedStreams, setSelectedStreams] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/dashboard/admissions');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load admissions.');
      setApplications(result.applications);
      setStreams(result.streams);
      setCanApprove(result.canApprove);
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load admissions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const visibleApplications = useMemo(
    () => applications.filter((application) => application.status === statusFilter),
    [applications, statusFilter],
  );

  async function review(application: Application, action: 'approve' | 'reject') {
    if (action === 'reject' && !window.confirm(`Reject ${application.applicant_first_name} ${application.applicant_last_name}'s application?`)) {
      return;
    }
    setBusyId(application.id);
    setError('');
    setNotice('');
    try {
      const selectedStreamId = selectedStreams[application.id] ?? application.target_stream_id;
      const response = await fetch(`/api/dashboard/admissions/${application.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          ...(action === 'approve' && selectedStreamId ? { streamId: selectedStreamId } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not review this application.');

      if (action === 'approve') {
        setNotice(
          `${application.applicant_first_name} ${application.applicant_last_name} enrolled as ${result.enrollment?.admission_number ?? 'a learner'}.`,
        );
      } else {
        setNotice('Application rejected.');
      }
      await loadQueue();
    } catch (reviewError: unknown) {
      setError(reviewError instanceof Error ? reviewError.message : 'Could not review this application.');
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <p className="text-sm font-semibold text-[#D97706]">SCHOOL ADMINISTRATION</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Online Admissions</h1>
      <p className="mt-2 text-sm text-slate-600">Review consented applications and enroll approved learners.</p>

      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <div className="mt-6 flex flex-wrap gap-2">
        {(['pending', 'approved', 'rejected'] as const).map((status) => (
          <button
            key={status}
            onClick={() => setStatusFilter(status)}
            className={`rounded-full px-4 py-2 text-sm font-semibold capitalize ${
              statusFilter === status ? 'bg-[#065F46] text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200'
            }`}
          >
            {status}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="mt-12 flex items-center justify-center gap-2 text-sm text-slate-500">
          <LoaderCircle size={18} className="animate-spin" /> Loading applications…
        </div>
      ) : visibleApplications.length === 0 ? (
        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          No {statusFilter} applications.
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {visibleApplications.map((application) => {
            const gradeStreams = streams.filter((stream) => stream.grade_level.trim().toLowerCase() === application.target_grade.trim().toLowerCase());
            return (
              <article key={application.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold text-[#0F172A]">
                        {application.applicant_first_name} {application.applicant_last_name}
                      </h2>
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${
                        application.status === 'approved' ? 'bg-emerald-50 text-emerald-700' :
                          application.status === 'rejected' ? 'bg-red-50 text-red-700' :
                            'bg-amber-50 text-amber-800'
                      }`}>{application.status}</span>
                    </div>
                    <div className="mt-3 grid gap-x-8 gap-y-2 text-sm text-slate-600 sm:grid-cols-2 lg:grid-cols-3">
                      <p><span className="font-semibold text-slate-800">Date of birth:</span> {application.dob}</p>
                      <p><span className="font-semibold text-slate-800">Gender:</span> {application.gender}</p>
                      <p><span className="font-semibold text-slate-800">Target grade:</span> {application.target_grade}</p>
                      <p><span className="font-semibold text-slate-800">Guardian:</span> {application.guardian_name}</p>
                      <p><span className="font-semibold text-slate-800">Phone:</span> {application.guardian_phone}</p>
                      <p><span className="font-semibold text-slate-800">Previous school:</span> {application.previous_school || '—'}</p>
                    </div>
                    <p className="mt-3 text-xs text-slate-500">
                      Submitted {new Date(application.created_at).toLocaleString('en-KE')} · Parental consent {application.consent_given ? 'recorded' : 'missing'}
                    </p>
                    {application.birth_cert_url && (
                      <a
                        href={`/api/dashboard/admissions/${application.id}/document`}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-[#065F46] hover:underline"
                      >
                        <ExternalLink size={15} /> View birth certificate
                      </a>
                    )}
                  </div>

                  {application.status === 'pending' && canApprove && (
                    <div className="flex shrink-0 flex-col gap-2 sm:flex-row lg:w-80 lg:flex-col">
                      <select
                        className={fieldClass}
                        aria-label={`Stream for ${application.applicant_first_name} ${application.applicant_last_name}`}
                        value={selectedStreams[application.id] ?? application.target_stream_id ?? ''}
                        onChange={(event) => setSelectedStreams((current) => ({ ...current, [application.id]: event.target.value }))}
                      >
                        <option value="">Auto-assign first {application.target_grade} stream</option>
                        {gradeStreams.map((stream) => (
                          <option key={stream.id} value={stream.id}>{stream.stream_name}</option>
                        ))}
                      </select>
                      <button
                        onClick={() => void review(application, 'approve')}
                        disabled={busyId === application.id || !gradeStreams.length}
                        className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {busyId === application.id ? <LoaderCircle size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                        Approve &amp; Enroll
                      </button>
                      <button
                        onClick={() => void review(application, 'reject')}
                        disabled={busyId === application.id}
                        className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-600 disabled:opacity-50"
                      >
                        <XCircle size={16} /> Reject
                      </button>
                    </div>
                  )}
                </div>
                {application.status === 'pending' && canApprove && !gradeStreams.length && (
                  <p className="mt-3 text-xs text-amber-800">
                    Create a stream for {application.target_grade} and configure its day-learner fee before enrollment.
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
