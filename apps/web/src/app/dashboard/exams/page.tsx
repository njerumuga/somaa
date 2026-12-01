'use client';

import Link from 'next/link';
import { LoaderCircle, Save } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { scoreToCBCLevel, subjectCodeFromName } from '@somaa/shared';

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
}

interface Assessment {
  learner_id: string;
  subject_code: string;
  subject_name: string;
  raw_score: number | null;
  cbc_level: string | null;
  teacher_remarks: string | null;
}

interface DraftMark {
  score?: string;
  teacherRemarks?: string;
}

const fieldClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

export default function ExamsPage() {
  const [terms, setTerms] = useState<Term[]>([]);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [termId, setTermId] = useState('');
  const [streamId, setStreamId] = useState('');
  const [subjectName, setSubjectName] = useState('');
  const [learners, setLearners] = useState<Learner[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [draftMarks, setDraftMarks] = useState<Record<string, DraftMark>>({});
  const [loadingFilters, setLoadingFilters] = useState(true);
  const [loadingMarks, setLoadingMarks] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/dashboard/exams')
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load assessment filters.');
        if (!active) return;
        setTerms(result.terms);
        setStreams(result.streams);
        const activeTerm = result.terms.find((term: Term) => term.is_current) ?? result.terms[0];
        if (activeTerm) setTermId(activeTerm.id);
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
      setDraftMarks({});
      return;
    }

    let active = true;
    setLoadingMarks(true);
    setError('');
    fetch(`/api/dashboard/exams?termId=${encodeURIComponent(termId)}&streamId=${encodeURIComponent(streamId)}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load this stream.');
        if (active) {
          setLearners(result.learners);
          setAssessments(result.assessments);
          setDraftMarks({});
        }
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
  }, [termId, streamId]);

  const subjects = useMemo(() => {
    const distinct = new Map<string, string>();
    for (const assessment of assessments) {
      distinct.set(assessment.subject_code, assessment.subject_name);
    }
    return [...distinct.entries()].map(([code, name]) => ({ code, name }));
  }, [assessments]);

  const matchingSubject = subjects.find(
    (subject) => subject.name.toLowerCase() === subjectName.trim().toLowerCase(),
  );
  const subjectCode = matchingSubject?.code ?? subjectCodeFromName(subjectName);
  const selectedAssessments = assessments.filter(
    (assessment) => assessment.subject_code === subjectCode,
  );

  function updateDraft(learnerId: string, value: DraftMark) {
    setDraftMarks((current) => ({
      ...current,
      [learnerId]: { ...current[learnerId], ...value },
    }));
    setNotice('');
  }

  async function saveMarks() {
    if (!termId || !streamId || !subjectName.trim()) {
      setError('Choose a term and stream, then enter a subject.');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const marks = learners.map((learner) => {
        const draft = draftMarks[learner.id];
        const saved = selectedAssessments.find((assessment) => assessment.learner_id === learner.id);
        const scoreText = draft?.score ?? (saved?.raw_score === null || !saved ? '' : String(saved.raw_score));
        return {
          learnerId: learner.id,
          score: scoreText.trim() === '' ? null : Number(scoreText),
          teacherRemarks: draft?.teacherRemarks ?? saved?.teacher_remarks ?? '',
        };
      });

      if (marks.some((mark) => mark.score !== null && !Number.isFinite(mark.score))) {
        throw new Error('Marks must be valid numbers from 0 to 100.');
      }

      const response = await fetch('/api/dashboard/exams', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ termId, streamId, subjectName: subjectName.trim(), marks }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save marks.');
      setNotice(`${result.saved} learner mark${result.saved === 1 ? '' : 's'} saved.`);
      setDraftMarks({});

      const refresh = await fetch(
        `/api/dashboard/exams?termId=${encodeURIComponent(termId)}&streamId=${encodeURIComponent(streamId)}`,
      );
      const refreshed = await refresh.json();
      if (!refresh.ok) throw new Error(refreshed.error || 'Marks saved but could not refresh the grid.');
      setAssessments(refreshed.assessments);
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save marks.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-[#D97706]">ASSESSMENT</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Exams &amp; CBC</h1>
          <p className="mt-2 text-sm text-slate-600">
            Enter numerical marks and track Kenyan CBC performance levels.
          </p>
        </div>
        <Link
          href="/dashboard/exams/report-cards"
          className="inline-flex items-center justify-center rounded-lg border border-[#065F46] px-4 py-2.5 text-sm font-semibold text-[#065F46] hover:bg-emerald-50"
        >
          Report Cards
        </Link>
      </div>

      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <section className="mt-7 rounded-xl border border-slate-200 bg-white p-5">
        <div className="grid gap-4 md:grid-cols-3">
          <label className="text-sm font-medium text-slate-700">
            Active term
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
            Subject
            <input
              className={fieldClass}
              list="assessment-subjects"
              placeholder="e.g. Mathematics"
              maxLength={120}
              value={subjectName}
              onChange={(event) => {
                setSubjectName(event.target.value);
                setDraftMarks({});
                setNotice('');
              }}
            />
            <datalist id="assessment-subjects">
              {subjects.map((subject) => <option key={subject.code} value={subject.name} />)}
            </datalist>
          </label>
        </div>
      </section>

      <section className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-bold text-[#0F172A]">Marks grid</h2>
            <p className="mt-1 text-sm text-slate-500">
              Enter scores from 0–100. CBC levels are calculated automatically.
            </p>
          </div>
          <button
            onClick={saveMarks}
            disabled={saving || loadingMarks || !learners.length || !subjectCode}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {saving ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}
            {saving ? 'Saving marks…' : 'Save marks'}
          </button>
        </div>

        {loadingMarks ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm text-slate-500">
            <LoaderCircle size={18} className="animate-spin" /> Loading marks…
          </div>
        ) : !termId || !streamId ? (
          <p className="p-10 text-center text-sm text-slate-500">Choose a term and stream to load the marks grid.</p>
        ) : !learners.length ? (
          <p className="p-10 text-center text-sm text-slate-500">This stream has no active learners yet.</p>
        ) : !subjectName.trim() ? (
          <p className="p-10 text-center text-sm text-slate-500">Enter a subject to begin recording marks.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-5 py-3">Admission no.</th>
                  <th scope="col" className="px-5 py-3">Learner</th>
                  <th scope="col" className="w-36 px-5 py-3">Score / 100</th>
                  <th scope="col" className="w-28 px-5 py-3">CBC level</th>
                  <th scope="col" className="min-w-64 px-5 py-3">Teacher remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {learners.map((learner) => {
                  const saved = selectedAssessments.find((assessment) => assessment.learner_id === learner.id);
                  const draft = draftMarks[learner.id];
                  const scoreText = draft?.score ?? (saved?.raw_score === null || !saved ? '' : String(saved.raw_score));
                  const numericScore = scoreText === '' ? null : Number(scoreText);
                  const cbcLevel =
                    numericScore !== null && Number.isFinite(numericScore) && numericScore >= 0 && numericScore <= 100
                      ? scoreToCBCLevel(numericScore)
                      : '—';

                  return (
                    <tr key={learner.id}>
                      <td className="whitespace-nowrap px-5 py-3 font-medium text-slate-800">{learner.admission_number}</td>
                      <td className="whitespace-nowrap px-5 py-3 text-slate-700">{learner.first_name} {learner.last_name}</td>
                      <td className="px-5 py-2">
                        <input
                          aria-label={`Score for ${learner.first_name} ${learner.last_name}`}
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          className="w-28 rounded-md border border-slate-300 px-2.5 py-2 outline-none focus:border-[#065F46]"
                          value={scoreText}
                          onChange={(event) => updateDraft(learner.id, { score: event.target.value })}
                        />
                      </td>
                      <td className="px-5 py-3">
                        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-[#065F46]">{cbcLevel}</span>
                      </td>
                      <td className="px-5 py-2">
                        <input
                          aria-label={`Teacher remarks for ${learner.first_name} ${learner.last_name}`}
                          className="w-full min-w-56 rounded-md border border-slate-300 px-2.5 py-2 outline-none focus:border-[#065F46]"
                          maxLength={1000}
                          value={draft?.teacherRemarks ?? saved?.teacher_remarks ?? ''}
                          onChange={(event) => updateDraft(learner.id, { teacherRemarks: event.target.value })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="mt-4 text-xs text-slate-500">
        Rubric: EE (80–100), ME (60–79), AE (40–59), BE (0–39). Stream rankings are calculated from available numerical marks.
      </p>
    </div>
  );
}
