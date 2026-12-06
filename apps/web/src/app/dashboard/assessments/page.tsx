'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BookOpenCheck, Check, Download, FilePlus2, LoaderCircle, Pencil, Printer, Save, Trash2 } from 'lucide-react';

type AssessmentType = 'exam' | 'quiz' | 'homework' | 'project';
type CognitiveLevel = 'recall' | 'application' | 'critical_thinking';
type Status = 'draft' | 'published';

interface Stream {
  id: string;
  grade_level: string;
  stream_name: string;
}

interface Question {
  number: number;
  prompt: string;
  marks: number;
  cognitive_level: CognitiveLevel;
}

interface MarkingItem {
  question_number: number;
  expected_answer: string;
  rubric: { EE: string; ME: string; AE: string; BE: string };
}

interface AssessmentForm {
  grade_level: string;
  stream_id: string;
  subject: string;
  term: string;
  assessment_type: AssessmentType;
  title: string;
  duration_minutes: number;
  total_marks: number;
  instructions: string;
  status: Status;
  release_marking_scheme: boolean;
  due_date: string;
}

interface Assessment extends AssessmentForm {
  id: string;
  teacher_user_id: string;
  stream_id: string | null;
  questions_json: { questions: Question[] };
  marking_scheme_json: { items: MarkingItem[] };
  created_at: string;
  updated_at: string;
}

interface School {
  name: string;
  logo_url: string | null;
}

const terms = ['Term 1', 'Term 2', 'Term 3'];
const types: AssessmentType[] = ['exam', 'quiz', 'homework', 'project'];
const inputClass = 'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';
const areaClass = `${inputClass} min-h-24 resize-y`;
const initialForm: AssessmentForm = {
  grade_level: '',
  stream_id: '',
  subject: '',
  term: 'Term 1',
  assessment_type: 'exam',
  title: '',
  duration_minutes: 60,
  total_marks: 10,
  instructions: '',
  status: 'draft',
  release_marking_scheme: false,
  due_date: '',
};

function blankQuestion(number: number): Question {
  return { number, prompt: '', marks: 1, cognitive_level: 'application' };
}

function blankMarkingItem(number: number): MarkingItem {
  return { question_number: number, expected_answer: '', rubric: { EE: '', ME: '', AE: '', BE: '' } };
}

function questionsFrom(value: unknown): Question[] {
  if (!value || typeof value !== 'object' || !('questions' in value) || !Array.isArray(value.questions)) return [];
  return value.questions.filter((question): question is Question =>
    Boolean(question)
    && typeof question === 'object'
    && typeof question.number === 'number'
    && typeof question.prompt === 'string'
    && typeof question.marks === 'number'
    && ['recall', 'application', 'critical_thinking'].includes(question.cognitive_level),
  );
}

function schemesFrom(value: unknown): MarkingItem[] {
  if (!value || typeof value !== 'object' || !('items' in value) || !Array.isArray(value.items)) return [];
  return value.items.filter((item): item is MarkingItem =>
    Boolean(item)
    && typeof item === 'object'
    && typeof item.question_number === 'number'
    && typeof item.expected_answer === 'string'
    && Boolean(item.rubric)
    && typeof item.rubric === 'object',
  );
}

export default function AssessmentsPage() {
  const [school, setSchool] = useState<School | null>(null);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [form, setForm] = useState<AssessmentForm>(initialForm);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [markingItems, setMarkingItems] = useState<MarkingItem[]>([]);
  const [editingId, setEditingId] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [strand, setStrand] = useState('');
  const [subStrand, setSubStrand] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishingId, setPublishingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [monthlyUsage, setMonthlyUsage] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [printPaper, setPrintPaper] = useState<{ assessment: Assessment; scheme: boolean } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [assessmentResponse, filterResponse] = await Promise.all([
        fetch('/api/dashboard/assessments', { cache: 'no-store' }),
        fetch('/api/dashboard/exams', { cache: 'no-store' }),
      ]);
      const [assessmentResult, filterResult] = await Promise.all([
        assessmentResponse.json(),
        filterResponse.json(),
      ]);
      if (!assessmentResponse.ok) throw new Error(assessmentResult.error || 'Could not load assessments.');
      if (!filterResponse.ok) throw new Error(filterResult.error || 'Could not load class streams.');
      setSchool(assessmentResult.school);
      setAssessments(assessmentResult.assessments);
      setMonthlyUsage(typeof assessmentResult.monthlyUsage === 'number' ? assessmentResult.monthlyUsage : null);
      setStreams(filterResult.streams);
      setForm((current) => current.grade_level || !filterResult.streams[0]
        ? current
        : { ...current, grade_level: filterResult.streams[0].grade_level });
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load the assessment workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  const gradeOptions = [...new Set(streams.map((stream) => stream.grade_level))];
  const filteredAssessments = assessments.filter((assessment) =>
    `${assessment.title} ${assessment.subject} ${assessment.grade_level} ${assessment.term} ${assessment.assessment_type}`
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );

  function resetEditor() {
    setEditingId('');
    setEditorOpen(false);
    setForm({ ...initialForm, grade_level: gradeOptions[0] ?? '' });
    setQuestions([]);
    setMarkingItems([]);
  }

  async function generateAssessment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hasSource = Boolean(file || notes.trim() || (strand.trim() && subStrand.trim()));
    if (!hasSource) {
      setError('Upload notes, paste source notes, or provide a CBC strand and sub-strand.');
      return;
    }
    setGenerating(true);
    setError('');
    setNotice('');
    try {
      const body = new FormData();
      body.set('grade_level', form.grade_level);
      body.set('subject', form.subject);
      body.set('assessment_type', form.assessment_type);
      body.set('total_marks', String(form.total_marks));
      body.set('duration_minutes', String(form.duration_minutes));
      body.set('notes', notes);
      body.set('strand', strand);
      body.set('sub_strand', subStrand);
      if (file) body.set('file', file);
      const response = await fetch('/api/ai/generate-assessment', { method: 'POST', body });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not generate assessment.');
      setEditingId('');
      setForm((current) => ({
        ...current,
        title: result.title,
        instructions: result.instructions,
        status: 'draft',
        release_marking_scheme: false,
      }));
      setQuestions(result.questions);
      setMarkingItems(result.marking_scheme);
      setEditorOpen(true);
      setMonthlyUsage(result.monthlyUsage);
      setNotice('AI draft generated. Review and edit the questions and marking scheme before saving.');
      setFile(null);
    } catch (generateError: unknown) {
      setError(generateError instanceof Error ? generateError.message : 'Could not generate assessment.');
    } finally {
      setGenerating(false);
    }
  }

  function updateQuestion(index: number, changes: Partial<Question>) {
    setQuestions((current) => current.map((question, questionIndex) =>
      questionIndex === index ? { ...question, ...changes } : question,
    ));
  }

  function addQuestion() {
    const number = Math.max(0, ...questions.map((question) => question.number)) + 1;
    setQuestions((current) => [...current, blankQuestion(number)]);
    setMarkingItems((current) => [...current, blankMarkingItem(number)]);
  }

  function removeQuestion(index: number) {
    const removed = questions[index];
    setQuestions((current) => current.filter((_, questionIndex) => questionIndex !== index));
    if (removed) setMarkingItems((current) => current.filter((item) => item.question_number !== removed.number));
  }

  function updateMarkingItem(index: number, changes: Partial<MarkingItem>) {
    setMarkingItems((current) => current.map((item, itemIndex) =>
      itemIndex === index ? { ...item, ...changes } : item,
    ));
  }

  function updateRubric(index: number, level: keyof MarkingItem['rubric'], value: string) {
    setMarkingItems((current) => current.map((item, itemIndex) =>
      itemIndex === index ? { ...item, rubric: { ...item.rubric, [level]: value } } : item,
    ));
  }

  function editAssessment(assessment: Assessment) {
    const parsedQuestions = questionsFrom(assessment.questions_json);
    const parsedSchemes = schemesFrom(assessment.marking_scheme_json);
    setEditingId(assessment.id);
    setForm({
      grade_level: assessment.grade_level,
      stream_id: assessment.stream_id ?? '',
      subject: assessment.subject,
      term: assessment.term,
      assessment_type: assessment.assessment_type,
      title: assessment.title,
      duration_minutes: assessment.duration_minutes,
      total_marks: assessment.total_marks,
      instructions: assessment.instructions,
      status: assessment.status,
      release_marking_scheme: assessment.release_marking_scheme,
      due_date: assessment.due_date ?? '',
    });
    setQuestions(parsedQuestions);
    setMarkingItems(parsedSchemes);
    setEditorOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function saveAssessment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/assessments', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(editingId ? { id: editingId } : {}),
          ...form,
          stream_id: form.stream_id || null,
          due_date: form.due_date || null,
          questions,
          marking_scheme: markingItems,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save this assessment.');
      setNotice(editingId ? 'Assessment updated.' : 'Assessment saved.');
      resetEditor();
      await loadData();
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save this assessment.');
    } finally {
      setSaving(false);
    }
  }

  async function togglePublish(assessment: Assessment) {
    const nextStatus: Status = assessment.status === 'published' ? 'draft' : 'published';
    setPublishingId(assessment.id);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/assessments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: assessment.id, status: nextStatus }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update publication status.');
      setNotice(
        nextStatus === 'published'
          ? `"${assessment.title}" is now published to parent and student portals.`
          : `"${assessment.title}" moved back to draft.`,
      );
      await loadData();
    } catch (publishError: unknown) {
      setError(publishError instanceof Error ? publishError.message : 'Could not update publication status.');
    } finally {
      setPublishingId('');
    }
  }

  async function deleteAssessment(id: string) {
    if (!window.confirm('Delete this assessment and its marking scheme?')) return;
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/assessments', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not delete this assessment.');
      setNotice('Assessment deleted.');
      await loadData();
    } catch (deleteError: unknown) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete this assessment.');
    }
  }

  function print(assessment: Assessment, scheme: boolean) {
    if (scheme && (!assessment.release_marking_scheme || !assessment.marking_scheme_json)) return;
    setPrintPaper({ assessment, scheme });
    window.setTimeout(() => window.print(), 150);
  }

  return (
    <div className="mx-auto max-w-7xl">
      {!printPaper && (
        <>
          <header className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#D97706]">ASSESSMENT WORKSPACE</p>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Assessments &amp; AI Studio</h1>
              <p className="mt-2 text-sm text-slate-600">Create KICD/CBC-aligned exams, quizzes, homework and projects.</p>
            </div>
            <button type="button" onClick={() => { resetEditor(); setEditorOpen(true); }} className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white">
              <FilePlus2 size={16} /> Create Manually
            </button>
          </header>
          {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
          {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="font-bold text-[#0F172A]">Generate from teacher notes</h2><p className="mt-1 text-sm text-slate-500">Upload .txt, .md, .pdf, or .docx, paste notes, or provide CBC topics. Files are limited to 5 MB.</p></div>
              <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">{monthlyUsage === null ? 'Monthly cap: 100 per school' : `${monthlyUsage} / 100 generations this month`}</span>
            </div>
            <form onSubmit={generateAssessment} className="mt-4">
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
                <label className="text-sm font-medium text-slate-700">Grade / Level
                  <select required className={inputClass} value={form.grade_level} onChange={(event) => setForm({ ...form, grade_level: event.target.value, stream_id: '' })}>
                    <option value="">Select grade</option>
                    {gradeOptions.map((grade) => <option key={grade}>{grade}</option>)}
                  </select>
                </label>
                <label className="text-sm font-medium text-slate-700">Subject<input required maxLength={120} className={inputClass} value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} /></label>
                <label className="text-sm font-medium text-slate-700">Assessment Type<select className={inputClass} value={form.assessment_type} onChange={(event) => setForm({ ...form, assessment_type: event.target.value as AssessmentType })}>{types.map((type) => <option key={type} value={type} className="capitalize">{type}</option>)}</select></label>
                <label className="text-sm font-medium text-slate-700">Total Marks<input required type="number" min={1} max={1000} className={inputClass} value={form.total_marks} onChange={(event) => setForm({ ...form, total_marks: Number(event.target.value) })} /></label>
                <label className="text-sm font-medium text-slate-700">Duration (minutes)<input required type="number" min={1} max={600} className={inputClass} value={form.duration_minutes} onChange={(event) => setForm({ ...form, duration_minutes: Number(event.target.value) })} /></label>
              </div>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <label className="text-sm font-medium text-slate-700">CBC Strand<textarea maxLength={240} className={inputClass} value={strand} onChange={(event) => setStrand(event.target.value)} placeholder="e.g. Numbers" /></label>
                <label className="text-sm font-medium text-slate-700">CBC Sub-strand<textarea maxLength={240} className={inputClass} value={subStrand} onChange={(event) => setSubStrand(event.target.value)} placeholder="e.g. Whole numbers" /></label>
              </div>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <label className="text-sm font-medium text-slate-700">Paste notes / topic content<textarea className={`${areaClass} min-h-36`} maxLength={30000} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Paste lesson notes, learning outcomes, or topic material…" /></label>
                <div>
                  <label className="text-sm font-medium text-slate-700">Or upload notes
                    <input type="file" accept=".txt,.md,.pdf,.docx" className={`${inputClass} file:mr-3 file:rounded-md file:border-0 file:bg-emerald-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#065F46]`} onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
                  </label>
                  {file && <p className="mt-2 text-xs text-slate-500">{file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB</p>}
                  <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900">Do not upload identifiable learner information. Common phone numbers, emails, and labelled admission details are redacted before AI processing.</p>
                </div>
              </div>
              <button disabled={generating} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#D97706] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
                {generating ? <LoaderCircle size={16} className="animate-spin" /> : <BookOpenCheck size={16} />}{generating ? 'Generating…' : 'Generate Assessment Draft'}
              </button>
            </form>
          </section>

          {editorOpen && (
            <form onSubmit={saveAssessment} className="mt-6 space-y-5 rounded-xl border border-emerald-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><h2 className="font-bold text-[#0F172A]">{editingId ? 'Edit assessment' : 'Review and edit assessment'}</h2><p className="mt-1 text-xs text-slate-500">Check all generated content and marks before publishing.</p></div>
                <button type="button" onClick={resetEditor} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">Close editor</button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <label className="text-sm font-medium text-slate-700">Grade / Level<input required maxLength={80} className={inputClass} value={form.grade_level} onChange={(event) => setForm({ ...form, grade_level: event.target.value })} /></label>
                <label className="text-sm font-medium text-slate-700">Stream (optional)<select className={inputClass} value={form.stream_id} onChange={(event) => setForm({ ...form, stream_id: event.target.value })}><option value="">All streams in grade</option>{streams.filter((stream) => stream.grade_level === form.grade_level).map((stream) => <option key={stream.id} value={stream.id}>{stream.stream_name}</option>)}</select></label>
                <label className="text-sm font-medium text-slate-700">Subject<input required maxLength={120} className={inputClass} value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} /></label>
                <label className="text-sm font-medium text-slate-700">Term<select className={inputClass} value={form.term} onChange={(event) => setForm({ ...form, term: event.target.value })}>{terms.map((term) => <option key={term}>{term}</option>)}</select></label>
                <label className="text-sm font-medium text-slate-700">Assessment Type<select className={inputClass} value={form.assessment_type} onChange={(event) => setForm({ ...form, assessment_type: event.target.value as AssessmentType })}>{types.map((type) => <option key={type} value={type} className="capitalize">{type}</option>)}</select></label>
                <label className="text-sm font-medium text-slate-700">Duration (minutes)<input required type="number" min={1} max={600} className={inputClass} value={form.duration_minutes} onChange={(event) => setForm({ ...form, duration_minutes: Number(event.target.value) })} /></label>
                <label className="text-sm font-medium text-slate-700">Total Marks<input required type="number" min={1} max={1000} className={inputClass} value={form.total_marks} onChange={(event) => setForm({ ...form, total_marks: Number(event.target.value) })} /></label>
                <label className="text-sm font-medium text-slate-700">Due Date (optional)<input type="date" className={inputClass} value={form.due_date} onChange={(event) => setForm({ ...form, due_date: event.target.value })} /></label>
                <label className="text-sm font-medium text-slate-700 sm:col-span-2">Assessment Title<input required maxLength={200} className={inputClass} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
                <label className="text-sm font-medium text-slate-700 sm:col-span-2">Learner Instructions<textarea maxLength={5000} className={areaClass} value={form.instructions} onChange={(event) => setForm({ ...form, instructions: event.target.value })} /></label>
                <label className="text-sm font-medium text-slate-700">Publication Status<select className={inputClass} value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as Status, release_marking_scheme: event.target.value === 'draft' ? false : form.release_marking_scheme })}><option value="draft">Draft (staff only)</option><option value="published">Published to parents &amp; students</option></select></label>
                <label className={`mt-6 flex items-start gap-2 text-sm ${form.status === 'published' ? 'text-slate-700' : 'text-slate-400'}`}>
                  <input type="checkbox" className="mt-1 accent-[#065F46]" disabled={form.status !== 'published'} checked={form.release_marking_scheme} onChange={(event) => setForm({ ...form, release_marking_scheme: event.target.checked })} />
                  <span><strong>Release marking scheme for revision</strong><span className="mt-1 block text-xs">Parents and students can access it only while the assessment is published.</span></span>
                </label>
              </div>

              <section className="rounded-lg border border-slate-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-bold">Learner Questions</h3><button type="button" onClick={addQuestion} className="rounded-lg border border-[#065F46] px-3 py-2 text-xs font-semibold text-[#065F46]">Add question</button></div>
                <div className="mt-4 space-y-4">
                  {questions.map((question, index) => (
                    <article key={question.number} className="rounded-lg bg-slate-50 p-4">
                      <div className="flex items-start justify-between gap-3"><h4 className="text-sm font-bold">Question {question.number}</h4>{questions.length > 1 && <button type="button" onClick={() => removeQuestion(index)} aria-label={`Remove question ${question.number}`} className="text-red-700"><Trash2 size={16} /></button>}</div>
                      <textarea required maxLength={5000} className={`${areaClass} mt-2`} value={question.prompt} onChange={(event) => updateQuestion(index, { prompt: event.target.value })} placeholder="Question prompt" />
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <label className="text-xs font-medium text-slate-600">Marks<input required type="number" min={1} max={1000} className={inputClass} value={question.marks} onChange={(event) => updateQuestion(index, { marks: Number(event.target.value) })} /></label>
                        <label className="text-xs font-medium text-slate-600">Cognitive Level<select className={inputClass} value={question.cognitive_level} onChange={(event) => updateQuestion(index, { cognitive_level: event.target.value as CognitiveLevel })}><option value="recall">Recall</option><option value="application">Application</option><option value="critical_thinking">Critical thinking / scenario</option></select></label>
                      </div>
                    </article>
                  ))}
                </div>
                <p className={`mt-3 text-xs font-semibold ${questions.reduce((sum, question) => sum + question.marks, 0) === form.total_marks ? 'text-emerald-700' : 'text-amber-700'}`}>
                  Question total: {questions.reduce((sum, question) => sum + question.marks, 0)} / {form.total_marks} marks
                </p>
              </section>

              <section className="rounded-lg border border-slate-200 p-4">
                <h3 className="font-bold">Teacher Marking Scheme &amp; CBC Rubrics</h3>
                <div className="mt-4 space-y-4">
                  {markingItems.map((item, index) => (
                    <article key={item.question_number} className="rounded-lg bg-slate-50 p-4">
                      <h4 className="text-sm font-bold">Question {item.question_number}</h4>
                      <label className="mt-2 block text-xs font-medium text-slate-600">Expected Answer<textarea className={areaClass} maxLength={5000} value={item.expected_answer} onChange={(event) => updateMarkingItem(index, { expected_answer: event.target.value })} /></label>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        {(['EE', 'ME', 'AE', 'BE'] as const).map((level) => <label key={level} className="text-xs font-medium text-slate-600">{level}<textarea className={areaClass} maxLength={1500} value={item.rubric[level]} onChange={(event) => updateRubric(index, level, event.target.value)} /></label>)}
                      </div>
                    </article>
                  ))}
                </div>
              </section>
              <div className="flex flex-wrap gap-2">
                <button disabled={saving || !questions.length || questions.reduce((sum, question) => sum + question.marks, 0) !== form.total_marks} className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                  {saving ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}{editingId ? 'Save Changes' : 'Save Assessment'}
                </button>
                {editingId && <button type="button" onClick={() => setPrintPaper({ assessment: { ...form, id: editingId, teacher_user_id: '', stream_id: form.stream_id || null, questions_json: { questions }, marking_scheme_json: { items: markingItems }, created_at: '', updated_at: '' }, scheme: false })} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold"><Printer size={16} /> Preview Paper</button>}
              </div>
            </form>
          )}

          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold text-[#0F172A]">Saved Assessments</h2><p className="mt-1 text-xs text-slate-500">Drafts are staff-only. Published resources appear in linked family portals.</p></div><input className="rounded-lg border border-slate-300 px-3 py-2 text-sm" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search assessments" /></div>
            {loading ? <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500"><LoaderCircle size={18} className="animate-spin" /> Loading assessments…</div> : !filteredAssessments.length ? <p className="py-10 text-center text-sm text-slate-500">No assessments match this search.</p> : (
              <div className="mt-4 space-y-3">
                {filteredAssessments.map((assessment) => (
                  <article key={assessment.id} className="rounded-lg border border-slate-200 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold text-slate-900">{assessment.title}</h3><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${assessment.status === 'published' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>{assessment.status}</span><span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold capitalize text-amber-800">{assessment.assessment_type}</span></div>
                        <p className="mt-1 text-sm text-slate-600">{assessment.grade_level} · {assessment.subject} · {assessment.term} · {assessment.total_marks} marks{assessment.due_date ? ` · Due ${assessment.due_date}` : ''}</p>
                        {assessment.release_marking_scheme && <p className="mt-1 text-xs font-semibold text-emerald-700">Marking scheme released</p>}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={publishingId === assessment.id}
                          onClick={() => void togglePublish(assessment)}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                            assessment.status === 'published'
                              ? 'border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                              : 'bg-[#065F46] text-white hover:bg-[#047857]'
                          }`}
                        >
                          {publishingId === assessment.id ? (
                            <LoaderCircle size={14} className="animate-spin" />
                          ) : (
                            <Check size={14} />
                          )}
                          {assessment.status === 'published' ? 'Unpublish' : 'Publish'}
                        </button>
                        <button type="button" onClick={() => print(assessment, false)} className="action-button"><Printer size={14} /> Question Paper</button>
                        <button type="button" onClick={() => print(assessment, true)} disabled={assessment.status !== 'published' || !assessment.release_marking_scheme} className="action-button disabled:opacity-40"><Download size={14} /> Marking Scheme</button>
                        <button type="button" onClick={() => editAssessment(assessment)} className="action-button"><Pencil size={14} /> Edit</button>
                        <button type="button" onClick={() => void deleteAssessment(assessment.id)} aria-label="Delete assessment" className="action-button text-red-700"><Trash2 size={14} /></button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
      {printPaper && (
        <article className="assessment-print-page mx-auto max-w-4xl bg-white p-8 text-slate-900">
          <header className="border-b-2 border-[#065F46] pb-5 text-center">
            {school?.logo_url && <img src={school.logo_url} alt="" className="mx-auto mb-2 h-16 max-w-28 object-contain" />}
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D97706]">{school?.name ?? 'School'}</p>
            <h1 className="mt-2 text-2xl font-extrabold uppercase text-[#065F46]">{printPaper.scheme ? 'Teacher Marking Scheme' : 'Learner Question Paper'}</h1>
            <h2 className="mt-2 text-xl font-bold">{printPaper.assessment.title}</h2>
            <p className="mt-1 text-sm">{printPaper.assessment.grade_level} · {printPaper.assessment.subject} · {printPaper.assessment.term}</p>
            <p className="mt-1 text-sm">{printPaper.assessment.duration_minutes} minutes · {printPaper.assessment.total_marks} marks</p>
          </header>
          {!printPaper.scheme && <div className="my-6 grid grid-cols-2 gap-6 border-b border-slate-300 pb-4 text-sm"><p><strong>Name:</strong> ___________________________________</p><p><strong>Admission No.:</strong> _________________________</p></div>}
          {!printPaper.scheme && printPaper.assessment.instructions && <p className="my-5 whitespace-pre-wrap text-sm"><strong>Instructions:</strong> {printPaper.assessment.instructions}</p>}
          {!printPaper.scheme ? (
            <ol className="mt-6 space-y-6">{printPaper.assessment.questions_json.questions.map((question) => <li key={question.number} className="break-inside-avoid"><div className="flex justify-between gap-4"><p className="whitespace-pre-wrap text-sm"><strong>{question.number}.</strong> {question.prompt}</p><span className="shrink-0 text-sm font-semibold">({question.marks})</span></div><div className="mt-4 h-10 border-b border-dotted border-slate-300" /></li>)}</ol>
          ) : (
            <div className="mt-6 space-y-5">{printPaper.assessment.marking_scheme_json.items.map((item) => <section key={item.question_number} className="break-inside-avoid border-b border-slate-200 pb-4"><h3 className="font-bold">Question {item.question_number}</h3><p className="mt-2 whitespace-pre-wrap text-sm"><strong>Expected answer:</strong> {item.expected_answer}</p><div className="mt-3 grid gap-2 sm:grid-cols-2">{(['EE', 'ME', 'AE', 'BE'] as const).map((level) => <p key={level} className="rounded bg-slate-50 p-2 text-sm"><strong>{level}:</strong> {item.rubric[level]}</p>)}</div></section>)}</div>
          )}
          <button type="button" className="no-print mt-6 rounded-lg border border-slate-300 px-4 py-2 text-sm" onClick={() => setPrintPaper(null)}>Close preview</button>
        </article>
      )}
      <style jsx global>{`
        .action-button { display: inline-flex; align-items: center; gap: 6px; border: 1px solid #cbd5e1; border-radius: 8px; padding: 7px 10px; font-size: 12px; font-weight: 600; color: #334155; }
        .action-button:hover { background: #f8fafc; }
        @media print {
          @page { size: A4; margin: 14mm; }
          body { background: white !important; }
          body * { visibility: hidden !important; }
          .assessment-print-page, .assessment-print-page * { visibility: visible !important; }
          .assessment-print-page { position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; max-width: none !important; margin: 0 !important; padding: 0 !important; }
          aside, nav, .no-print { display: none !important; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>
    </div>
  );
}