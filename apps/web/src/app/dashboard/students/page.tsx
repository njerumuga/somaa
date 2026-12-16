'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Award, Camera, CheckCircle2, Download, FileCheck2, FileDown, LoaderCircle, Pencil, Plus, Printer, Search, Sparkles, Trash2, Upload, Users } from 'lucide-react';
import type { LearnerRecord, SchoolStream, StaffRole } from '@somaa/shared';

interface LearnerRow extends LearnerRecord {
  nemis_upi?: string | null;
  created_at?: string;
  stream: { grade_level: string; stream_name: string } | null;
}

interface StreamWithTeacher extends SchoolStream {
  class_teacher_id?: string | null;
}

interface TeacherOption {
  id: string;
  full_name: string;
  role: string;
  phone?: string | null;
}

interface ExtractedDraft {
  admission_number: string;
  first_name: string;
  last_name: string;
  gender: 'M' | 'F';
  grade_level: string;
  stream_name: string;
  boarding_status: 'day' | 'boarding';
  guardian_name: string;
  guardian_phone: string;
  confidence_note?: string;
}

interface WorkspaceData {
  streams: StreamWithTeacher[];
  learners: LearnerRow[];
  teachers?: TeacherOption[];
  role: StaffRole;
  userId?: string;
}

const blankLearner = {
  admission_number: '',
  first_name: '',
  last_name: '',
  gender: 'M',
  boarding_status: 'day',
  stream_id: '',
  guardian_name: '',
  guardian_phone: '',
  student_email: '',
  student_phone: '',
};

const fieldClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

function csvCell(value: string | null | undefined): string {
  const text = value ?? '';
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replaceAll('"', '""')}"`;
}

export default function StudentsPage() {
  const [data, setData] = useState<WorkspaceData>({ streams: [], learners: [], role: 'teacher' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [streamLevelType, setStreamLevelType] = useState<'Grade' | 'Form' | 'PP'>('Grade');
  const [streamLevelNumber, setStreamLevelNumber] = useState('');
  const [streamNameInput, setStreamNameInput] = useState('');
  const [editingStreamId, setEditingStreamId] = useState('');
  const [savingStream, setSavingStream] = useState(false);
  const [learnerForm, setLearnerForm] = useState(blankLearner);
  const [learnerModalOpen, setLearnerModalOpen] = useState(false);
  const [savingLearner, setSavingLearner] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [scanTargetStreamId, setScanTargetStreamId] = useState('');
  const [scanCustomGrade, setScanCustomGrade] = useState('');
  const [scanCustomStream, setScanCustomStream] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scannedDrafts, setScannedDrafts] = useState<ExtractedDraft[]>([]);
  const [scannedSourceType, setScannedSourceType] = useState('');
  const [scanReviewOpen, setScanReviewOpen] = useState(false);
  const [syncingDrafts, setSyncingDrafts] = useState(false);
  const [search, setSearch] = useState('');
  const [streamFilter, setStreamFilter] = useState('');
  const [downloadingRosterId, setDownloadingRosterId] = useState('');
  const canManage = data.role !== 'teacher';
  const promotableStreams = useMemo(
    () => (canManage ? data.streams : data.streams.filter((s) => s.class_teacher_id === data.userId)),
    [canManage, data.streams, data.userId],
  );
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [promoteFromId, setPromoteFromId] = useState('');
  const [promoteAction, setPromoteAction] = useState<'promote' | 'graduate'>('promote');
  const [promoteToId, setPromoteToId] = useState('');
  const [promoteSelectedIds, setPromoteSelectedIds] = useState<string[]>([]);
  const [promoting, setPromoting] = useState(false);
  const [assigningTeacherStreamId, setAssigningTeacherStreamId] = useState('');
  const [myPhoneInput, setMyPhoneInput] = useState('');
  const [savingMyPhone, setSavingMyPhone] = useState(false);
  const [leavingCertLearner, setLeavingCertLearner] = useState<LearnerRow | null>(null);
  const [leavingRemarks, setLeavingRemarks] = useState('Good conduct, disciplined, and cooperative throughout their stay at the school.');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/dashboard/students');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load student records.');
      setData(result);
      const me = (result.teachers ?? []).find((t: TeacherOption) => t.id === result.userId);
      if (me?.phone) setMyPhoneInput(me.phone);
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load student records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const visibleLearners = useMemo(() => {
    const query = search.trim().toLowerCase();
    return data.learners.filter((learner) => {
      const matchesStream = !streamFilter || learner.stream_id === streamFilter;
      const fullName = `${learner.first_name} ${learner.last_name}`.toLowerCase();
      const matchesSearch =
        !query || fullName.includes(query) || learner.admission_number.toLowerCase().includes(query);
      return matchesStream && matchesSearch;
    });
  }, [data.learners, search, streamFilter]);

  function startEditStream(stream: SchoolStream) {
    setEditingStreamId(stream.id);
    const match = stream.grade_level.trim().match(/^(grade|form|pp)\s*(.+)$/i);
    if (match) {
      const prefix = match[1].toLowerCase();
      setStreamLevelType(prefix === 'form' ? 'Form' : prefix === 'pp' ? 'PP' : 'Grade');
      setStreamLevelNumber(match[2].trim());
    } else {
      setStreamLevelType('Grade');
      setStreamLevelNumber(stream.grade_level.trim());
    }
    setStreamNameInput(stream.stream_name);
    setError('');
    setNotice('');
  }

  function cancelEditStream() {
    setEditingStreamId('');
    setStreamLevelType('Grade');
    setStreamLevelNumber('');
    setStreamNameInput('');
  }

  async function saveStream(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const num = streamLevelNumber.trim();
    if (!num) {
      setError('Enter the class number (for example, 3 or 4).');
      return;
    }
    const composedGradeLevel = `${streamLevelType} ${num}`;
    setSavingStream(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/students', {
        method: editingStreamId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          editingStreamId
            ? {
                type: 'update-stream',
                id: editingStreamId,
                grade_level: composedGradeLevel,
                stream_name: streamNameInput,
              }
            : {
                type: 'stream',
                grade_level: composedGradeLevel,
                stream_name: streamNameInput,
              },
        ),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save this stream.');
      const wasEditing = Boolean(editingStreamId);
      cancelEditStream();
      setNotice(wasEditing ? 'Stream updated.' : 'Stream saved.');
      await loadData();
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save this stream.');
    } finally {
      setSavingStream(false);
    }
  }

  async function createLearner(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const stream = data.streams.find((item) => item.id === learnerForm.stream_id);
    if (!stream) {
      setError('Choose a stream before adding a learner.');
      return;
    }

    setSavingLearner(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/students', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'learner',
          admission_number: learnerForm.admission_number,
          first_name: learnerForm.first_name,
          last_name: learnerForm.last_name,
          gender: learnerForm.gender,
          boarding_status: learnerForm.boarding_status,
          grade_level: stream.grade_level,
          stream_name: stream.stream_name,
          guardian_name: learnerForm.guardian_name,
          guardian_phone: learnerForm.guardian_phone,
          student_email: learnerForm.student_email,
          student_phone: learnerForm.student_phone,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not add this learner.');
      setLearnerForm(blankLearner);
      setLearnerModalOpen(false);
      setNotice('Learner added.');
      await loadData();
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not add this learner.');
    } finally {
      setSavingLearner(false);
    }
  }

  async function removeLearner(learner: { id: string; first_name: string; last_name: string; admission_number: string }, mode: 'withdraw' | 'delete') {
    const label = `${learner.first_name} ${learner.last_name} (${learner.admission_number})`;
    const promptMsg =
      mode === 'delete'
        ? `Permanently delete ${label}? This only works if the learner has no fee invoices or exam scores.`
        : `Mark ${label} as Withdrawn / Transferred? Their fee ledger and academic records will be preserved.`;
    if (!window.confirm(promptMsg)) return;

    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/dashboard/students?id=${encodeURIComponent(learner.id)}&mode=${mode}`, {
        method: 'DELETE',
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update learner.');
      setNotice(
        mode === 'delete'
          ? `${label} was permanently deleted.`
          : `${label} was marked as withdrawn.`,
      );
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update learner.');
    }
  }

  async function downloadClassList(stream: SchoolStream) {
    setDownloadingRosterId(stream.id);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/dashboard/students/roster?streamId=${encodeURIComponent(stream.id)}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load this class roster.');
      const headers = [
        'Admission Number',
        'Learner Full Name',
        'Gender',
        'UPI/NEMIS Number',
        ...(result.includeGuardian ? ['Guardian Name', 'Guardian Phone'] : []),
        'Score / 100',
        'Remarks',
      ];
      const rows = result.learners.map((learner: {
        admission_number: string;
        full_name: string;
        gender: string | null;
        nemis_upi: string | null;
        guardian_name: string | null;
        guardian_phone: string | null;
      }) => [
        learner.admission_number,
        learner.full_name,
        learner.gender ?? '',
        learner.nemis_upi ?? '',
        ...(result.includeGuardian ? [learner.guardian_name ?? '', learner.guardian_phone ?? ''] : []),
        '',
        '',
      ]);
      const csv = `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${stream.grade_level}-${stream.stream_name}-class-list.csv`.replace(/[^a-zA-Z0-9._-]/g, '-');
      link.click();
      URL.revokeObjectURL(url);
      setNotice(`Class list downloaded for ${stream.grade_level} · ${stream.stream_name}.`);
    } catch (downloadError: unknown) {
      setError(downloadError instanceof Error ? downloadError.message : 'Could not download this class list.');
    } finally {
      setDownloadingRosterId('');
    }
  }

  async function handleSmartScan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!csvFile) {
      setError('Take a photo or choose a PDF, Word, or CSV file first.');
      return;
    }

    setScanning(true);
    setUploading(true);
    setError('');
    setNotice('');
    try {
      const formData = new FormData();
      formData.set('file', csvFile);
      if (scanTargetStreamId === '__custom__') {
        if (scanCustomGrade.trim()) formData.set('grade_level', scanCustomGrade.trim());
        if (scanCustomStream.trim()) formData.set('stream_name', scanCustomStream.trim());
      } else if (scanTargetStreamId) {
        const matched = data.streams.find((s) => s.id === scanTargetStreamId);
        if (matched) {
          formData.set('grade_level', matched.grade_level);
          formData.set('stream_name', matched.stream_name);
        }
      }

      const response = await fetch('/api/dashboard/students/smart-scan', {
        method: 'POST',
        body: formData,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not scan this file.');
      setScannedDrafts(result.learners ?? []);
      setScannedSourceType(result.sourceType || 'Document');
      setScanReviewOpen(true);
      setCsvFile(null);
      event.currentTarget.reset();
    } catch (scanError: unknown) {
      setError(scanError instanceof Error ? scanError.message : 'Could not scan this file.');
    } finally {
      setScanning(false);
      setUploading(false);
    }
  }

  function updateDraft(index: number, patch: Partial<ExtractedDraft>) {
    setScannedDrafts((current) =>
      current.map((row, idx) => (idx === index ? { ...row, ...patch } : row)),
    );
  }

  function removeDraft(index: number) {
    setScannedDrafts((current) => current.filter((_, idx) => idx !== index));
  }

  async function syncScannedDrafts() {
    if (scannedDrafts.length === 0) return;
    setSyncingDrafts(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/students/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rows: scannedDrafts,
          autoCreateStreams: true,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not sync extracted learners.');
      setScanReviewOpen(false);
      setScannedDrafts([]);
      setNotice(`Synced ${result.created} learner${result.created === 1 ? '' : 's'} into the school roster.`);
      await loadData();
    } catch (syncError: unknown) {
      setError(syncError instanceof Error ? syncError.message : 'Could not sync extracted learners.');
    } finally {
      setSyncingDrafts(false);
    }
  }

  function downloadSampleCsv() {
    const sample = [
      'admission_number,first_name,last_name,gender,grade_level,stream_name,boarding_status,guardian_name,guardian_phone',
      'ADM001,Amina,Otieno,F,Grade 4,Blue,day,Grace Otieno,0712345678',
    ].join('\r\n');
    const url = URL.createObjectURL(new Blob([sample], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'somaa-learners-sample.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  function openPromoteModal(defaultFromStreamId?: string) {
    const initialFrom = defaultFromStreamId || promotableStreams[0]?.id || '';
    setPromoteFromId(initialFrom);
    setPromoteAction('promote');
    const otherStream = data.streams.find((s) => s.id !== initialFrom);
    setPromoteToId(otherStream?.id ?? '');
    const activeIds = data.learners
      .filter((l) => l.stream_id === initialFrom && l.status === 'active')
      .map((l) => l.id);
    setPromoteSelectedIds(activeIds);
    setPromoteOpen(true);
    setError('');
  }

  function handlePromoteSourceChange(newFromId: string) {
    setPromoteFromId(newFromId);
    const activeIds = data.learners
      .filter((l) => l.stream_id === newFromId && l.status === 'active')
      .map((l) => l.id);
    setPromoteSelectedIds(activeIds);
    if (promoteToId === newFromId) {
      const alt = data.streams.find((s) => s.id !== newFromId);
      setPromoteToId(alt?.id ?? '');
    }
  }

  async function submitBulkPromotion() {
    if (!promoteFromId || !promoteSelectedIds.length) return;
    setPromoting(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/students/promote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromStreamId: promoteFromId,
          action: promoteAction,
          toStreamId: promoteAction === 'promote' ? promoteToId : null,
          learnerIds: promoteSelectedIds,
          academicYear: new Date().getFullYear(),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not complete class promotion.');
      setPromoteOpen(false);
      setNotice(
        result.action === 'promote'
          ? `${result.count} learner${result.count === 1 ? '' : 's'} promoted to ${result.targetLabel}.`
          : `${result.count} learner${result.count === 1 ? '' : 's'} marked as Graduated / Alumni.`,
      );
      await loadData();
    } catch (promoteErr: unknown) {
      setError(promoteErr instanceof Error ? promoteErr.message : 'Could not complete class promotion.');
    } finally {
      setPromoting(false);
    }
  }

  async function assignClassTeacher(stream: StreamWithTeacher, teacherId: string) {
    setAssigningTeacherStreamId(stream.id);
    setError('');
    try {
      const response = await fetch('/api/dashboard/students', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'update-stream',
          id: stream.id,
          grade_level: stream.grade_level,
          stream_name: stream.stream_name,
          class_teacher_id: teacherId || null,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not assign class teacher.');
      setNotice(`Class teacher updated for ${stream.grade_level} · ${stream.stream_name}.`);
      await loadData();
    } catch (assignErr: unknown) {
      setError(assignErr instanceof Error ? assignErr.message : 'Could not assign class teacher.');
    } finally {
      setAssigningTeacherStreamId('');
    }
  }

  async function saveMyTeacherPhone(event: React.FormEvent) {
    event.preventDefault();
    if (!myPhoneInput.trim()) return;
    setSavingMyPhone(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/students/teacher-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: myPhoneInput.trim() }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save your phone number.');
      setMyPhoneInput(result.phone);
      setNotice(`Your parent-contact phone number (${result.phone}) has been saved.`);
      await loadData();
    } catch (phoneErr: unknown) {
      setError(phoneErr instanceof Error ? phoneErr.message : 'Could not save your phone number.');
    } finally {
      setSavingMyPhone(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-[#D97706]">ACADEMICS</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">
            Students &amp; Streams
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {canManage ? 'Set up classes and manage the learner roster for your school.' : 'View classes and learner records for your school.'}
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <a
              href="/api/dashboard/students/export"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#065F46] px-4 py-2.5 text-sm font-semibold text-[#065F46] hover:bg-emerald-50"
            >
              <FileDown size={17} /> NEMIS / KNEC CSV
            </a>
            <button
              onClick={() => setLearnerModalOpen(true)}
              disabled={data.streams.length === 0}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus size={17} /> Add learner
            </button>
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </p>
      )}

      <div className="mt-7 grid gap-5 xl:grid-cols-[0.85fr_1.15fr]">
        <section className="glass-card p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-bold text-[#0F172A]">
              {editingStreamId ? 'Edit grade level & stream' : 'Grade levels & streams'}
            </h2>
            {editingStreamId && (
              <button
                type="button"
                onClick={cancelEditStream}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Cancel edit
              </button>
            )}
          </div>
          {canManage && <form onSubmit={saveStream} className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-[0.95fr_0.75fr_1.1fr]">
              <label className="text-sm font-medium text-slate-700">
                Level type
                <select
                  className={fieldClass}
                  value={streamLevelType}
                  onChange={(event) => setStreamLevelType(event.target.value as 'Grade' | 'Form' | 'PP')}
                >
                  <option value="Grade">Grade</option>
                  <option value="Form">Form</option>
                  <option value="PP">PP</option>
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">
                Number
                <input
                  className={fieldClass}
                  type="number"
                  min={1}
                  max={12}
                  placeholder="3"
                  required
                  value={streamLevelNumber}
                  onChange={(event) => setStreamLevelNumber(event.target.value)}
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Stream
                <input
                  className={fieldClass}
                  placeholder="Blue or North"
                  required
                  maxLength={80}
                  value={streamNameInput}
                  onChange={(event) => setStreamNameInput(event.target.value)}
                />
              </label>
            </div>
            <button
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#065F46] px-4 py-2.5 text-sm font-semibold text-[#065F46] hover:bg-emerald-50 disabled:opacity-60"
              type="submit"
              disabled={savingStream}
            >
              {savingStream ? <LoaderCircle size={16} className="animate-spin" /> : editingStreamId ? <Pencil size={16} /> : <Plus size={16} />}
              {editingStreamId ? 'Update stream' : 'Add stream'}
            </button>
          </form>}

          <div className="mt-5 max-h-60 overflow-y-auto rounded-lg border border-slate-100">
            {data.streams.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">No streams yet. Create one to start enrolling learners.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.streams.map((stream) => (
                <li key={stream.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-800">{stream.grade_level}</span>
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-[#065F46]">
                      {stream.stream_name}
                    </span>
                    {canManage ? (
                      <select
                        aria-label={`Class teacher for ${stream.grade_level} ${stream.stream_name}`}
                        disabled={assigningTeacherStreamId === stream.id}
                        value={stream.class_teacher_id ?? ''}
                        onChange={(e) => void assignClassTeacher(stream, e.target.value)}
                        className="rounded-lg border border-slate-200 bg-white/80 px-2.5 py-1 text-xs font-medium text-slate-700 outline-none focus:border-[#065F46]"
                      >
                        <option value="">No class teacher assigned</option>
                        {(data.teachers ?? []).map((t) => (
                          <option key={t.id} value={t.id}>
                            Class Teacher: {t.full_name}{t.phone ? ` (${t.phone})` : ''}
                          </option>
                        ))}
                      </select>
                    ) : stream.class_teacher_id === data.userId ? (
                      <form onSubmit={saveMyTeacherPhone} className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                          Your Class
                        </span>
                        <input
                          type="tel"
                          placeholder="Your WhatsApp / Call no."
                          value={myPhoneInput}
                          onChange={(e) => setMyPhoneInput(e.target.value)}
                          className="w-36 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs outline-none focus:border-[#065F46]"
                        />
                        <button
                          type="submit"
                          disabled={savingMyPhone}
                          className="rounded-lg bg-[#065F46] px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          {savingMyPhone ? 'Saving…' : 'Save No.'}
                        </button>
                      </form>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(canManage || stream.class_teacher_id === data.userId) && (
                      <button
                        type="button"
                        onClick={() => openPromoteModal(stream.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50/80 px-2.5 py-1.5 text-xs font-semibold text-[#065F46] hover:bg-emerald-100"
                      >
                        <ArrowUpRight size={13} /> Promote
                      </button>
                    )}
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => startEditStream(stream)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil size={13} /> Edit
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={downloadingRosterId === stream.id}
                      onClick={() => void downloadClassList(stream)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {downloadingRosterId === stream.id ? <LoaderCircle size={14} className="animate-spin" /> : <Download size={14} />}
                      Download CSV
                    </button>
                    <a
                      href={`/dashboard/students/roster?streamId=${encodeURIComponent(stream.id)}&print=1`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#065F46] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <Printer size={14} /> Print / Save PDF
                    </a>
                  </div>
                </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {canManage && <section className="glass-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-[#065F46]">
                <Sparkles size={13} /> Smart Register Scan
              </div>
              <h2 className="mt-2 font-bold text-[#0F172A]">Onboard via Book Photo, PDF, Word or CSV</h2>
              <p className="mt-1 text-sm text-slate-600">
                Snap a photo of a handwritten class register or upload a PDF, DOCX, or CSV. Missing classes are created automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={downloadSampleCsv}
              className="inline-flex items-center gap-2 text-sm font-semibold text-[#065F46] hover:underline"
            >
              <Download size={16} /> Sample CSV
            </button>
          </div>
          <form onSubmit={handleSmartScan} className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700">
                Default class / stream <span className="font-normal text-slate-400">(optional)</span>
                <select
                  className={fieldClass}
                  value={scanTargetStreamId}
                  onChange={(event) => setScanTargetStreamId(event.target.value)}
                >
                  <option value="">Auto-detect from document</option>
                  {data.streams.map((stream) => (
                    <option key={stream.id} value={stream.id}>
                      {stream.grade_level} · {stream.stream_name}
                    </option>
                  ))}
                  <option value="__custom__">+ New class / stream (auto-create)</option>
                </select>
              </label>
              <label className="min-w-0 text-sm font-medium text-slate-700">
                Book photo, PDF, DOCX, or CSV
                <input
                  className={`${fieldClass} file:mr-3 file:rounded-md file:border-0 file:bg-emerald-50 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-[#065F46]`}
                  type="file"
                  accept="image/*,.pdf,.docx,.csv,.tsv,.txt,application/pdf,text/csv"
                  required
                  onChange={(event) => setCsvFile(event.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            {scanTargetStreamId === '__custom__' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium text-slate-700">
                  New grade / class
                  <input
                    className={fieldClass}
                    placeholder="e.g. Grade 5 or Form 2"
                    value={scanCustomGrade}
                    onChange={(event) => setScanCustomGrade(event.target.value)}
                  />
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Stream name
                  <input
                    className={fieldClass}
                    placeholder="e.g. East or Main"
                    value={scanCustomStream}
                    onChange={(event) => setScanCustomStream(event.target.value)}
                  />
                </label>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs leading-5 text-slate-500">
                Supports phone photos of exercise books, printed PDFs, Word tables, and flexible CSVs. You can review &amp; edit before saving.
              </p>
              <button
                type="submit"
                disabled={uploading || scanning || !csvFile}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {scanning ? <LoaderCircle size={16} className="animate-spin" /> : <Camera size={16} />}
                {scanning ? 'Extracting learners…' : 'Scan & preview learners'}
              </button>
            </div>
          </form>
        </section>}
      </div>

      <section className="glass-card mt-6 overflow-hidden">
        <div className="flex flex-col gap-4 border-b border-white/70 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-bold text-[#0F172A]">Learner roster</h2>
            <p className="mt-1 text-sm text-slate-500">
              {visibleLearners.length} learner{visibleLearners.length === 1 ? '' : 's'}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="relative block">
              <span className="sr-only">Search learners</span>
              <Search size={16} className="absolute left-3 top-3 text-slate-400" />
              <input
                className="w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#065F46]"
                placeholder="Name or admission no."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <label>
              <span className="sr-only">Filter by stream</span>
              <select
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46]"
                value={streamFilter}
                onChange={(event) => setStreamFilter(event.target.value)}
              >
                <option value="">All streams</option>
                {data.streams.map((stream) => (
                  <option key={stream.id} value={stream.id}>
                    {stream.grade_level} · {stream.stream_name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm text-slate-500">
            <LoaderCircle size={18} className="animate-spin" /> Loading learners…
          </div>
        ) : visibleLearners.length === 0 ? (
          <div className="p-12 text-center">
            <Users size={24} className="mx-auto text-slate-400" />
            <p className="mt-3 text-sm font-semibold text-slate-700">No learners match this view</p>
            <p className="mt-1 text-sm text-slate-500">Add a learner or import your class list.</p>
          </div>
        ) : (
          <>
            {/* Mobile stacked glass learner cards */}
            <div className="divide-y divide-slate-200/60 md:hidden">
              {visibleLearners.map((learner) => (
                <div key={learner.id} className="space-y-2.5 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#0F172A]">
                        {learner.first_name} {learner.last_name}
                      </p>
                      <p className="mt-0.5 font-mono text-xs font-semibold text-[#065F46]">
                        {learner.admission_number}
                      </p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold capitalize ${learner.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                      {learner.status}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <span className="rounded-lg bg-white/80 px-2.5 py-1 font-semibold text-slate-800 ring-1 ring-slate-200/70">
                      {learner.stream ? `${learner.stream.grade_level} · ${learner.stream.stream_name}` : 'Unassigned'}
                    </span>
                    <span className="capitalize">
                      {learner.gender ?? '—'} · {learner.boarding_status}
                    </span>
                  </div>
                  {canManage && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setLeavingCertLearner(learner)}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-xs font-bold text-slate-700 active:scale-95"
                      >
                        <FileCheck2 size={13} /> Leaving Cert
                      </button>
                      {learner.status === 'active' && (
                        <button
                          type="button"
                          onClick={() => void removeLearner(learner, 'withdraw')}
                          className="flex-1 rounded-xl border border-amber-300 bg-amber-50/90 px-3 py-2 text-xs font-bold text-amber-800 active:scale-95"
                        >
                          Withdraw
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void removeLearner(learner, 'delete')}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-red-200 bg-red-50/70 px-3 py-2 text-xs font-bold text-red-700 active:scale-95"
                      >
                        <Trash2 size={13} /> Remove
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Desktop roster table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-5 py-3">Admission no.</th>
                  <th scope="col" className="px-5 py-3">Learner</th>
                  <th scope="col" className="px-5 py-3">Grade / stream</th>
                  <th scope="col" className="px-5 py-3">Gender</th>
                  <th scope="col" className="px-5 py-3">Boarding</th>
                  <th scope="col" className="px-5 py-3">Status</th>
                  {canManage && <th scope="col" className="px-5 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleLearners.map((learner) => (
                  <tr key={learner.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-5 py-3 font-medium text-slate-800">{learner.admission_number}</td>
                    <td className="whitespace-nowrap px-5 py-3 text-slate-700">
                      {learner.first_name} {learner.last_name}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-slate-600">
                      {learner.stream ? `${learner.stream.grade_level} · ${learner.stream.stream_name}` : '—'}
                    </td>
                    <td className="px-5 py-3 text-slate-600">{learner.gender ?? '—'}</td>
                    <td className="px-5 py-3 capitalize text-slate-600">{learner.boarding_status}</td>
                    <td className="px-5 py-3">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-medium capitalize ${learner.status === 'active' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
                        {learner.status}
                      </span>
                    </td>
                    {canManage && (
                      <td className="whitespace-nowrap px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setLeavingCertLearner(learner)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white/80 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <FileCheck2 size={12} /> Leaving Cert
                          </button>
                          {learner.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => void removeLearner(learner, 'withdraw')}
                              className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                            >
                              Withdraw
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void removeLearner(learner, 'delete')}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                          >
                            <Trash2 size={12} /> Remove
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>

      {canManage && learnerModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setLearnerModalOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-learner-title"
            className="my-auto w-full max-w-2xl glass-panel p-6"
          >
            <h2 id="add-learner-title" className="text-xl font-bold text-[#0F172A]">Add learner</h2>
            <p className="mt-1 text-sm text-slate-600">Add a learner to an existing stream.</p>
            <form onSubmit={createLearner} className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700">
                Admission number
                <input className={fieldClass} required maxLength={64} value={learnerForm.admission_number} onChange={(event) => setLearnerForm((current) => ({ ...current, admission_number: event.target.value }))} />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Stream
                <select className={fieldClass} required value={learnerForm.stream_id} onChange={(event) => setLearnerForm((current) => ({ ...current, stream_id: event.target.value }))}>
                  <option value="">Select a stream</option>
                  {data.streams.map((stream) => (
                    <option key={stream.id} value={stream.id}>{stream.grade_level} · {stream.stream_name}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">
                First name
                <input className={fieldClass} required maxLength={120} value={learnerForm.first_name} onChange={(event) => setLearnerForm((current) => ({ ...current, first_name: event.target.value }))} />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Last name
                <input className={fieldClass} required maxLength={120} value={learnerForm.last_name} onChange={(event) => setLearnerForm((current) => ({ ...current, last_name: event.target.value }))} />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Gender
                <select className={fieldClass} value={learnerForm.gender} onChange={(event) => setLearnerForm((current) => ({ ...current, gender: event.target.value }))}>
                  <option value="M">Male</option>
                  <option value="F">Female</option>
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">
                Boarding status
                <select className={fieldClass} value={learnerForm.boarding_status} onChange={(event) => setLearnerForm((current) => ({ ...current, boarding_status: event.target.value }))}>
                  <option value="day">Day</option>
                  <option value="boarding">Boarding</option>
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">
                Guardian name <span className="font-normal text-slate-400">(optional)</span>
                <input className={fieldClass} maxLength={120} value={learnerForm.guardian_name} onChange={(event) => setLearnerForm((current) => ({ ...current, guardian_name: event.target.value }))} />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Guardian phone <span className="font-normal text-slate-400">(optional)</span>
                <input className={fieldClass} type="tel" placeholder="0712345678 or +254712345678" value={learnerForm.guardian_phone} onChange={(event) => setLearnerForm((current) => ({ ...current, guardian_phone: event.target.value }))} />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Student portal email <span className="font-normal text-slate-400">(optional)</span>
                <input className={fieldClass} type="email" value={learnerForm.student_email} onChange={(event) => setLearnerForm((current) => ({ ...current, student_email: event.target.value }))} />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Student portal phone <span className="font-normal text-slate-400">(optional)</span>
                <input className={fieldClass} type="tel" placeholder="0712345678 or +254712345678" value={learnerForm.student_phone} onChange={(event) => setLearnerForm((current) => ({ ...current, student_phone: event.target.value }))} />
              </label>
              <div className="mt-2 flex justify-end gap-3 sm:col-span-2">
                <button type="button" onClick={() => setLearnerModalOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                  Cancel
                </button>
                <button type="submit" disabled={savingLearner} className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">
                  {savingLearner && <LoaderCircle size={16} className="animate-spin" />}
                  Add learner
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {canManage && scanReviewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !syncingDrafts) setScanReviewOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="smart-scan-review-title"
            className="my-auto flex max-h-[90vh] w-full max-w-6xl flex-col rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-[#065F46]">
                  <Sparkles size={13} /> {scannedSourceType}
                </div>
                <h2 id="smart-scan-review-title" className="mt-1.5 text-xl font-bold text-[#0F172A]">
                  Review &amp; Sync {scannedDrafts.length} Extracted Learner{scannedDrafts.length === 1 ? '' : 's'}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Verify names, admission numbers, and classes below. Any missing class/stream will be created automatically when you sync.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setScannedDrafts((current) => [
                    ...current,
                    {
                      admission_number: `ADM-${Date.now().toString().slice(-4)}`,
                      first_name: '',
                      last_name: '',
                      gender: 'M',
                      grade_level: current[0]?.grade_level || 'Grade 5',
                      stream_name: current[0]?.stream_name || 'Main',
                      boarding_status: 'day',
                      guardian_name: '',
                      guardian_phone: '',
                    },
                  ])
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus size={14} /> Add row
              </button>
            </div>

            <div className="mt-4 flex-1 overflow-auto rounded-xl border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Adm No.</th>
                    <th className="px-3 py-2.5">First Name</th>
                    <th className="px-3 py-2.5">Last Name</th>
                    <th className="px-3 py-2.5">Gender</th>
                    <th className="px-3 py-2.5">Grade / Class</th>
                    <th className="px-3 py-2.5">Stream</th>
                    <th className="px-3 py-2.5">Boarding</th>
                    <th className="px-3 py-2.5">Guardian Name</th>
                    <th className="px-3 py-2.5">Guardian Phone</th>
                    <th className="px-3 py-2.5 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {scannedDrafts.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="px-2 py-2">
                        <input
                          className="w-28 rounded border border-slate-300 px-2 py-1.5 text-xs font-medium"
                          value={row.admission_number}
                          onChange={(e) => updateDraft(idx, { admission_number: e.target.value })}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          className="w-28 rounded border border-slate-300 px-2 py-1.5 text-xs"
                          value={row.first_name}
                          onChange={(e) => updateDraft(idx, { first_name: e.target.value })}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          className="w-32 rounded border border-slate-300 px-2 py-1.5 text-xs"
                          value={row.last_name}
                          onChange={(e) => updateDraft(idx, { last_name: e.target.value })}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <select
                          className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                          value={row.gender}
                          onChange={(e) => updateDraft(idx, { gender: e.target.value as 'M' | 'F' })}
                        >
                          <option value="M">M</option>
                          <option value="F">F</option>
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <input
                          className="w-24 rounded border border-slate-300 px-2 py-1.5 text-xs"
                          value={row.grade_level}
                          onChange={(e) => updateDraft(idx, { grade_level: e.target.value })}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          className="w-24 rounded border border-slate-300 px-2 py-1.5 text-xs"
                          value={row.stream_name}
                          onChange={(e) => updateDraft(idx, { stream_name: e.target.value })}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <select
                          className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                          value={row.boarding_status}
                          onChange={(e) =>
                            updateDraft(idx, { boarding_status: e.target.value as 'day' | 'boarding' })
                          }
                        >
                          <option value="day">Day</option>
                          <option value="boarding">Boarding</option>
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <input
                          className="w-32 rounded border border-slate-300 px-2 py-1.5 text-xs"
                          placeholder="Optional"
                          value={row.guardian_name}
                          onChange={(e) => updateDraft(idx, { guardian_name: e.target.value })}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          className="w-32 rounded border border-slate-300 px-2 py-1.5 text-xs"
                          placeholder="+2547..."
                          value={row.guardian_phone}
                          onChange={(e) => updateDraft(idx, { guardian_phone: e.target.value })}
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => removeDraft(idx)}
                          aria-label="Remove learner row"
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
              <p className="text-xs text-slate-500">
                Tip: If a guardian phone is entered without a name, Somaa fills in &ldquo;Parent of [First Name]&rdquo; automatically.
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  disabled={syncingDrafts}
                  onClick={() => setScanReviewOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={syncingDrafts || scannedDrafts.length === 0}
                  onClick={() => void syncScannedDrafts()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {syncingDrafts ? <LoaderCircle size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                  {syncingDrafts
                    ? 'Syncing to roster…'
                    : `Sync ${scannedDrafts.length} learner${scannedDrafts.length === 1 ? '' : 's'} to roster`}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
      {promoteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPromoteOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="promote-class-title"
            className="glass-panel my-auto w-full max-w-2xl p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-[#065F46]">
                  <Award size={13} /> End-of-Year Rollover
                </span>
                <h2 id="promote-class-title" className="mt-2 text-xl font-bold text-[#0F172A]">
                  Promote or Graduate Class
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Move learners to the next grade/stream or mark final-year candidates as Graduated / Alumni.
                </p>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <label className="text-xs font-semibold text-slate-700">
                1. Current Class / Stream
                <select
                  className={fieldClass}
                  value={promoteFromId}
                  onChange={(e) => handlePromoteSourceChange(e.target.value)}
                >
                  {promotableStreams.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.grade_level} · {s.stream_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-semibold text-slate-700">
                2. Rollover Action
                <select
                  className={fieldClass}
                  value={promoteAction}
                  onChange={(e) => setPromoteAction(e.target.value as 'promote' | 'graduate')}
                >
                  <option value="promote">Promote to Next Stream</option>
                  <option value="graduate">Graduate Cohort (Alumni)</option>
                </select>
              </label>

              {promoteAction === 'promote' ? (
                <label className="text-xs font-semibold text-slate-700">
                  3. Destination Stream
                  <select
                    className={fieldClass}
                    value={promoteToId}
                    onChange={(e) => setPromoteToId(e.target.value)}
                  >
                    <option value="">Choose target stream</option>
                    {data.streams
                      .filter((s) => s.id !== promoteFromId)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.grade_level} · {s.stream_name}
                        </option>
                      ))}
                  </select>
                </label>
              ) : (
                <div className="flex items-end pb-2 text-xs font-medium text-amber-800">
                  Graduated learners move to Alumni and free up active billing seats.
                </div>
              )}
            </div>

            {(() => {
              const sourceLearners = data.learners.filter(
                (l) => l.stream_id === promoteFromId && l.status === 'active',
              );
              const allChecked =
                sourceLearners.length > 0 &&
                sourceLearners.every((l) => promoteSelectedIds.includes(l.id));

              return (
                <div className="mt-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700">
                      {promoteSelectedIds.length} of {sourceLearners.length} learners selected
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPromoteSelectedIds(allChecked ? [] : sourceLearners.map((l) => l.id))
                      }
                      className="font-semibold text-[#065F46] hover:underline"
                    >
                      {allChecked ? 'Unselect all' : 'Select all'}
                    </button>
                  </div>

                  <div className="mt-2 max-h-60 divide-y divide-slate-200/70 overflow-y-auto rounded-xl border border-white/80 bg-white/75">
                    {sourceLearners.length === 0 ? (
                      <p className="p-6 text-center text-xs text-slate-500">
                        No active learners in this stream.
                      </p>
                    ) : (
                      sourceLearners.map((l) => {
                        const checked = promoteSelectedIds.includes(l.id);
                        return (
                          <label
                            key={l.id}
                            className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-white"
                          >
                            <div className="flex items-center gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setPromoteSelectedIds((prev) =>
                                    checked ? prev.filter((id) => id !== l.id) : [...prev, l.id],
                                  )
                                }
                                className="h-4 w-4 rounded border-slate-300 text-[#065F46] focus:ring-[#065F46]"
                              />
                              <span className="font-bold text-slate-800">
                                {l.first_name} {l.last_name}
                              </span>
                            </div>
                            <span className="font-mono text-slate-500">{l.admission_number}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })()}

            <div className="mt-5 flex flex-wrap justify-end gap-3 border-t border-slate-200/70 pt-4">
              <button
                type="button"
                disabled={promoting}
                onClick={() => setPromoteOpen(false)}
                className="rounded-xl border border-slate-300 bg-white/80 px-4 py-2.5 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  promoting ||
                  !promoteSelectedIds.length ||
                  (promoteAction === 'promote' && !promoteToId)
                }
                onClick={() => void submitBulkPromotion()}
                className="inline-flex items-center gap-2 rounded-xl bg-[#065F46] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50"
              >
                {promoting ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowUpRight size={16} />}
                {promoting
                  ? 'Processing…'
                  : promoteAction === 'promote'
                    ? `Promote ${promoteSelectedIds.length} Learner${promoteSelectedIds.length === 1 ? '' : 's'}`
                    : `Graduate ${promoteSelectedIds.length} Learner${promoteSelectedIds.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </section>
        </div>
      )}

      {leavingCertLearner && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-sm"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setLeavingCertLearner(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            className="my-auto w-full max-w-2xl rounded-2xl border-2 border-slate-300 bg-white p-8 shadow-2xl print:border-slate-900 print:shadow-none"
          >
            <div className="border-b-2 border-[#065F46] pb-4 text-center">
              <p className="text-xs font-bold uppercase tracking-widest text-[#D97706]">Republic of Kenya · Ministry of Education</p>
              <h2 className="mt-1 text-2xl font-extrabold uppercase tracking-wide text-[#0F172A]">
                School Leaving &amp; Transfer Certificate
              </h2>
              <p className="mt-1 text-xs text-slate-500">Issued on {new Date().toLocaleDateString('en-KE')}</p>
            </div>

            <div className="mt-6 space-y-3 text-sm leading-relaxed text-slate-800">
              <p>
                This is to certify that{' '}
                <strong className="uppercase underline">
                  {leavingCertLearner.first_name} {leavingCertLearner.last_name}
                </strong>{' '}
                (Admission No. <strong className="font-mono">{leavingCertLearner.admission_number}</strong>
                {leavingCertLearner.nemis_upi ? `, NEMIS/UPI: ${leavingCertLearner.nemis_upi}` : ''}) was a bona fide learner at this institution.
              </p>
              <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                <div>
                  <span className="text-xs font-semibold uppercase text-slate-500">Last Class / Stream</span>
                  <p className="font-bold text-slate-900">
                    {leavingCertLearner.stream
                      ? `${leavingCertLearner.stream.grade_level} · ${leavingCertLearner.stream.stream_name}`
                      : '—'}
                  </p>
                </div>
                <div>
                  <span className="text-xs font-semibold uppercase text-slate-500">Enrollment Status</span>
                  <p className="font-bold capitalize text-slate-900">{leavingCertLearner.status}</p>
                </div>
              </div>
              <label className="block text-xs font-semibold uppercase text-slate-600 print:hidden">
                Conduct &amp; Character Remarks (editable before printing)
                <textarea
                  rows={2}
                  className={fieldClass}
                  value={leavingRemarks}
                  onChange={(e) => setLeavingRemarks(e.target.value)}
                />
              </label>
              <p className="hidden print:block">
                <strong>Conduct &amp; Character:</strong> {leavingRemarks}
              </p>
            </div>

            <div className="mt-12 grid grid-cols-2 gap-10 text-center text-xs text-slate-700">
              <div>
                <div className="h-8 border-b border-slate-500" />
                <p className="mt-2 font-bold">Head Teacher / Principal Signature &amp; Stamp</p>
              </div>
              <div>
                <div className="h-8 border-b border-slate-500" />
                <p className="mt-2 font-bold">Date</p>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-3 border-t border-slate-200 pt-4 print:hidden">
              <button
                type="button"
                onClick={() => setLeavingCertLearner(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-xl bg-[#065F46] px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                <Printer size={16} /> Print / Save PDF
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}