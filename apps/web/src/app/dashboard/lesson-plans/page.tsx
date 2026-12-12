'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Download, FilePlus2, LoaderCircle, Pencil, Printer, Save, Copy, Trash2, CheckCircle2 } from 'lucide-react';

type Term = 'Term 1' | 'Term 2' | 'Term 3';
type Tab = 'lessons' | 'schemes' | 'records';

interface LessonForm {
  grade_level: string;
  subject: string;
  term: Term;
  week_number: number;
  lesson_number: number;
  strand: string;
  sub_strand: string;
  specific_learning_outcomes: string;
  key_inquiry_questions: string;
  core_competencies: string;
  values: string;
  learning_resources: string;
  introduction_activities: string;
  lesson_development: string;
  conclusion_activities: string;
  reflection: string;
}

interface LessonPlan extends LessonForm {
  id: string;
  teacher_user_id: string;
  created_at: string;
  updated_at: string;
}

interface SchemeEntry {
  week: number;
  lesson: number;
  strand: string;
  sub_strand: string;
  outcomes: string;
  learning_experiences: string;
  resources: string;
  assessment_methods: string;
  reflection: string;
}

interface SchemeForm {
  grade_level: string;
  subject: string;
  term: Term;
  year: number;
  entries: SchemeEntry[];
}

interface Scheme extends SchemeForm {
  id: string;
  teacher_user_id: string;
  created_at: string;
  updated_at: string;
}

interface RecordForm {
  grade_level: string;
  subject: string;
  term: Term;
  week_number: number;
  work_covered: string;
  remarks: string;
}

interface WorkRecord extends RecordForm {
  id: string;
  teacher_user_id: string;
  head_teacher_signed_by: string | null;
  signed_at: string | null;
  created_at: string;
}

interface WorkspaceData {
  role: 'teacher' | 'admin' | 'principal' | null;
  lessonPlans: LessonPlan[];
  schemes: Scheme[];
  records: WorkRecord[];
}

type PrintDocument =
  | { kind: 'lesson'; lesson: LessonPlan }
  | { kind: 'scheme'; scheme: Scheme }
  | { kind: 'records'; records: WorkRecord[] };

const terms: Term[] = ['Term 1', 'Term 2', 'Term 3'];
const fieldClass = 'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';
const textAreaClass = `${fieldClass} min-h-24 resize-y`;
const emptyLesson: LessonForm = {
  grade_level: '',
  subject: '',
  term: 'Term 1',
  week_number: 1,
  lesson_number: 1,
  strand: '',
  sub_strand: '',
  specific_learning_outcomes: '',
  key_inquiry_questions: '',
  core_competencies: '',
  values: '',
  learning_resources: '',
  introduction_activities: '',
  lesson_development: '',
  conclusion_activities: '',
  reflection: '',
};
const emptyRecord: RecordForm = {
  grade_level: '',
  subject: '',
  term: 'Term 1',
  week_number: 1,
  work_covered: '',
  remarks: '',
};

function emptySchemeEntries(): SchemeEntry[] {
  return Array.from({ length: 13 }, (_, index) => ({
    week: index + 1,
    lesson: 1,
    strand: '',
    sub_strand: '',
    outcomes: '',
    learning_experiences: '',
    resources: '',
    assessment_methods: '',
    reflection: '',
  }));
}

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replaceAll('"', '""')}"`;
}

function downloadCsv(filename: string, rows: Array<Array<string | number | null | undefined>>) {
  const content = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character);
}

function downloadWord(lesson: LessonPlan) {
  const rows: Array<[string, string]> = [
    ['Grade / Level', lesson.grade_level],
    ['Learning Area', lesson.subject],
    ['Term / Week / Lesson', `${lesson.term} / Week ${lesson.week_number} / Lesson ${lesson.lesson_number}`],
    ['Strand', lesson.strand],
    ['Sub-strand', lesson.sub_strand],
    ['Specific Learning Outcomes', lesson.specific_learning_outcomes],
    ['Key Inquiry Questions', lesson.key_inquiry_questions],
    ['Core Competencies', lesson.core_competencies],
    ['Pertinent and Contemporary Issues / Values', lesson.values],
    ['Learning Resources', lesson.learning_resources],
    ['Introduction Activities', lesson.introduction_activities],
    ['Lesson Development', lesson.lesson_development],
    ['Conclusion Activities', lesson.conclusion_activities],
    ['Reflection / TPAD Notes', lesson.reflection],
  ];
  const htmlRows = rows.map(([label, text]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(text).replace(/\n/g, '<br>')}</td></tr>`).join('');
  const html = `<html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;color:#0f172a}h1{text-align:center;color:#065f46}p{text-align:center}table{border-collapse:collapse;width:100%}th,td{border:1px solid #94a3b8;padding:8px;vertical-align:top}th{width:26%;text-align:left;background:#f1f5f9}</style></head><body><h1>CBC LESSON PLAN</h1><p>KICD / TPAD Teaching Record</p><table>${htmlRows}</table></body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'application/msword;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `lesson-plan-${lesson.grade_level}-${lesson.subject}-week-${lesson.week_number}.doc`.replace(/[^a-zA-Z0-9._-]/g, '-');
  link.click();
  URL.revokeObjectURL(url);
}

function matchesFilter(record: { grade_level: string; subject: string; term: string }, grade: string, subject: string, term: string, search: string) {
  const query = search.trim().toLowerCase();
  return (!grade || record.grade_level === grade)
    && (!subject || record.subject.toLowerCase().includes(subject.toLowerCase()))
    && (!term || record.term === term)
    && (!query || `${record.grade_level} ${record.subject} ${record.term}`.toLowerCase().includes(query));
}

export default function LessonPlansPage() {
  const [data, setData] = useState<WorkspaceData>({ role: null, lessonPlans: [], schemes: [], records: [] });
  const [tab, setTab] = useState<Tab>('lessons');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [gradeFilter, setGradeFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [termFilter, setTermFilter] = useState('');
  const [search, setSearch] = useState('');
  const [lessonForm, setLessonForm] = useState<LessonForm>(emptyLesson);
  const [lessonId, setLessonId] = useState('');
  const [schemeForm, setSchemeForm] = useState<SchemeForm>({
    grade_level: '',
    subject: '',
    term: 'Term 1',
    year: new Date().getFullYear(),
    entries: emptySchemeEntries(),
  });
  const [schemeId, setSchemeId] = useState('');
  const [recordForm, setRecordForm] = useState<RecordForm>(emptyRecord);
  const [recordId, setRecordId] = useState('');
  const [printDocument, setPrintDocument] = useState<PrintDocument | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/dashboard/lesson-plans', { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load teaching records.');
      setData(result);
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load teaching records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const gradeOptions = useMemo(() => [...new Set([
    ...data.lessonPlans.map((plan) => plan.grade_level),
    ...data.schemes.map((scheme) => scheme.grade_level),
    ...data.records.map((record) => record.grade_level),
  ])].sort(), [data]);
  const filteredLessons = data.lessonPlans.filter((plan) => matchesFilter(plan, gradeFilter, subjectFilter, termFilter, search));
  const filteredSchemes = data.schemes.filter((scheme) => matchesFilter(scheme, gradeFilter, subjectFilter, termFilter, search));
  const filteredRecords = data.records
    .filter((record) => matchesFilter(record, gradeFilter, subjectFilter, termFilter, search))
    .sort((left, right) =>
      left.grade_level.localeCompare(right.grade_level)
      || left.subject.localeCompare(right.subject)
      || left.term.localeCompare(right.term)
      || left.week_number - right.week_number,
    );
  const isTeacher = data.role === 'teacher' || data.role === 'admin' || data.role === 'principal';
  const isAdministrator = data.role === 'admin' || data.role === 'principal';

  async function submitRecord(type: 'lesson_plan' | 'scheme' | 'record', id: string, fields: object) {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/lesson-plans', {
        method: id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, ...(id ? { id } : {}), ...fields }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save this teaching record.');
      setNotice(id ? 'Teaching record updated.' : 'Teaching record saved.');
      if (type === 'lesson_plan') {
        setLessonForm(emptyLesson);
        setLessonId('');
      } else if (type === 'scheme') {
        setSchemeForm({ grade_level: '', subject: '', term: 'Term 1', year: new Date().getFullYear(), entries: emptySchemeEntries() });
        setSchemeId('');
      } else {
        setRecordForm(emptyRecord);
        setRecordId('');
      }
      await loadData();
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save this teaching record.');
    } finally {
      setSaving(false);
    }
  }

  async function deleteRecord(type: 'lesson_plan' | 'scheme' | 'record', id: string) {
    if (!window.confirm('Delete this teaching record? This cannot be undone.')) return;
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/lesson-plans', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not delete this record.');
      setNotice('Teaching record deleted.');
      await loadData();
    } catch (deleteError: unknown) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete this record.');
    }
  }

  async function signOff(record: WorkRecord) {
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/lesson-plans', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sign_off', id: record.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not sign off this record.');
      setNotice('Record of work verified and signed.');
      await loadData();
    } catch (signError: unknown) {
      setError(signError instanceof Error ? signError.message : 'Could not sign off this record.');
    }
  }

  function print(document: PrintDocument) {
    setPrintDocument(document);
    window.setTimeout(() => window.print(), 150);
  }

  function exportLessonCsv(lesson: LessonPlan) {
    downloadCsv(`lesson-plan-${lesson.week_number}.csv`, [
      ['Grade', 'Subject', 'Term', 'Week', 'Lesson', 'Strand', 'Sub-strand', 'Specific Learning Outcomes', 'Key Inquiry Questions', 'Core Competencies', 'Values', 'Learning Resources', 'Introduction Activities', 'Lesson Development', 'Conclusion Activities', 'Reflection'],
      [lesson.grade_level, lesson.subject, lesson.term, lesson.week_number, lesson.lesson_number, lesson.strand, lesson.sub_strand, lesson.specific_learning_outcomes, lesson.key_inquiry_questions, lesson.core_competencies, lesson.values, lesson.learning_resources, lesson.introduction_activities, lesson.lesson_development, lesson.conclusion_activities, lesson.reflection],
    ]);
  }

  function exportSchemeCsv(scheme: Scheme) {
    downloadCsv(`scheme-${scheme.grade_level}-${scheme.subject}-${scheme.term}-${scheme.year}.csv`.replace(/[^a-zA-Z0-9._-]/g, '-'), [
      ['Grade', 'Subject', 'Term', 'Year', 'Week', 'Lesson', 'Strand', 'Sub-strand', 'Outcomes', 'Learning Experiences', 'Resources', 'Assessment Methods', 'Reflection'],
      ...scheme.entries.map((entry) => [scheme.grade_level, scheme.subject, scheme.term, scheme.year, entry.week, entry.lesson, entry.strand, entry.sub_strand, entry.outcomes, entry.learning_experiences, entry.resources, entry.assessment_methods, entry.reflection]),
    ]);
  }

  function exportRecordsCsv(records: WorkRecord[]) {
    downloadCsv('record-of-work-covered.csv', [
      ['Grade', 'Subject', 'Term', 'Week', 'Work Covered', 'Remarks', 'Signed By', 'Signed At'],
      ...records.map((record) => [record.grade_level, record.subject, record.term, record.week_number, record.work_covered, record.remarks, record.head_teacher_signed_by ?? '', record.signed_at ?? '']),
    ]);
  }

  function editLesson(plan: LessonPlan) {
    setLessonId(plan.id);
    setLessonForm({
      grade_level: plan.grade_level,
      subject: plan.subject,
      term: plan.term,
      week_number: plan.week_number,
      lesson_number: plan.lesson_number,
      strand: plan.strand,
      sub_strand: plan.sub_strand,
      specific_learning_outcomes: plan.specific_learning_outcomes,
      key_inquiry_questions: plan.key_inquiry_questions ?? '',
      core_competencies: plan.core_competencies ?? '',
      values: plan.values ?? '',
      learning_resources: plan.learning_resources ?? '',
      introduction_activities: plan.introduction_activities ?? '',
      lesson_development: plan.lesson_development ?? '',
      conclusion_activities: plan.conclusion_activities ?? '',
      reflection: plan.reflection ?? '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function duplicateLesson(plan: LessonPlan) {
    setLessonId('');
    setLessonForm({
      grade_level: plan.grade_level,
      subject: plan.subject,
      term: plan.term,
      week_number: plan.week_number,
      lesson_number: plan.lesson_number,
      strand: plan.strand,
      sub_strand: plan.sub_strand,
      specific_learning_outcomes: plan.specific_learning_outcomes,
      key_inquiry_questions: plan.key_inquiry_questions,
      core_competencies: plan.core_competencies,
      values: plan.values,
      learning_resources: plan.learning_resources,
      introduction_activities: plan.introduction_activities,
      lesson_development: plan.lesson_development,
      conclusion_activities: plan.conclusion_activities,
      reflection: plan.reflection,
    });
    setNotice('Plan copied into the editor. Save it as a new lesson plan.');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function editScheme(scheme: Scheme) {
    const entries = emptySchemeEntries().map((entry) => {
      const saved = scheme.entries.find((candidate) => candidate.week === entry.week);
      return saved ? { ...entry, ...saved } : entry;
    });
    setSchemeId(scheme.id);
    setSchemeForm({
      grade_level: scheme.grade_level,
      subject: scheme.subject,
      term: scheme.term,
      year: scheme.year,
      entries,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function editRecord(record: WorkRecord) {
    setRecordId(record.id);
    setRecordForm({
      grade_level: record.grade_level,
      subject: record.subject,
      term: record.term,
      week_number: record.week_number,
      work_covered: record.work_covered,
      remarks: record.remarks,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'lessons', label: 'CBC Lesson Plans' },
    { id: 'schemes', label: 'Schemes of Work' },
    { id: 'records', label: 'Record of Work Covered' },
  ];

  return (
    <div className="mx-auto max-w-[1500px]">
      {!printDocument && (
        <>
          <header className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#D97706]">TEACHING RECORDS</p>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Lesson Plans &amp; Schemes</h1>
              <p className="mt-2 text-sm text-slate-600">KICD-aligned CBC planning, termly schemes, and weekly records of work.</p>
            </div>
            {isAdministrator && <span className="rounded-full bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">Full admin &amp; sign-off access</span>}
          </header>

          {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
          {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

          <div className="mt-6 flex gap-2 overflow-x-auto border-b border-slate-200">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`shrink-0 border-b-2 px-4 py-3 text-sm font-semibold ${tab === item.id ? 'border-[#065F46] text-[#065F46]' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <section className="mt-5 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-4">
            <label className="text-sm font-medium text-slate-700">Filter grade
              <select className={fieldClass} value={gradeFilter} onChange={(event) => setGradeFilter(event.target.value)}>
                <option value="">All grades</option>
                {gradeOptions.map((grade) => <option key={grade} value={grade}>{grade}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">Filter subject
              <input className={fieldClass} value={subjectFilter} onChange={(event) => setSubjectFilter(event.target.value)} placeholder="Any subject" />
            </label>
            <label className="text-sm font-medium text-slate-700">Filter term
              <select className={fieldClass} value={termFilter} onChange={(event) => setTermFilter(event.target.value)}>
                <option value="">All terms</option>
                {terms.map((term) => <option key={term} value={term}>{term}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium text-slate-700">Search
              <input className={fieldClass} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Grade, subject, or term" />
            </label>
          </section>

          {tab === 'lessons' && (
            <section className="mt-5 space-y-5">
              {isTeacher && (
                <form onSubmit={(event: FormEvent<HTMLFormElement>) => {
                  event.preventDefault();
                  void submitRecord('lesson_plan', lessonId, lessonForm);
                }} className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="font-bold text-[#0F172A]">{lessonId ? 'Edit CBC lesson plan' : 'Create CBC lesson plan'}</h2>
                      <p className="mt-1 text-xs text-slate-500">Aligned to CBC lesson preparation and TPAD reflection.</p>
                    </div>
                    <FilePlus2 size={20} className="text-[#065F46]" />
                  </div>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <label className="text-sm font-medium text-slate-700">Grade / Level<input required maxLength={80} className={fieldClass} value={lessonForm.grade_level} onChange={(event) => setLessonForm({ ...lessonForm, grade_level: event.target.value })} /></label>
                    <label className="text-sm font-medium text-slate-700">Learning Area / Subject<input required maxLength={120} className={fieldClass} value={lessonForm.subject} onChange={(event) => setLessonForm({ ...lessonForm, subject: event.target.value })} /></label>
                    <label className="text-sm font-medium text-slate-700">Term<select className={fieldClass} value={lessonForm.term} onChange={(event) => setLessonForm({ ...lessonForm, term: event.target.value as Term })}>{terms.map((term) => <option key={term}>{term}</option>)}</select></label>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="text-sm font-medium text-slate-700">Week<input required type="number" min={1} max={13} className={fieldClass} value={lessonForm.week_number} onChange={(event) => setLessonForm({ ...lessonForm, week_number: Number(event.target.value) })} /></label>
                      <label className="text-sm font-medium text-slate-700">Lesson<input required type="number" min={1} max={50} className={fieldClass} value={lessonForm.lesson_number} onChange={(event) => setLessonForm({ ...lessonForm, lesson_number: Number(event.target.value) })} /></label>
                    </div>
                    <label className="text-sm font-medium text-slate-700">Strand<input required maxLength={240} className={fieldClass} value={lessonForm.strand} onChange={(event) => setLessonForm({ ...lessonForm, strand: event.target.value })} /></label>
                    <label className="text-sm font-medium text-slate-700">Sub-strand<input required maxLength={240} className={fieldClass} value={lessonForm.sub_strand} onChange={(event) => setLessonForm({ ...lessonForm, sub_strand: event.target.value })} /></label>
                    <label className="text-sm font-medium text-slate-700 sm:col-span-2">Specific Learning Outcomes<textarea required maxLength={5000} className={textAreaClass} value={lessonForm.specific_learning_outcomes} onChange={(event) => setLessonForm({ ...lessonForm, specific_learning_outcomes: event.target.value })} placeholder="By the end of the lesson, the learner should be able to…" /></label>
                    <label className="text-sm font-medium text-slate-700">Key Inquiry Questions<textarea maxLength={3000} className={textAreaClass} value={lessonForm.key_inquiry_questions} onChange={(event) => setLessonForm({ ...lessonForm, key_inquiry_questions: event.target.value })} /></label>
                    <label className="text-sm font-medium text-slate-700">Core Competencies<textarea maxLength={3000} className={textAreaClass} value={lessonForm.core_competencies} onChange={(event) => setLessonForm({ ...lessonForm, core_competencies: event.target.value })} /></label>
                    <label className="text-sm font-medium text-slate-700">Values / PCIs<textarea maxLength={3000} className={textAreaClass} value={lessonForm.values} onChange={(event) => setLessonForm({ ...lessonForm, values: event.target.value })} /></label>
                    <label className="text-sm font-medium text-slate-700">Learning Resources<textarea maxLength={3000} className={textAreaClass} value={lessonForm.learning_resources} onChange={(event) => setLessonForm({ ...lessonForm, learning_resources: event.target.value })} /></label>
                    <label className="text-sm font-medium text-slate-700">Introduction Activities<textarea maxLength={5000} className={textAreaClass} value={lessonForm.introduction_activities} onChange={(event) => setLessonForm({ ...lessonForm, introduction_activities: event.target.value })} /></label>
                    <label className="text-sm font-medium text-slate-700 sm:col-span-2">Lesson Development<textarea maxLength={10000} className={`${textAreaClass} min-h-36`} value={lessonForm.lesson_development} onChange={(event) => setLessonForm({ ...lessonForm, lesson_development: event.target.value })} /></label>
                    <label className="text-sm font-medium text-slate-700">Conclusion Activities<textarea maxLength={5000} className={textAreaClass} value={lessonForm.conclusion_activities} onChange={(event) => setLessonForm({ ...lessonForm, conclusion_activities: event.target.value })} /></label>
                    <label className="text-sm font-medium text-slate-700">Reflection / TPAD Notes<textarea maxLength={5000} className={textAreaClass} value={lessonForm.reflection} onChange={(event) => setLessonForm({ ...lessonForm, reflection: event.target.value })} /></label>
                  </div>
                  <div className="mt-4 flex gap-2">
                    <button disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                      {saving ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}{lessonId ? 'Update Plan' : 'Save Lesson Plan'}
                    </button>
                    {lessonId && <button type="button" onClick={() => { setLessonId(''); setLessonForm(emptyLesson); }} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold">Cancel edit</button>}
                  </div>
                </form>
              )}

              <RecordsList title="Lesson plans" count={filteredLessons.length} loading={loading}>
                {filteredLessons.map((plan) => (
                  <article key={plan.id} className="rounded-lg border border-slate-200 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-slate-900">{plan.grade_level} · {plan.subject}</h3>
                        <p className="mt-1 text-sm text-slate-600">{plan.term} · Week {plan.week_number} · Lesson {plan.lesson_number} · {plan.strand} / {plan.sub_strand}</p>
                        <p className="mt-2 line-clamp-2 text-sm text-slate-500">{plan.specific_learning_outcomes}</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {isTeacher && <button type="button" onClick={() => editLesson(plan)} className="action-button"><Pencil size={14} /> Edit</button>}
                        {isTeacher && <button type="button" onClick={() => duplicateLesson(plan)} className="action-button"><Copy size={14} /> Duplicate</button>}
                        <button type="button" onClick={() => print({ kind: 'lesson', lesson: plan })} className="action-button"><Printer size={14} /> Print / Save PDF</button>
                        <button type="button" onClick={() => downloadWord(plan)} className="action-button"><Download size={14} /> Download .doc</button>
                        <button type="button" onClick={() => exportLessonCsv(plan)} className="action-button"><Download size={14} /> CSV</button>
                        {isTeacher && <button type="button" onClick={() => void deleteRecord('lesson_plan', plan.id)} aria-label="Delete lesson plan" className="action-button text-red-700"><Trash2 size={14} /></button>}
                      </div>
                    </div>
                  </article>
                ))}
              </RecordsList>
            </section>
          )}

          {tab === 'schemes' && (
            <section className="mt-5 space-y-5">
              {isTeacher && (
                <form onSubmit={(event: FormEvent<HTMLFormElement>) => {
                  event.preventDefault();
                  void submitRecord('scheme', schemeId, schemeForm);
                }} className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div><h2 className="font-bold text-[#0F172A]">{schemeId ? 'Edit Scheme of Work' : 'Create Termly Scheme of Work'}</h2><p className="mt-1 text-xs text-slate-500">Plan teaching and assessment across Weeks 1–13.</p></div>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => exportSchemeCsv({ ...schemeForm, id: 'draft', teacher_user_id: '', created_at: '', updated_at: '' })} className="action-button"><Download size={14} /> Export CSV</button>
                      <button type="button" onClick={() => print({ kind: 'scheme', scheme: { ...schemeForm, id: 'draft', teacher_user_id: '', created_at: '', updated_at: '' } })} className="action-button"><Printer size={14} /> Print / Save PDF</button>
                    </div>
                  </div>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <label className="text-sm font-medium text-slate-700">Grade / Level<input required maxLength={80} className={fieldClass} value={schemeForm.grade_level} onChange={(event) => setSchemeForm({ ...schemeForm, grade_level: event.target.value })} /></label>
                    <label className="text-sm font-medium text-slate-700">Subject<input required maxLength={120} className={fieldClass} value={schemeForm.subject} onChange={(event) => setSchemeForm({ ...schemeForm, subject: event.target.value })} /></label>
                    <label className="text-sm font-medium text-slate-700">Term<select className={fieldClass} value={schemeForm.term} onChange={(event) => setSchemeForm({ ...schemeForm, term: event.target.value as Term })}>{terms.map((term) => <option key={term}>{term}</option>)}</select></label>
                    <label className="text-sm font-medium text-slate-700">Year<input required type="number" min={2000} max={2200} className={fieldClass} value={schemeForm.year} onChange={(event) => setSchemeForm({ ...schemeForm, year: Number(event.target.value) })} /></label>
                  </div>
                  <div className="mt-4 overflow-x-auto">
                    <table className="min-w-[1300px] border-collapse text-left text-xs">
                      <thead className="bg-slate-100 text-slate-700"><tr>{['Week', 'Lesson', 'Strand', 'Sub-strand', 'Outcomes', 'Learning Experiences', 'Resources', 'Assessment Methods', 'Reflection'].map((heading) => <th key={heading} className="border border-slate-300 p-2">{heading}</th>)}</tr></thead>
                      <tbody>{schemeForm.entries.map((entry, index) => (
                        <tr key={entry.week}>
                          <td className="border border-slate-300 p-2 font-semibold">{entry.week}</td>
                          <td className="w-20 border border-slate-300 p-1"><input aria-label={`Week ${entry.week} lesson`} type="number" min={1} max={50} className="w-16 rounded border border-slate-300 p-1.5" value={entry.lesson} onChange={(event) => setSchemeForm((current) => ({ ...current, entries: current.entries.map((row, rowIndex) => rowIndex === index ? { ...row, lesson: Number(event.target.value) } : row) }))} /></td>
                          {(['strand', 'sub_strand', 'outcomes', 'learning_experiences', 'resources', 'assessment_methods', 'reflection'] as const).map((field) => <td key={field} className="w-48 border border-slate-300 p-1"><textarea aria-label={`Week ${entry.week} ${field.replaceAll('_', ' ')}`} className="min-h-16 w-44 rounded border border-slate-300 p-1.5" value={entry[field]} onChange={(event) => setSchemeForm((current) => ({ ...current, entries: current.entries.map((row, rowIndex) => rowIndex === index ? { ...row, [field]: event.target.value } : row) }))} /></td>)}
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                  <div className="mt-4 flex gap-2">
                    <button disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Save size={16} />{schemeId ? 'Update Scheme' : 'Save Scheme'}</button>
                    {schemeId && <button type="button" onClick={() => { setSchemeId(''); setSchemeForm({ grade_level: '', subject: '', term: 'Term 1', year: new Date().getFullYear(), entries: emptySchemeEntries() }); }} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold">Cancel edit</button>}
                  </div>
                </form>
              )}
              <RecordsList title="Saved schemes of work" count={filteredSchemes.length} loading={loading}>
                {filteredSchemes.map((scheme) => (
                  <article key={scheme.id} className="rounded-lg border border-slate-200 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><h3 className="font-semibold text-slate-900">{scheme.grade_level} · {scheme.subject}</h3><p className="mt-1 text-sm text-slate-600">{scheme.term} {scheme.year} · {scheme.entries.length} planned week(s)</p></div>
                      <div className="flex flex-wrap gap-2">
                        {isTeacher && <button type="button" onClick={() => editScheme(scheme)} className="action-button"><Pencil size={14} /> Edit</button>}
                        <button type="button" onClick={() => print({ kind: 'scheme', scheme })} className="action-button"><Printer size={14} /> Print / Save PDF</button>
                        <button type="button" onClick={() => exportSchemeCsv(scheme)} className="action-button"><Download size={14} /> CSV</button>
                        {isTeacher && <button type="button" onClick={() => void deleteRecord('scheme', scheme.id)} aria-label="Delete scheme" className="action-button text-red-700"><Trash2 size={14} /></button>}
                      </div>
                    </div>
                  </article>
                ))}
              </RecordsList>
            </section>
          )}

          {tab === 'records' && (
            <section className="mt-5 space-y-5">
              {isTeacher && (
                <form onSubmit={(event: FormEvent<HTMLFormElement>) => {
                  event.preventDefault();
                  void submitRecord('record', recordId, recordForm);
                }} className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold text-[#0F172A]">{recordId ? 'Edit weekly record' : 'Record Work Covered'}</h2><p className="mt-1 text-xs text-slate-500">Keep a week-by-week teaching record for term-end review and sign-off.</p></div>
                    <div className="flex gap-2"><button type="button" onClick={() => exportRecordsCsv(filteredRecords)} className="action-button"><Download size={14} /> Export CSV</button><button type="button" onClick={() => print({ kind: 'records', records: filteredRecords })} className="action-button"><Printer size={14} /> Print term record</button></div>
                  </div>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <label className="text-sm font-medium text-slate-700">Grade / Level<input required maxLength={80} className={fieldClass} value={recordForm.grade_level} onChange={(event) => setRecordForm({ ...recordForm, grade_level: event.target.value })} /></label>
                    <label className="text-sm font-medium text-slate-700">Subject<input required maxLength={120} className={fieldClass} value={recordForm.subject} onChange={(event) => setRecordForm({ ...recordForm, subject: event.target.value })} /></label>
                    <label className="text-sm font-medium text-slate-700">Term<select className={fieldClass} value={recordForm.term} onChange={(event) => setRecordForm({ ...recordForm, term: event.target.value as Term })}>{terms.map((term) => <option key={term}>{term}</option>)}</select></label>
                    <label className="text-sm font-medium text-slate-700">Week<input required type="number" min={1} max={13} className={fieldClass} value={recordForm.week_number} onChange={(event) => setRecordForm({ ...recordForm, week_number: Number(event.target.value) })} /></label>
                    <label className="text-sm font-medium text-slate-700 sm:col-span-2">Work covered<textarea required maxLength={5000} className={textAreaClass} value={recordForm.work_covered} onChange={(event) => setRecordForm({ ...recordForm, work_covered: event.target.value })} placeholder="Strands, sub-strands, outcomes, and activities completed" /></label>
                    <label className="text-sm font-medium text-slate-700 sm:col-span-2">Remarks<textarea maxLength={3000} className={textAreaClass} value={recordForm.remarks} onChange={(event) => setRecordForm({ ...recordForm, remarks: event.target.value })} /></label>
                  </div>
                  <div className="mt-4 flex gap-2"><button disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Save size={16} />{recordId ? 'Update Record' : 'Save Weekly Record'}</button>{recordId && <button type="button" onClick={() => { setRecordId(''); setRecordForm(emptyRecord); }} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold">Cancel edit</button>}</div>
                </form>
              )}
              <div className="flex justify-end"><button type="button" onClick={() => exportRecordsCsv(filteredRecords)} className="action-button"><Download size={14} /> Export term record CSV</button></div>
              <RecordsList title="Weekly records of work" count={filteredRecords.length} loading={loading}>
                {filteredRecords.map((record) => (
                  <article key={record.id} className="rounded-lg border border-slate-200 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><h3 className="font-semibold text-slate-900">{record.grade_level} · {record.subject} · {record.term} · Week {record.week_number}</h3><p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{record.work_covered}</p>{record.remarks && <p className="mt-2 text-sm text-slate-500">Remarks: {record.remarks}</p>}
                        {record.signed_at ? <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700"><CheckCircle2 size={14} /> Verified {new Date(record.signed_at).toLocaleDateString()}</p> : <p className="mt-3 text-xs text-amber-700">Awaiting principal / deputy sign-off</p>}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {isTeacher && !record.signed_at && <button type="button" onClick={() => editRecord(record)} className="action-button"><Pencil size={14} /> Edit</button>}
                        {isTeacher && !record.signed_at && <button type="button" onClick={() => void deleteRecord('record', record.id)} className="action-button text-red-700"><Trash2 size={14} /> Delete</button>}
                        {isAdministrator && !record.signed_at && <button type="button" onClick={() => void signOff(record)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#065F46] px-3 py-2 text-xs font-semibold text-white"><CheckCircle2 size={14} /> Verify / Sign Off</button>}
                        {isAdministrator && record.signed_at && <span className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">Signed off</span>}
                      </div>
                    </div>
                  </article>
                ))}
              </RecordsList>
            </section>
          )}
        </>
      )}

      {printDocument && (
        <article className="print-document mx-auto max-w-6xl bg-white p-6 text-slate-900">
          {printDocument.kind === 'lesson' && <PrintLesson lesson={printDocument.lesson} />}
          {printDocument.kind === 'scheme' && <PrintScheme scheme={printDocument.scheme} />}
          {printDocument.kind === 'records' && <PrintRecords records={printDocument.records} />}
          <button type="button" className="no-print mt-5 rounded-lg border border-slate-300 px-4 py-2 text-sm" onClick={() => setPrintDocument(null)}>Close print view</button>
        </article>
      )}
      <style jsx global>{`
        .action-button { display: inline-flex; align-items: center; gap: 6px; border: 1px solid #cbd5e1; border-radius: 8px; padding: 7px 10px; font-size: 12px; font-weight: 600; color: #334155; }
        .action-button:hover { background: #f8fafc; }
        @media print {
          @page { size: A4 landscape; margin: 12mm; }
          body { background: white !important; }
          body * { visibility: hidden !important; }
          .print-document, .print-document * { visibility: visible !important; }
          .print-document { display: block !important; position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; max-width: none !important; padding: 0 !important; }
          aside, nav, .no-print { display: none !important; }
          .print-table { width: 100%; border-collapse: collapse; font-size: 9pt; }
          .print-table th, .print-table td { border: 1px solid #64748b; padding: 5px; text-align: left; vertical-align: top; }
          .print-heading { border-bottom: 2px solid #065f46; margin-bottom: 14px; padding-bottom: 10px; text-align: center; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>
    </div>
  );
}

function RecordsList({ title, count, loading, children }: { title: string; count: number; loading: boolean; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-4 flex items-center justify-between"><h2 className="font-bold text-[#0F172A]">{title}</h2><span className="text-xs text-slate-500">{count} record(s)</span></div>
      {loading ? <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500"><LoaderCircle size={17} className="animate-spin" /> Loading records…</div> : count ? <div className="space-y-3">{children}</div> : <p className="py-8 text-center text-sm text-slate-500">No matching records yet.</p>}
    </section>
  );
}

function PrintHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return <header className="print-heading"><p className="text-xs font-bold uppercase tracking-[0.2em] text-[#D97706]">Somaa CBC Teaching Records</p><h1 className="mt-2 text-2xl font-bold text-[#065F46]">{title}</h1><p className="mt-1 text-sm text-slate-600">{subtitle}</p></header>;
}

function PrintLesson({ lesson }: { lesson: LessonPlan }) {
  const rows: Array<[string, string]> = [
    ['Grade / Level', lesson.grade_level],
    ['Learning Area', lesson.subject],
    ['Term / Week / Lesson', `${lesson.term} / Week ${lesson.week_number} / Lesson ${lesson.lesson_number}`],
    ['Strand', lesson.strand],
    ['Sub-strand', lesson.sub_strand],
    ['Specific Learning Outcomes', lesson.specific_learning_outcomes],
    ['Key Inquiry Questions', lesson.key_inquiry_questions],
    ['Core Competencies', lesson.core_competencies],
    ['Values / PCIs', lesson.values],
    ['Learning Resources', lesson.learning_resources],
    ['Introduction Activities', lesson.introduction_activities],
    ['Lesson Development', lesson.lesson_development],
    ['Conclusion Activities', lesson.conclusion_activities],
    ['Reflection / TPAD Notes', lesson.reflection],
  ];
  return <><PrintHeading title="CBC Lesson Plan" subtitle={`${lesson.grade_level} · ${lesson.subject} · ${lesson.term}`} /><table className="print-table"><tbody>{rows.map(([label, value]) => <tr key={label}><th className="w-1/4 bg-slate-100">{label}</th><td className="whitespace-pre-wrap">{value || '—'}</td></tr>)}</tbody></table><div className="mt-8 grid grid-cols-2 gap-12 text-center text-sm"><div><div className="h-8 border-b border-slate-500" />Teacher&apos;s signature / date</div><div><div className="h-8 border-b border-slate-500" />Head teacher&apos;s signature / date</div></div></>;
}

function PrintScheme({ scheme }: { scheme: Scheme }) {
  return <><PrintHeading title="Termly Scheme of Work" subtitle={`${scheme.grade_level} · ${scheme.subject} · ${scheme.term} ${scheme.year}`} /><table className="print-table"><thead><tr>{['Week', 'Lesson', 'Strand', 'Sub-strand', 'Outcomes', 'Learning Experiences', 'Resources', 'Assessment Methods', 'Reflection'].map((heading) => <th key={heading} className="bg-slate-100">{heading}</th>)}</tr></thead><tbody>{scheme.entries.map((entry) => <tr key={entry.week}><td>{entry.week}</td><td>{entry.lesson}</td><td>{entry.strand}</td><td>{entry.sub_strand}</td><td>{entry.outcomes}</td><td>{entry.learning_experiences}</td><td>{entry.resources}</td><td>{entry.assessment_methods}</td><td>{entry.reflection}</td></tr>)}</tbody></table><div className="mt-7 grid grid-cols-2 gap-12 text-center text-sm"><div><div className="h-8 border-b border-slate-500" />Teacher&apos;s signature / date</div><div><div className="h-8 border-b border-slate-500" />Head teacher&apos;s signature / date</div></div></>;
}

function PrintRecords({ records }: { records: WorkRecord[] }) {
  const first = records[0];
  return <><PrintHeading title="Record of Work Covered" subtitle={first ? `${first.grade_level} · ${first.subject} · ${first.term}` : 'Termly teaching record'} /><table className="print-table"><thead><tr>{['Week', 'Grade', 'Subject', 'Term', 'Work Covered', 'Remarks', 'Principal / Deputy Sign-off'].map((heading) => <th key={heading} className="bg-slate-100">{heading}</th>)}</tr></thead><tbody>{records.map((record) => <tr key={record.id}><td>{record.week_number}</td><td>{record.grade_level}</td><td>{record.subject}</td><td>{record.term}</td><td className="whitespace-pre-wrap">{record.work_covered}</td><td className="whitespace-pre-wrap">{record.remarks || '—'}</td><td>{record.signed_at ? `Verified ${new Date(record.signed_at).toLocaleDateString()}` : '__________________'}</td></tr>)}</tbody></table><div className="mt-8 grid grid-cols-2 gap-12 text-center text-sm"><div><div className="h-8 border-b border-slate-500" />Teacher&apos;s signature / date</div><div><div className="h-8 border-b border-slate-500" />Principal / Deputy signature / date</div></div></>;
}
