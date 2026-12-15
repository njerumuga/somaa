'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Download, LoaderCircle, Printer } from 'lucide-react';
import { scoreToCBCLevel } from '@somaa/shared';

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

interface Learner {
  id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
  nemis_upi: string | null;
}

interface Assessment {
  learner_id: string;
  subject_code: string;
  subject_name: string;
  exam_type: string;
  raw_score: number | null;
  cbc_level: string | null;
  teacher_remarks: string | null;
}

interface BroadsheetRow extends Learner {
  total: number | null;
  mean: number | null;
  level: string | null;
  rank: number | null;
  scores: Map<string, number | null>;
}

const fieldClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replaceAll('"', '""')}"`;
}

function downloadCsv(filename: string, rows: Array<Array<string | number | null>>) {
  const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export default function BroadsheetPage() {
  const [terms, setTerms] = useState<Term[]>([]);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [termId, setTermId] = useState('');
  const [gradeLevel, setGradeLevel] = useState('');
  const [streamId, setStreamId] = useState('');
  const [examType, setExamType] = useState('end_term');
  const [examTypes, setExamTypes] = useState<string[]>(['end_term']);
  const [learners, setLearners] = useState<Learner[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [loadingFilters, setLoadingFilters] = useState(true);
  const [loadingMarks, setLoadingMarks] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/dashboard/exams')
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load broadsheet filters.');
        if (!active) return;
        setTerms(result.terms);
        setStreams(result.streams);
        const currentTerm = result.terms.find((term: Term) => term.is_current) ?? result.terms[0];
        if (currentTerm) setTermId(currentTerm.id);
        const firstStream = result.streams[0] as Stream | undefined;
        if (firstStream) {
          setGradeLevel(firstStream.grade_level);
          setStreamId(firstStream.id);
        }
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
      setLearners([]);
      setAssessments([]);
      setExamTypes(['end_term']);
      return;
    }

    let active = true;
    setLoadingMarks(true);
    setError('');
    const params = new URLSearchParams({ termId, streamId, examType });
    fetch(`/api/dashboard/exams?${params.toString()}`, { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load the broadsheet.');
        if (!active) return;
        setLearners(result.learners);
        setAssessments(result.assessments);
        setExamTypes(result.examTypes?.length ? result.examTypes : ['end_term']);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load marks.');
      })
      .finally(() => {
        if (active) setLoadingMarks(false);
      });
    return () => {
      active = false;
    };
  }, [termId, streamId, examType]);

  const gradeLevels = useMemo(
    () => [...new Set(streams.map((stream) => stream.grade_level))],
    [streams],
  );
  const gradeStreams = streams.filter((stream) => stream.grade_level === gradeLevel);
  const selectedStream = streams.find((stream) => stream.id === streamId);
  const subjects = useMemo(() => {
    const byCode = new Map<string, string>();
    for (const assessment of assessments) byCode.set(assessment.subject_code, assessment.subject_name);
    return [...byCode.entries()].map(([code, name]) => ({ code, name }));
  }, [assessments]);

  const rows = useMemo<BroadsheetRow[]>(() => {
    const markByKey = new Map<string, number | null>();
    for (const assessment of assessments) {
      markByKey.set(`${assessment.learner_id}:${assessment.subject_code}`, assessment.raw_score);
    }

    const computed = learners.map((learner) => {
      const scores = new Map<string, number | null>();
      const recordedScores: number[] = [];
      for (const subject of subjects) {
        const score = markByKey.get(`${learner.id}:${subject.code}`) ?? null;
        scores.set(subject.code, score);
        if (score !== null) recordedScores.push(Number(score));
      }
      const total = recordedScores.length > 0
        ? Math.round(recordedScores.reduce((sum, score) => sum + score, 0) * 100) / 100
        : null;
      const mean = recordedScores.length > 0
        ? Math.round((recordedScores.reduce((sum, score) => sum + score, 0) / recordedScores.length) * 100) / 100
        : null;
      return {
        ...learner,
        scores,
        total,
        mean,
        level: mean === null ? null : scoreToCBCLevel(mean),
        rank: null,
      };
    });

    const ranked = computed
      .filter((row) => row.mean !== null)
      .sort((left, right) => (right.mean ?? 0) - (left.mean ?? 0));
    let previousMean: number | null = null;
    let previousRank = 0;
    ranked.forEach((row, index) => {
      if (row.mean !== previousMean) previousRank = index + 1;
      row.rank = previousRank;
      previousMean = row.mean;
    });
    return [...computed].sort((left, right) => {
      if (left.rank === null && right.rank === null) {
        return left.admission_number.localeCompare(right.admission_number);
      }
      if (left.rank === null) return 1;
      if (right.rank === null) return -1;
      if (left.rank !== right.rank) return left.rank - right.rank;
      return left.admission_number.localeCompare(right.admission_number);
    });
  }, [assessments, learners, subjects]);

  const summary = useMemo(() => {
    const markedRows = rows.filter((row) => row.mean !== null);
    const means = markedRows.map((row) => row.mean ?? 0);
    const distribution = { EE: 0, ME: 0, AE: 0, BE: 0 };
    for (const row of markedRows) {
      if (row.level && row.level in distribution) distribution[row.level as keyof typeof distribution] += 1;
    }
    return {
      classMean: means.length > 0
        ? means.reduce((sum, score) => sum + score, 0) / means.length
        : null,
      highest: means.length > 0 ? Math.max(...means) : null,
      lowest: means.length > 0 ? Math.min(...means) : null,
      distribution,
    };
  }, [rows]);

  function exportBroadsheet() {
    if (!selectedStream) return;
    const header = [
      'Admission Number',
      'UPI/NEMIS Number',
      'Learner Name',
      ...subjects.map((subject) => subject.name),
      'Total Marks',
      'Mean Score (%)',
      'CBC Performance Level',
      'Stream Rank',
    ];
    const body = rows.map((row) => [
      row.admission_number,
      row.nemis_upi ?? '',
      `${row.first_name} ${row.last_name}`,
      ...subjects.map((subject) => row.scores.get(subject.code) ?? ''),
      row.total ?? '',
      row.mean ?? '',
      row.level ?? '',
      row.rank ?? '',
    ]);
    downloadCsv(`${selectedStream.grade_level}-${selectedStream.stream_name}-${examType}-broadsheet.csv`.replace(/[^a-zA-Z0-9._-]/g, '-'), [header, ...body]);
  }

  function exportKnecCba() {
    if (!selectedStream) return;
    const header = ['Admission No.', 'UPI', 'Learner Name', 'Subject', 'Score'];
    const body = rows.flatMap((row) => subjects.map((subject) => [
      row.admission_number,
      row.nemis_upi ?? '',
      `${row.first_name} ${row.last_name}`,
      subject.name,
      row.scores.get(subject.code) ?? '',
    ]));
    downloadCsv(`${selectedStream.grade_level}-${selectedStream.stream_name}-${examType}-knec-cba.csv`.replace(/[^a-zA-Z0-9._-]/g, '-'), [header, ...body]);
  }

  const formatScore = (score: number | null) => score === null ? '—' : `${score.toFixed(2)}%`;

  return (
    <div className="mx-auto max-w-[1600px]">
      <header className="broadsheet-controls flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-[#D97706]">ASSESSMENT</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Class Broadsheet</h1>
          <p className="mt-2 text-sm text-slate-600">Term marks, worked averages, CBC levels and stream ranking.</p>
        </div>
        <Link href="/dashboard/exams" className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-white">
          Back to marks entry
        </Link>
      </header>

      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      <section className="broadsheet-controls mt-6 rounded-xl border border-slate-200 bg-white p-5">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <label className="text-sm font-medium text-slate-700">
            Term
            <select className={fieldClass} value={termId} disabled={loadingFilters} onChange={(event) => setTermId(event.target.value)}>
              <option value="">Select term</option>
              {terms.map((term) => <option key={term.id} value={term.id}>{term.academic_year} · Term {term.term_number}{term.is_current ? ' (Current)' : ''}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Grade
            <select
              className={fieldClass}
              value={gradeLevel}
              disabled={loadingFilters}
              onChange={(event) => {
                const nextGrade = event.target.value;
                setGradeLevel(nextGrade);
                setStreamId(streams.find((stream) => stream.grade_level === nextGrade)?.id ?? '');
              }}
            >
              <option value="">Select grade</option>
              {gradeLevels.map((grade) => <option key={grade} value={grade}>{grade}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Stream
            <select
              className={fieldClass}
              value={streamId}
              disabled={loadingFilters || !gradeStreams.length}
              onChange={(event) => setStreamId(event.target.value)}
            >
              <option value="">Select stream</option>
              {gradeStreams.map((stream) => <option key={stream.id} value={stream.id}>{stream.stream_name}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Exam / Assessment
            <select className={fieldClass} value={examType} onChange={(event) => setExamType(event.target.value)}>
              {examTypes.map((type) => <option key={type} value={type}>{type.replaceAll('_', ' ')}</option>)}
            </select>
          </label>
        </div>
        {selectedStream && <p className="mt-4 text-sm font-semibold text-slate-700">{selectedStream.grade_level} · {selectedStream.stream_name} · {examType.replaceAll('_', ' ')}</p>}
      </section>

      <section className="broadsheet-controls mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Class Mean Score', value: formatScore(summary.classMean) },
          { label: 'Highest Mean Score', value: formatScore(summary.highest) },
          { label: 'Lowest Mean Score', value: formatScore(summary.lowest) },
          { label: 'CBC Level Distribution', value: `EE ${summary.distribution.EE} · ME ${summary.distribution.ME} · AE ${summary.distribution.AE} · BE ${summary.distribution.BE}` },
        ].map((stat) => (
          <article key={stat.label} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{stat.label}</p>
            <p className="mt-2 text-xl font-bold text-[#0F172A]">{stat.value}</p>
          </article>
        ))}
      </section>

      <section className="mt-5 overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="broadsheet-controls flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
          <div>
            <h2 className="font-bold text-[#0F172A]">Learner results</h2>
            <p className="mt-1 text-xs text-slate-500">{rows.length} learner(s) · CBC level based on each learner’s mean.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={exportBroadsheet} disabled={!rows.length || loadingMarks} className="inline-flex items-center gap-2 rounded-lg border border-[#065F46] px-3 py-2 text-sm font-semibold text-[#065F46] disabled:opacity-50">
              <Download size={16} /> Export Broadsheet (CSV)
            </button>
            <button type="button" onClick={exportKnecCba} disabled={!rows.length || loadingMarks} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">
              <Download size={16} /> KNEC CBA Export (CSV)
            </button>
            <button type="button" onClick={() => window.print()} disabled={!rows.length || loadingMarks} className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {loadingMarks ? <LoaderCircle size={16} className="animate-spin" /> : <Printer size={16} />}
              Print Broadsheet (PDF)
            </button>
          </div>
        </div>
        {loadingMarks ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm text-slate-500"><LoaderCircle size={18} className="animate-spin" /> Loading marks…</div>
        ) : !termId || !streamId ? (
          <p className="p-10 text-center text-sm text-slate-500">Choose a term, grade and stream.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="broadsheet-table min-w-full border-collapse text-left text-xs">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th className="whitespace-nowrap border border-slate-300 px-2 py-2">Admission No.</th>
                  <th className="whitespace-nowrap border border-slate-300 px-2 py-2">UPI / NEMIS</th>
                  <th className="min-w-40 border border-slate-300 px-2 py-2">Learner Name</th>
                  {subjects.map((subject) => <th key={subject.code} className="min-w-20 border border-slate-300 px-2 py-2">{subject.name}</th>)}
                  <th className="whitespace-nowrap border border-slate-300 px-2 py-2">Total Marks</th>
                  <th className="whitespace-nowrap border border-slate-300 px-2 py-2">Mean Score (%)</th>
                  <th className="whitespace-nowrap border border-slate-300 px-2 py-2">CBC Level</th>
                  <th className="whitespace-nowrap border border-slate-300 px-2 py-2">Stream Rank</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="odd:bg-white even:bg-slate-50">
                    <td className="whitespace-nowrap border border-slate-300 px-2 py-2">{row.admission_number}</td>
                    <td className="whitespace-nowrap border border-slate-300 px-2 py-2">{row.nemis_upi ?? '—'}</td>
                    <td className="whitespace-nowrap border border-slate-300 px-2 py-2 font-medium">{row.first_name} {row.last_name}</td>
                    {subjects.map((subject) => <td key={subject.code} className="border border-slate-300 px-2 py-2 text-center">{row.scores.get(subject.code) ?? '—'}</td>)}
                    <td className="border border-slate-300 px-2 py-2 text-center">{row.total === null ? '—' : row.total.toFixed(2)}</td>
                    <td className="border border-slate-300 px-2 py-2 text-center">{row.mean === null ? '—' : row.mean.toFixed(2)}</td>
                    <td className="border border-slate-300 px-2 py-2 text-center font-bold">{row.level ?? '—'}</td>
                    <td className="border border-slate-300 px-2 py-2 text-center">{row.rank ?? '—'}</td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={subjects.length + 7} className="border border-slate-300 px-4 py-10 text-center text-slate-500">No active learners or assessment marks found.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <style jsx global>{`
        @media print {
          @page { size: A4 landscape; margin: 8mm; }
          body { background: white !important; }
          aside, nav, .broadsheet-controls { display: none !important; }
          main { padding: 0 !important; }
          .broadsheet-table { width: 100% !important; font-size: 8pt !important; }
          .broadsheet-table th, .broadsheet-table td { padding: 3px !important; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>
    </div>
  );
}
