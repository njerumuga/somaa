'use client';

import { LoaderCircle, Printer } from 'lucide-react';
import { useEffect, useState } from 'react';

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

interface LearnerReport {
  id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
  gender: string | null;
  nemis_upi: string | null;
  position: number | null;
  average: number | null;
  assessments: {
    subject_code: string;
    subject_name: string;
    raw_score: number | null;
    cbc_level: string | null;
    teacher_remarks: string | null;
  }[];
}

interface ReportData {
  school: {
    name: string;
    motto: string | null;
    logo_url: string | null;
    county: string | null;
    theme_colors: { primary?: string; secondary?: string; accent?: string } | null;
  };
  term: { academic_year: number; term_number: number; start_date: string; end_date: string };
  stream: { grade_level: string; stream_name: string };
  learners: LearnerReport[];
  streamSize: number;
  classAverage: number | null;
}

const fieldClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

export default function ReportCardsPage() {
  const [terms, setTerms] = useState<Term[]>([]);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [termId, setTermId] = useState('');
  const [streamId, setStreamId] = useState('');
  const [learnerId, setLearnerId] = useState('');
  const [roster, setRoster] = useState<LearnerReport[]>([]);
  const [report, setReport] = useState<ReportData | null>(null);
  const [loadingFilters, setLoadingFilters] = useState(true);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/dashboard/exams')
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load report card filters.');
        if (!active) return;
        setTerms(result.terms);
        setStreams(result.streams);
        const currentTerm = result.terms.find((term: Term) => term.is_current) ?? result.terms[0];
        if (currentTerm) setTermId(currentTerm.id);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load filters.');
      })
      .finally(() => {
        if (active) setLoadingFilters(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!termId || !streamId) {
      setRoster([]);
      setLearnerId('');
      setReport(null);
      return;
    }

    let active = true;
    setLoadingRoster(true);
    setError('');
    fetch(`/api/dashboard/exams?termId=${encodeURIComponent(termId)}&streamId=${encodeURIComponent(streamId)}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load learners.');
        if (active) {
          setRoster(result.learners);
          setLearnerId('');
          setReport(null);
        }
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load learners.');
      })
      .finally(() => {
        if (active) setLoadingRoster(false);
      });
    return () => {
      active = false;
    };
  }, [termId, streamId]);

  async function generateReportCards() {
    if (!termId || !streamId) {
      setError('Choose a term and stream.');
      return;
    }
    setGenerating(true);
    setError('');
    setReport(null);
    try {
      const params = new URLSearchParams({ termId, streamId });
      if (learnerId) params.set('learnerId', learnerId);
      const response = await fetch(`/api/dashboard/exams/reports?${params.toString()}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not generate report cards.');
      setReport(result);
    } catch (generateError: unknown) {
      setError(generateError instanceof Error ? generateError.message : 'Could not generate report cards.');
    } finally {
      setGenerating(false);
    }
  }

  const primary = report?.school.theme_colors?.primary ?? '#065F46';
  const accent = report?.school.theme_colors?.accent ?? '#D97706';

  return (
    <div className="mx-auto max-w-7xl">
      <div className="no-print">
        <p className="text-sm font-semibold text-[#D97706]">ASSESSMENT</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Report Cards</h1>
        <p className="mt-2 text-sm text-slate-600">Prepare print-ready report cards for a learner or an entire stream.</p>

        {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

        <section className="mt-7 rounded-xl border border-slate-200 bg-white p-5">
          <div className="grid gap-4 md:grid-cols-3">
            <label className="text-sm font-medium text-slate-700">
              Academic term
              <select className={fieldClass} value={termId} disabled={loadingFilters} onChange={(event) => setTermId(event.target.value)}>
                <option value="">Select term</option>
                {terms.map((term) => (
                  <option key={term.id} value={term.id}>
                    {term.academic_year} · Term {term.term_number}{term.is_current ? ' (Current)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Stream
              <select className={fieldClass} value={streamId} disabled={loadingFilters} onChange={(event) => setStreamId(event.target.value)}>
                <option value="">Select stream</option>
                {streams.map((stream) => (
                  <option key={stream.id} value={stream.id}>{stream.grade_level} · {stream.stream_name}</option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">
              Learner
              <select
                className={fieldClass}
                value={learnerId}
                disabled={!streamId || loadingRoster}
                onChange={(event) => setLearnerId(event.target.value)}
              >
                <option value="">Entire stream</option>
                {roster.map((learner) => (
                  <option key={learner.id} value={learner.id}>
                    {learner.admission_number} · {learner.first_name} {learner.last_name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              onClick={generateReportCards}
              disabled={generating || loadingRoster || !termId || !streamId}
              className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {generating && <LoaderCircle size={16} className="animate-spin" />}
              {generating ? 'Preparing…' : 'Generate report cards'}
            </button>
            {report && (
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer size={16} /> {learnerId ? 'Print Report Card' : 'Print All Stream Report Cards'}
              </button>
            )}
            {report && <span className="text-sm text-slate-500">{report.learners.length} report card(s) ready</span>}
          </div>
        </section>
      </div>

      {report && (
        <div className="mt-7">
          {report.learners.map((learner) => (
            <article key={learner.id} className="report-card-page mx-auto mb-7 max-w-4xl rounded-xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10">
              <header className="border-b-2 pb-5 text-center" style={{ borderColor: primary }}>
                <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: accent }}>
                  Academic Report Card
                </p>
                {report.school.logo_url && (
                  <img
                    src={report.school.logo_url}
                    alt={`${report.school.name} logo`}
                    className="mx-auto mt-3 h-16 max-w-36 object-contain"
                  />
                )}
                <h2 className="mt-2 text-3xl font-extrabold uppercase tracking-wide" style={{ color: primary }}>
                  {report.school.name}
                </h2>
                {report.school.motto && <p className="mt-1 text-sm italic text-slate-600">{report.school.motto}</p>}
                {report.school.county && <p className="mt-1 text-xs text-slate-500">{report.school.county} County, Kenya</p>}
                <p className="mt-4 text-lg font-bold text-slate-900">
                  Term {report.term.term_number}, {report.term.academic_year}
                </p>
              </header>

              <div className="mt-5 grid grid-cols-2 gap-x-8 gap-y-2 text-sm sm:grid-cols-4">
                <p><span className="font-semibold">Learner:</span> {learner.first_name} {learner.last_name}</p>
                <p><span className="font-semibold">Admission:</span> {learner.admission_number}</p>
                <p><span className="font-semibold">UPI / NEMIS:</span> {learner.nemis_upi ?? '—'}</p>
                <p><span className="font-semibold">Grade:</span> {report.stream.grade_level}</p>
                <p><span className="font-semibold">Stream:</span> {report.stream.stream_name}</p>
                <p><span className="font-semibold">Gender:</span> {learner.gender ?? '—'}</p>
                <p><span className="font-semibold">Position:</span> {learner.position ? `${learner.position} of ${report.streamSize}` : '—'}</p>
                <p><span className="font-semibold">Average:</span> {learner.average === null ? '—' : `${learner.average}%`}</p>
                <p>
                  <span className="font-semibold">Class average comparison:</span>{' '}
                  {learner.average === null || report.classAverage === null
                    ? '—'
                    : `${learner.average - report.classAverage >= 0 ? '+' : ''}${(learner.average - report.classAverage).toFixed(2)} points`}
                </p>
              </div>

              <div className="mt-6 overflow-hidden border border-slate-300">
                <table className="min-w-full text-left text-sm">
                  <thead style={{ backgroundColor: primary, color: '#ffffff' }}>
                    <tr>
                      <th className="px-3 py-2.5">Learning area</th>
                      <th className="px-3 py-2.5">Score</th>
                      <th className="px-3 py-2.5">CBC level</th>
                      <th className="px-3 py-2.5">Teacher remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {learner.assessments.length ? learner.assessments.map((assessment) => (
                      <tr key={assessment.subject_code} className="border-t border-slate-200">
                        <td className="px-3 py-2.5 font-medium">{assessment.subject_name}</td>
                        <td className="px-3 py-2.5">{assessment.raw_score === null ? '—' : `${assessment.raw_score}%`}</td>
                        <td className="px-3 py-2.5 font-bold" style={{ color: primary }}>{assessment.cbc_level ?? '—'}</td>
                        <td className="px-3 py-2.5">{assessment.teacher_remarks ?? '—'}</td>
                      </tr>
                    )) : (
                      <tr><td colSpan={4} className="px-3 py-8 text-center text-slate-500">No assessment marks recorded for this term.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="mt-12 grid grid-cols-2 gap-12 text-center text-sm">
                <div>
                  <div className="h-8 border-b border-slate-500" />
                  <p className="mt-2 font-semibold">Class Teacher&apos;s Signature</p>
                </div>
                <div>
                  <div className="h-8 border-b border-slate-500" />
                  <p className="mt-2 font-semibold">Principal&apos;s Signature</p>
                </div>
              </div>
              <footer className="mt-8 border-t border-slate-200 pt-3 text-center text-xs text-slate-500">
                {report.term.start_date} – {report.term.end_date}
              </footer>
            </article>
          ))}
        </div>
      )}
      <style jsx global>{`
        @media print {
          @page { size: A4; margin: 14mm; }
          body { background: white !important; }
          aside, nav, .no-print { display: none !important; }
          main { padding: 0 !important; }
          .report-card-page {
            max-width: none !important;
            margin: 0 !important;
            border: 0 !important;
            border-radius: 0 !important;
            padding: 0 !important;
            box-shadow: none !important;
            break-after: page;
            page-break-after: always;
          }
          .report-card-page:last-child { break-after: auto; page-break-after: auto; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>
    </div>
  );
}
