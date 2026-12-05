'use client';

import { useEffect, useState } from 'react';
import { BookOpenCheck, CalendarDays, Download, LoaderCircle, Printer } from 'lucide-react';

type PortalRole = 'parent' | 'student';

interface Question {
  number: number;
  prompt: string;
  marks: number;
  cognitive_level: string;
}

interface MarkingItem {
  question_number: number;
  expected_answer: string;
  rubric: { EE: string; ME: string; AE: string; BE: string };
}

interface AssessmentResource {
  id: string;
  assessment_type: 'exam' | 'quiz' | 'homework' | 'project';
  title: string;
  term: string;
  grade_level: string;
  subject: string;
  duration_minutes: number;
  total_marks: number;
  instructions: string;
  questions_json: { questions?: Question[] };
  release_marking_scheme: boolean;
  marking_scheme_json: { items?: MarkingItem[] } | null;
  due_date: string | null;
}

interface LearnerGroup {
  learnerId: string;
  learnerName: string;
  admissionNumber: string;
  grade: string;
  schoolName: string;
  assessments: AssessmentResource[];
}

interface PrintResource {
  group: LearnerGroup;
  assessment: AssessmentResource;
  showScheme: boolean;
}

export function AssessmentHub({ role, learnerId }: { role: PortalRole; learnerId?: string }) {
  const [groups, setGroups] = useState<LearnerGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [printResource, setPrintResource] = useState<PrintResource | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ role });
    if (learnerId) params.set('learnerId', learnerId);
    fetch(`/api/portal/assessments?${params.toString()}`, { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load homework and revision papers.');
        if (active) setGroups(result.groups);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load revision papers.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [learnerId, role]);

  function print(group: LearnerGroup, assessment: AssessmentResource, showScheme: boolean) {
    if (showScheme && (!assessment.release_marking_scheme || !assessment.marking_scheme_json)) return;
    setPrintResource({ group, assessment, showScheme });
    window.setTimeout(() => window.print(), 150);
  }

  return (
    <>
      {!printResource && (
        <section className="mt-5 space-y-4">
          <div className="flex items-center gap-2">
            <BookOpenCheck className="text-[#065F46]" size={21} />
            <div>
              <h2 className="text-xl font-bold text-[#0F172A]">Homework &amp; Revision Papers</h2>
              <p className="text-sm text-slate-500">Published class resources and revision papers.</p>
            </div>
          </div>
          {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
          {loading ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-10 text-sm text-slate-500">
              <LoaderCircle size={18} className="animate-spin" /> Loading revision papers…
            </div>
          ) : !groups.some((group) => group.assessments.length) ? (
            <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">No published homework or revision papers are available yet.</p>
          ) : groups.map((group) => group.assessments.length > 0 && (
            <section key={group.learnerId} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-4 border-b border-slate-100 pb-3">
                <h3 className="font-bold text-slate-900">{group.learnerName}</h3>
                <p className="mt-1 text-xs text-slate-500">{group.schoolName} · {group.grade} · Admission {group.admissionNumber}</p>
              </div>
              <div className="space-y-3">
                {group.assessments.map((assessment) => {
                  const overdue = assessment.due_date !== null && assessment.due_date < new Date().toISOString().slice(0, 10);
                  return (
                    <article key={assessment.id} className="flex flex-col justify-between gap-4 rounded-lg bg-slate-50 p-4 sm:flex-row sm:items-center">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-semibold text-slate-900">{assessment.title}</h4>
                          <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold capitalize text-emerald-800">{assessment.assessment_type}</span>
                          {assessment.due_date && <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${overdue ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}><CalendarDays size={12} />{overdue ? 'Past due' : 'Due'} {new Date(`${assessment.due_date}T00:00:00`).toLocaleDateString('en-KE')}</span>}
                        </div>
                        <p className="mt-1 text-sm text-slate-600">{assessment.subject} · {assessment.term} · {assessment.total_marks} marks · {assessment.duration_minutes} minutes</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => print(group, assessment, false)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#065F46] px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800">
                          <Printer size={14} /> Print / Download PDF
                        </button>
                        {assessment.release_marking_scheme && assessment.marking_scheme_json && (
                          <button type="button" onClick={() => print(group, assessment, true)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#065F46] px-3 py-2 text-xs font-semibold text-[#065F46] hover:bg-emerald-50">
                            <Download size={14} /> Released Marking Scheme
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </section>
      )}
      {printResource && (
        <article className="assessment-print-sheet mx-auto mt-5 max-w-4xl rounded-xl border border-slate-200 bg-white p-6 sm:p-10">
          <header className="mb-6 border-b-2 border-[#065F46] pb-5 text-center">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D97706]">{printResource.group.schoolName}</p>
            <h1 className="mt-2 text-2xl font-extrabold uppercase text-[#065F46]">{printResource.showScheme ? 'Teacher Marking Scheme' : 'Learner Question Paper'}</h1>
            <p className="mt-2 text-lg font-bold text-slate-900">{printResource.assessment.title}</p>
            <p className="mt-1 text-sm text-slate-600">{printResource.assessment.subject} · {printResource.assessment.grade_level ?? printResource.group.grade} · {printResource.assessment.term}</p>
            <p className="mt-1 text-sm text-slate-600">{printResource.assessment.total_marks} marks · {printResource.assessment.duration_minutes} minutes</p>
          </header>
          {!printResource.showScheme && (
            <div className="mb-6 grid grid-cols-2 gap-6 border-b border-slate-300 pb-4 text-sm">
              <p><strong>Name:</strong> ________________________________________</p>
              <p><strong>Admission No.:</strong> ______________________________</p>
            </div>
          )}
          {printResource.assessment.instructions && <p className="mb-5 whitespace-pre-wrap text-sm"><strong>Instructions:</strong> {printResource.assessment.instructions}</p>}
          {!printResource.showScheme ? (
            <ol className="space-y-5">
              {(printResource.assessment.questions_json.questions ?? []).map((question) => (
                <li key={question.number} className="break-inside-avoid">
                  <div className="flex justify-between gap-4">
                    <p className="whitespace-pre-wrap text-sm"><strong>{question.number}.</strong> {question.prompt}</p>
                    <span className="shrink-0 text-sm font-semibold">({question.marks})</span>
                  </div>
                  <div className="mt-4 h-10 border-b border-dotted border-slate-300" />
                </li>
              ))}
            </ol>
          ) : (
            <div className="space-y-4">
              {(printResource.assessment.marking_scheme_json?.items ?? []).map((item) => (
                <section key={item.question_number} className="break-inside-avoid border-b border-slate-200 pb-4">
                  <h2 className="font-bold">Question {item.question_number}</h2>
                  <p className="mt-1 whitespace-pre-wrap text-sm"><strong>Expected answer:</strong> {item.expected_answer}</p>
                  <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                    {(['EE', 'ME', 'AE', 'BE'] as const).map((level) => <div key={level} className="rounded bg-slate-50 p-2"><dt className="font-bold">{level}</dt><dd>{item.rubric[level]}</dd></div>)}
                  </dl>
                </section>
              ))}
            </div>
          )}
          <button type="button" className="portal-print-controls mt-6 rounded-lg border border-slate-300 px-4 py-2 text-sm" onClick={() => setPrintResource(null)}>Close print view</button>
        </article>
      )}
      <style jsx global>{`
        @media print {
          @page { size: A4; margin: 14mm; }
          body { background: white !important; }
          body * { visibility: hidden !important; }
          .assessment-print-sheet, .assessment-print-sheet * { visibility: visible !important; }
          .assessment-print-sheet { position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; max-width: none !important; margin: 0 !important; padding: 0 !important; border: 0 !important; }
          .portal-print-controls { display: none !important; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>
    </>
  );
}
