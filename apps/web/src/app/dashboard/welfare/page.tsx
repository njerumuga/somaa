'use client';

import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  LoaderCircle,
  MessageCircle,
  Search,
  Send,
  Stethoscope,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';

interface GuardianInfo {
  full_name: string;
  phone_e164: string;
}

interface StreamInfo {
  grade_level: string;
  stream_name: string;
}

interface Learner {
  id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
  medical_allergies: string | null;
  guardian_id?: string | null;
  guardian?: GuardianInfo | GuardianInfo[] | null;
  stream?: StreamInfo | StreamInfo[] | null;
}

interface SickbayLog {
  id: string;
  learner_id: string;
  symptoms: string;
  treatment_given: string;
  allergy_alert_acknowledged: boolean;
  parent_notified: boolean;
  visited_at: string;
}

interface Book {
  id: string;
  isbn: string | null;
  title: string;
  author: string;
  total_copies: number;
  available_copies: number;
}

interface Loan {
  id: string;
  book_id: string;
  learner_id: string;
  issued_at: string;
  due_date: string;
  returned_at: string | null;
  overdue_sms_sent: boolean;
  book: { title: string } | { title: string }[] | null;
  learner: {
    admission_number: string;
    first_name: string;
    last_name: string;
    guardian?: GuardianInfo | GuardianInfo[] | null;
  } | {
    admission_number: string;
    first_name: string;
    last_name: string;
    guardian?: GuardianInfo | GuardianInfo[] | null;
  }[] | null;
}

interface WelfareData {
  schoolName?: string;
  canSickbay: boolean;
  canLibrary: boolean;
  learners: Learner[];
  sickbayLogs: SickbayLog[];
  books: Book[];
  loans: Loan[];
}

type WelfareTab = 'sickbay' | 'library';

const fieldClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

function relatedOne<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

function formatClassName(learner: Learner): string {
  const s = relatedOne(learner.stream);
  if (!s) return '';
  return [s.grade_level, s.stream_name].filter(Boolean).join(' ').trim();
}

function localDate(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function buildWhatsAppLink(phoneE164: string, message: string): string {
  const digits = phoneE164.replace(/^\+/, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export default function WelfarePage() {
  const [data, setData] = useState<WelfareData | null>(null);
  const [tab, setTab] = useState<WelfareTab>('sickbay');

  // Sickbay form & filters
  const [sickbayClassFilter, setSickbayClassFilter] = useState('');
  const [sickbaySearch, setSickbaySearch] = useState('');
  const [learnerId, setLearnerId] = useState('');
  const [symptoms, setSymptoms] = useState('');
  const [treatment, setTreatment] = useState('');
  const [allergyAcknowledged, setAllergyAcknowledged] = useState(false);
  const [notifyParent, setNotifyParent] = useState(true);

  // Library add book
  const [bookTitle, setBookTitle] = useState('');
  const [bookAuthor, setBookAuthor] = useState('');
  const [bookIsbn, setBookIsbn] = useState('');
  const [bookCopies, setBookCopies] = useState('1');

  // Library issue & search filters
  const [bookSearch, setBookSearch] = useState('');
  const [issueBookId, setIssueBookId] = useState('');
  const [libraryClassFilter, setLibraryClassFilter] = useState('');
  const [libraryLearnerSearch, setLibraryLearnerSearch] = useState('');
  const [issueLearnerId, setIssueLearnerId] = useState('');
  const [dueDate, setDueDate] = useState(localDate());
  const [loanSearch, setLoanSearch] = useState('');
  const [inventorySearch, setInventorySearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pendingWhatsAppUrl, setPendingWhatsAppUrl] = useState<string | null>(null);

  const classOptions = useMemo(() => {
    const names = new Set<string>();
    for (const learner of data?.learners ?? []) {
      const label = formatClassName(learner);
      if (label) names.add(label);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [data?.learners]);

  const filteredSickbayLearners = useMemo(() => {
    const q = sickbaySearch.trim().toLowerCase();
    return (data?.learners ?? []).filter((learner) => {
      const cls = formatClassName(learner);
      if (sickbayClassFilter && cls !== sickbayClassFilter) return false;
      if (!q) return true;
      const fullName = `${learner.first_name} ${learner.last_name}`.toLowerCase();
      return (
        fullName.includes(q) ||
        learner.admission_number.toLowerCase().includes(q) ||
        cls.toLowerCase().includes(q)
      );
    });
  }, [data?.learners, sickbayClassFilter, sickbaySearch]);

  const filteredLibraryLearners = useMemo(() => {
    const q = libraryLearnerSearch.trim().toLowerCase();
    return (data?.learners ?? []).filter((learner) => {
      const cls = formatClassName(learner);
      if (libraryClassFilter && cls !== libraryClassFilter) return false;
      if (!q) return true;
      const fullName = `${learner.first_name} ${learner.last_name}`.toLowerCase();
      return (
        fullName.includes(q) ||
        learner.admission_number.toLowerCase().includes(q) ||
        cls.toLowerCase().includes(q)
      );
    });
  }, [data?.learners, libraryClassFilter, libraryLearnerSearch]);

  const filteredAvailableBooks = useMemo(() => {
    const q = bookSearch.trim().toLowerCase();
    return (data?.books ?? []).filter((book) => {
      if (book.available_copies <= 0) return false;
      if (!q) return true;
      return (
        book.title.toLowerCase().includes(q) ||
        book.author.toLowerCase().includes(q) ||
        (book.isbn ?? '').toLowerCase().includes(q)
      );
    });
  }, [data?.books, bookSearch]);

  const filteredInventoryBooks = useMemo(() => {
    const q = inventorySearch.trim().toLowerCase();
    if (!q) return data?.books ?? [];
    return (data?.books ?? []).filter(
      (book) =>
        book.title.toLowerCase().includes(q) ||
        book.author.toLowerCase().includes(q) ||
        (book.isbn ?? '').toLowerCase().includes(q),
    );
  }, [data?.books, inventorySearch]);

  const filteredLoans = useMemo(() => {
    const q = loanSearch.trim().toLowerCase();
    if (!q) return data?.loans ?? [];
    return (data?.loans ?? []).filter((loan) => {
      const book = relatedOne(loan.book);
      const learner = relatedOne(loan.learner);
      const fullName = learner ? `${learner.first_name} ${learner.last_name}`.toLowerCase() : '';
      return (
        (book?.title ?? '').toLowerCase().includes(q) ||
        fullName.includes(q) ||
        (learner?.admission_number ?? '').toLowerCase().includes(q)
      );
    });
  }, [data?.loans, loanSearch]);

  // Keep selected learner synced when class/search filter narrows results
  useEffect(() => {
    if (!filteredSickbayLearners.length) return;
    if (!filteredSickbayLearners.some((l) => l.id === learnerId)) {
      setLearnerId(filteredSickbayLearners[0].id);
      setAllergyAcknowledged(false);
    }
  }, [filteredSickbayLearners, learnerId]);

  useEffect(() => {
    if (!filteredLibraryLearners.length) return;
    if (!filteredLibraryLearners.some((l) => l.id === issueLearnerId)) {
      setIssueLearnerId(filteredLibraryLearners[0].id);
    }
  }, [filteredLibraryLearners, issueLearnerId]);

  useEffect(() => {
    if (!filteredAvailableBooks.length) return;
    if (!filteredAvailableBooks.some((b) => b.id === issueBookId)) {
      setIssueBookId(filteredAvailableBooks[0].id);
    }
  }, [filteredAvailableBooks, issueBookId]);

  const selectedLearner = useMemo(
    () => data?.learners.find((learner) => learner.id === learnerId),
    [data?.learners, learnerId],
  );
  const selectedGuardian = useMemo(
    () => relatedOne(selectedLearner?.guardian),
    [selectedLearner],
  );

  const loadData = useCallback(async (isInitial = false) => {
    setError('');
    const response = await fetch('/api/dashboard/welfare', { cache: 'no-store' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load welfare records.');
    setData(result);
    if (isInitial) {
      if (result.canSickbay) setTab('sickbay');
      else if (result.canLibrary) setTab('library');
    }
    setLearnerId((current) => current || result.learners[0]?.id || '');
    setIssueLearnerId((current) => current || result.learners[0]?.id || '');
    setIssueBookId((current) => current || result.books.find((b: Book) => b.available_copies > 0)?.id || result.books[0]?.id || '');
  }, []);

  useEffect(() => {
    let active = true;
    void loadData(true)
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load welfare records.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadData]);

  async function submitAction(payload: Record<string, unknown>, successMessage: string): Promise<boolean> {
    setSaving(true);
    setError('');
    setNotice('');
    setPendingWhatsAppUrl(null);
    try {
      const response = await fetch('/api/dashboard/welfare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not complete this welfare action.');

      if (result.whatsappUrl && !result.parentNotificationQueued && !result.queued) {
        setPendingWhatsAppUrl(result.whatsappUrl);
      }

      if (result.notificationError) {
        setNotice(`${successMessage} ${result.notificationError}`);
      } else if (result.channel === 'whatsapp_api') {
        setNotice(`${successMessage} Guardian notified via WhatsApp.`);
      } else if (result.channel === 'sms_api') {
        setNotice(`${successMessage} Guardian notified via SMS.`);
      } else {
        setNotice(
          result.parentNotificationQueued === false && payload.type === 'sickbay'
            ? `${successMessage} No automated alert was queued.`
            : successMessage,
        );
      }
      await loadData(false);
      return true;
    } catch (actionError: unknown) {
      setError(actionError instanceof Error ? actionError.message : 'Could not complete this welfare action.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function saveSickbay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!learnerId) {
      setError('Select a learner before saving a sickbay visit.');
      return;
    }
    const saved = await submitAction({
      type: 'sickbay',
      learnerId,
      symptoms,
      treatmentGiven: treatment,
      allergyAlertAcknowledged: allergyAcknowledged,
      notifyParent,
    }, 'Sickbay visit saved.');
    if (!saved) return;
    setSymptoms('');
    setTreatment('');
    setAllergyAcknowledged(false);
  }

  async function openWhatsAppAndMarkSickbay(log: SickbayLog, whatsappUrl: string) {
    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    if (!log.parent_notified) {
      await submitAction(
        { type: 'notify-sickbay', logId: log.id, markManualWhatsApp: true },
        'WhatsApp message opened and guardian marked notified.',
      );
    }
  }

  async function openWhatsAppAndMarkLoan(loan: Loan, whatsappUrl: string) {
    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    if (!loan.overdue_sms_sent) {
      await submitAction(
        { type: 'notify-loan', loanId: loan.id, markManualWhatsApp: true },
        'WhatsApp overdue reminder opened and recorded.',
      );
    }
  }

  async function saveBook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submitAction({
      type: 'book',
      title: bookTitle,
      author: bookAuthor,
      isbn: bookIsbn,
      totalCopies: Number(bookCopies),
    }, 'Book added to the library.');
    setBookTitle('');
    setBookAuthor('');
    setBookIsbn('');
    setBookCopies('1');
  }

  async function issueBook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submitAction({ type: 'issue', bookId: issueBookId, learnerId: issueLearnerId, dueDate }, 'Book issued.');
  }

  if (loading) {
    return <div className="flex items-center justify-center gap-2 p-16 text-sm text-slate-500"><LoaderCircle className="animate-spin" size={18} /> Loading welfare desk…</div>;
  }

  const schoolName = data?.schoolName || 'Somaa School';

  return (
    <div className="mx-auto max-w-7xl">
      <div>
        <p className="text-sm font-semibold text-[#D97706]">CAMPUS WELFARE</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Sickbay &amp; Library</h1>
        <p className="mt-2 text-sm text-slate-600">Keep health visits and learning-resource loans in the school record, with instant WhatsApp or SMS guardian alerts.</p>
      </div>

      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && (
        <div role="status" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span>{notice}</span>
          {pendingWhatsAppUrl && (
            <a
              href={pendingWhatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#25D366] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#1ebe5d]"
            >
              <MessageCircle size={14} /> Open WhatsApp Message Now
            </a>
          )}
        </div>
      )}

      <div className="mt-7 flex flex-wrap gap-2 border-b border-slate-200">
        {data?.canSickbay && (
          <button
            type="button"
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold ${tab === 'sickbay' ? 'border-[#065F46] text-[#065F46]' : 'border-transparent text-slate-500'}`}
            onClick={() => setTab('sickbay')}
          >
            <Stethoscope size={17} /> Sickbay Desk
          </button>
        )}
        {data?.canLibrary && (
          <button
            type="button"
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold ${tab === 'library' ? 'border-[#065F46] text-[#065F46]' : 'border-transparent text-slate-500'}`}
            onClick={() => setTab('library')}
          >
            <BookOpen size={17} /> Library Lending
          </button>
        )}
      </div>

      {tab === 'sickbay' && data?.canSickbay && (
        <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <form onSubmit={saveSickbay} className="h-fit rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-lg font-bold text-[#0F172A]">Log a sickbay visit</h2>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate-600">
                Filter by class / stream
                <select
                  className={fieldClass}
                  value={sickbayClassFilter}
                  onChange={(event) => setSickbayClassFilter(event.target.value)}
                >
                  <option value="">All classes ({data.learners.length})</option>
                  {classOptions.map((cls) => (
                    <option key={cls} value={cls}>{cls}</option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-medium text-slate-600">
                Search learner name or adm no.
                <div className="relative mt-1.5">
                  <Search size={15} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
                  <input
                    type="search"
                    placeholder="e.g. Njeru or 001/26"
                    className="block w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                    value={sickbaySearch}
                    onChange={(event) => setSickbaySearch(event.target.value)}
                  />
                </div>
              </label>
            </div>

            <label className="mt-3 block text-sm font-medium text-slate-700">
              Learner ({filteredSickbayLearners.length} matching)
              <select
                className={fieldClass}
                required
                value={learnerId}
                onChange={(event) => {
                  setLearnerId(event.target.value);
                  setAllergyAcknowledged(false);
                }}
              >
                {filteredSickbayLearners.length ? (
                  filteredSickbayLearners.map((learner) => {
                    const cls = formatClassName(learner);
                    return (
                      <option key={learner.id} value={learner.id}>
                        {learner.admission_number} · {learner.first_name} {learner.last_name}{cls ? ` · ${cls}` : ''}
                      </option>
                    );
                  })
                ) : (
                  <option value="">No matching learners</option>
                )}
              </select>
            </label>

            {selectedGuardian && (
              <p className="mt-2 text-xs text-slate-500">
                Guardian: <strong className="text-slate-700">{selectedGuardian.full_name}</strong> ({selectedGuardian.phone_e164})
              </p>
            )}

            {selectedLearner?.medical_allergies && (
              <div role="alert" className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-950">
                <p className="flex items-center gap-2 font-bold"><AlertTriangle size={18} /> Allergy warning</p>
                <p className="mt-2 text-sm leading-6">{selectedLearner.medical_allergies}</p>
                <label className="mt-3 flex items-start gap-2 text-sm font-medium">
                  <input
                    className="mt-1 accent-[#065F46]"
                    type="checkbox"
                    required
                    checked={allergyAcknowledged}
                    onChange={(event) => setAllergyAcknowledged(event.target.checked)}
                  />
                  I reviewed this allergy information before recording treatment.
                </label>
              </div>
            )}

            <label className="mt-4 block text-sm font-medium text-slate-700">
              Symptoms
              <textarea required maxLength={2000} rows={3} className={fieldClass} value={symptoms} onChange={(event) => setSymptoms(event.target.value)} />
            </label>
            <label className="mt-4 block text-sm font-medium text-slate-700">
              Treatment given
              <textarea required maxLength={4000} rows={3} className={fieldClass} value={treatment} onChange={(event) => setTreatment(event.target.value)} />
            </label>
            <label className="mt-4 flex items-start gap-2 text-sm text-slate-700">
              <input className="mt-1 accent-[#065F46]" type="checkbox" checked={notifyParent} onChange={(event) => setNotifyParent(event.target.checked)} />
              Send guardian alert automatically (WhatsApp Cloud / SMS) or prepare WhatsApp link.
            </label>
            <button disabled={saving || !filteredSickbayLearners.length} className="mt-5 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? 'Saving…' : 'Save sickbay visit'}
            </button>
          </form>

          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-lg font-bold text-[#0F172A]">Recent visits</h2>
            <div className="mt-4 space-y-3">
              {data.sickbayLogs.length ? data.sickbayLogs.map((log) => {
                const learner = data.learners.find((item) => item.id === log.learner_id);
                const cls = learner ? formatClassName(learner) : '';
                const guardian = relatedOne(learner?.guardian);
                const childName = learner ? `${learner.first_name} ${learner.last_name}`.trim() : 'your child';
                const waText = `${schoolName}: Hello ${guardian?.full_name || 'Parent'}, ${childName} visited the school sickbay (${log.symptoms}). Treatment given: ${log.treatment_given}. Please contact the school office if needed.`;
                const waUrl = guardian?.phone_e164 ? buildWhatsAppLink(guardian.phone_e164, waText) : null;

                return (
                  <article key={log.id} className="rounded-lg border border-slate-200 p-4">
                    <div className="flex flex-col justify-between gap-2 sm:flex-row">
                      <div>
                        <p className="font-semibold text-slate-900">
                          {learner ? `${learner.first_name} ${learner.last_name}` : 'Learner record'}
                          {cls ? <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{cls}</span> : null}
                        </p>
                        <p className="text-xs text-slate-500">
                          {new Date(log.visited_at).toLocaleString()}
                          {guardian ? ` · Guardian: ${guardian.full_name} (${guardian.phone_e164})` : ''}
                        </p>
                      </div>
                      <span className={`inline-flex h-fit items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${log.parent_notified ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                        {log.parent_notified && <CheckCircle2 size={12} />}
                        {log.parent_notified ? 'Guardian notified' : 'Not yet notified'}
                      </span>
                    </div>
                    <p className="mt-3 text-sm"><strong>Symptoms:</strong> {log.symptoms}</p>
                    <p className="mt-1 text-sm"><strong>Treatment:</strong> {log.treatment_given}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2.5">
                      {waUrl && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void openWhatsAppAndMarkSickbay(log, waUrl)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#25D366] px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#1ebe5d] disabled:opacity-50"
                        >
                          <MessageCircle size={13} /> Send via WhatsApp
                        </button>
                      )}
                      {!log.parent_notified && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void submitAction({ type: 'notify-sickbay', logId: log.id }, 'Guardian alert sent.')}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Send size={12} /> Auto-Send Alert
                        </button>
                      )}
                    </div>
                  </article>
                );
              }) : <p className="py-8 text-center text-sm text-slate-500">No sickbay visits have been logged.</p>}
            </div>
          </section>
        </div>
      )}

      {tab === 'library' && data?.canLibrary && (
        <div className="mt-6 space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-lg font-bold text-[#0F172A]">Add a library title</h2>
            <form onSubmit={saveBook} className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <label className="text-sm font-medium text-slate-700">Title<input required maxLength={240} className={fieldClass} value={bookTitle} onChange={(event) => setBookTitle(event.target.value)} /></label>
              <label className="text-sm font-medium text-slate-700">Author<input required maxLength={160} className={fieldClass} value={bookAuthor} onChange={(event) => setBookAuthor(event.target.value)} /></label>
              <label className="text-sm font-medium text-slate-700">ISBN (optional)<input maxLength={32} className={fieldClass} value={bookIsbn} onChange={(event) => setBookIsbn(event.target.value)} /></label>
              <label className="text-sm font-medium text-slate-700">Copies<input required type="number" min="1" max="10000" className={fieldClass} value={bookCopies} onChange={(event) => setBookCopies(event.target.value)} /></label>
              <button disabled={saving} className="rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 md:col-span-2 xl:col-span-4">
                {saving ? 'Saving…' : 'Add book'}
              </button>
            </form>
          </section>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-lg font-bold text-[#0F172A]">Issue a book</h2>
              <form onSubmit={issueBook} className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    Search available books (title, author, or ISBN)
                    <div className="relative mt-1.5">
                      <Search size={15} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
                      <input
                        type="search"
                        placeholder="e.g. Kiswahili, Kamau, or 978..."
                        className="block w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                        value={bookSearch}
                        onChange={(event) => setBookSearch(event.target.value)}
                      />
                    </div>
                  </label>
                  <label className="mt-2.5 block text-sm font-medium text-slate-700">
                    Available book ({filteredAvailableBooks.length} matching)
                    <select className={fieldClass} required value={issueBookId} onChange={(event) => setIssueBookId(event.target.value)}>
                      <option value="">Select a book</option>
                      {filteredAvailableBooks.map((book) => (
                        <option key={book.id} value={book.id}>
                          {book.title} ({book.author}) · {book.available_copies} available
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="border-t border-slate-100 pt-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-medium text-slate-600">
                      Filter learner by class
                      <select
                        className={fieldClass}
                        value={libraryClassFilter}
                        onChange={(event) => setLibraryClassFilter(event.target.value)}
                      >
                        <option value="">All classes ({data.learners.length})</option>
                        {classOptions.map((cls) => (
                          <option key={cls} value={cls}>{cls}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-xs font-medium text-slate-600">
                      Search learner name / adm no.
                      <div className="relative mt-1.5">
                        <Search size={15} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
                        <input
                          type="search"
                          placeholder="e.g. Njeru or 001/26"
                          className="block w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                          value={libraryLearnerSearch}
                          onChange={(event) => setLibraryLearnerSearch(event.target.value)}
                        />
                      </div>
                    </label>
                  </div>
                  <label className="mt-2.5 block text-sm font-medium text-slate-700">
                    Learner ({filteredLibraryLearners.length} matching)
                    <select className={fieldClass} required value={issueLearnerId} onChange={(event) => setIssueLearnerId(event.target.value)}>
                      <option value="">Select a learner</option>
                      {filteredLibraryLearners.map((learner) => {
                        const cls = formatClassName(learner);
                        return (
                          <option key={learner.id} value={learner.id}>
                            {learner.admission_number} · {learner.first_name} {learner.last_name}{cls ? ` · ${cls}` : ''}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                </div>

                <label className="block text-sm font-medium text-slate-700">Due date<input className={fieldClass} type="date" min={localDate()} required value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label>
                <button disabled={saving || !issueBookId || !issueLearnerId} className="rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Issue book</button>
              </form>
            </section>

            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex flex-col justify-between gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-lg font-bold text-[#0F172A]">Loans &amp; overdue tracking</h2>
                  <p className="mt-1 text-sm text-slate-500">Send instant WhatsApp or SMS overdue reminders to guardians.</p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search size={15} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
                  <input
                    type="search"
                    placeholder="Filter loans by learner or book…"
                    className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                    value={loanSearch}
                    onChange={(event) => setLoanSearch(event.target.value)}
                  />
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr><th className="px-4 py-3">Book / learner</th><th className="px-4 py-3">Due</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLoans.map((loan) => {
                      const book = relatedOne(loan.book);
                      const learner = relatedOne(loan.learner);
                      const guardian = relatedOne(learner?.guardian);
                      const overdue = !loan.returned_at && loan.due_date < localDate();
                      const reminderText = `${schoolName}: Reminder for ${guardian?.full_name || 'Parent'} — ${learner?.first_name ?? 'your child'} has an overdue library book "${book?.title ?? 'Library Book'}" (due ${loan.due_date}). Please arrange return.`;
                      const waUrl = guardian?.phone_e164 ? buildWhatsAppLink(guardian.phone_e164, reminderText) : null;

                      return (
                        <tr key={loan.id}>
                          <td className="max-w-64 px-4 py-3">
                            <p className="font-semibold text-slate-800">{book?.title ?? 'Book'}</p>
                            <p className="text-xs text-slate-500">{learner ? `${learner.admission_number} · ${learner.first_name} ${learner.last_name}` : 'Learner'}</p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">{loan.due_date}</td>
                          <td className="px-4 py-3">
                            <span className={`rounded-full px-2 py-1 text-xs font-semibold ${loan.returned_at ? 'bg-emerald-50 text-emerald-800' : overdue ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>
                              {loan.returned_at ? 'Returned' : overdue ? (loan.overdue_sms_sent ? 'Overdue · Notified' : 'Overdue') : 'On loan'}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            {!loan.returned_at && (
                              <div className="flex flex-wrap items-center gap-2">
                                {overdue && waUrl && (
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => void openWhatsAppAndMarkLoan(loan, waUrl)}
                                    className="inline-flex items-center gap-1 rounded-md bg-[#25D366] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#1ebe5d] disabled:opacity-50"
                                  >
                                    <MessageCircle size={12} /> WhatsApp
                                  </button>
                                )}
                                <button type="button" disabled={saving} onClick={() => void submitAction({ type: 'return', loanId: loan.id }, 'Book returned.')} className="text-xs font-semibold text-[#065F46] underline disabled:opacity-50">
                                  Return
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {!filteredLoans.length && <tr><td colSpan={4} className="px-4 py-10 text-center text-slate-500">No matching library loans recorded.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-col justify-between gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center">
              <h2 className="text-lg font-bold text-[#0F172A]">Library inventory ({filteredInventoryBooks.length})</h2>
              <div className="relative w-full sm:w-72">
                <Search size={15} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
                <input
                  type="search"
                  placeholder="Search title, author, or ISBN…"
                  className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                  value={inventorySearch}
                  onChange={(event) => setInventorySearch(event.target.value)}
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-5 py-3">Title</th><th className="px-5 py-3">Author</th><th className="px-5 py-3">ISBN</th><th className="px-5 py-3">Available</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredInventoryBooks.map((book) => <tr key={book.id}><td className="px-5 py-3 font-medium text-slate-800">{book.title}</td><td className="px-5 py-3">{book.author}</td><td className="px-5 py-3">{book.isbn ?? '—'}</td><td className="px-5 py-3">{book.available_copies} / {book.total_copies}</td></tr>)}
                  {!filteredInventoryBooks.length && <tr><td colSpan={4} className="px-5 py-10 text-center text-slate-500">No matching books in the inventory.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
