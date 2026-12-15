'use client';

import {
  CalendarClock,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  LoaderCircle,
  Lock,
  Pencil,
  Plus,
  Upload,
  X,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  UserPlus,
  Users,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';

type SlotType = 'lesson' | 'break' | 'lunch' | 'assembly' | 'clubs' | 'games';
type AvailabilityWindow = 'any' | 'morning_only' | 'afternoon_only';
type PrintPackMode = 'current' | 'all_classes' | 'all_teachers';

interface Stream {
  id: string;
  grade_level: string;
  stream_name: string;
  class_teacher_id?: string | null;
}

interface Teacher {
  id: string;
  full_name: string;
  role: string;
  tsc_number: string | null;
}

interface BellSlot {
  id: string;
  day_of_week: number;
  period_index: number;
  start_time: string;
  end_time: string;
  label: string;
  slot_type: SlotType;
  teacher_id: string | null;
  notes: string | null;
}

interface SubjectLoad {
  id: string;
  stream_id: string;
  subject_name: string;
  teacher_id: string;
  lessons_per_week: number;
  double_lessons: number;
  preferred_room: string | null;
  availability_window?: AvailabilityWindow;
  unavailable_days?: number[];
}

interface TimetableEntry {
  id: string;
  day_of_week: number;
  period_index: number;
  stream_id: string;
  subject_name: string;
  teacher_id: string;
  room_name: string | null;
  is_locked: boolean;
}

interface UnplacedReport {
  stream_id: string;
  subject_name: string;
  teacher_id: string;
  missing_lessons: number;
  reason: string;
}

interface ScanBellRow {
  day_of_week: number;
  period_index: number;
  start_time: string;
  end_time: string;
  label: string;
  slot_type: SlotType;
}

interface ScanEntryRow {
  grade_level: string;
  stream_name: string;
  day_of_week: number;
  period_index: number;
  subject_name: string;
  teacher_name: string;
  teacher_id: string;
  room_name: string;
}

interface ScanLoadRow {
  grade_level: string;
  stream_name: string;
  subject_name: string;
  teacher_name: string;
  teacher_id: string;
  lessons_per_week: number;
  double_lessons: number;
  preferred_room: string;
  availability_window: AvailabilityWindow;
  unavailable_days: number[];
}

const DAYS: Array<{ value: number; label: string; short: string }> = [
  { value: 1, label: 'Monday', short: 'Mon' },
  { value: 2, label: 'Tuesday', short: 'Tue' },
  { value: 3, label: 'Wednesday', short: 'Wed' },
  { value: 4, label: 'Thursday', short: 'Thu' },
  { value: 5, label: 'Friday', short: 'Fri' },
  { value: 6, label: 'Saturday', short: 'Sat' },
];

const AVAILABILITY_LABELS: Record<AvailabilityWindow, string> = {
  any: 'Any Time (Full Day)',
  morning_only: 'Morning Only (Before Lunch)',
  afternoon_only: 'Afternoon Only (After Lunch)',
};

const SLOT_TYPE_META: Record<SlotType, { label: string; badge: string }> = {
  lesson: { label: 'Teaching Lesson', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  break: { label: 'Tea / Short Break', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  lunch: { label: 'Lunch Break', badge: 'bg-orange-50 text-orange-800 border-orange-200' },
  assembly: { label: 'Assembly / Prep', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
  clubs: { label: 'Clubs & Societies', badge: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  games: { label: 'Games & Sports', badge: 'bg-sky-50 text-sky-800 border-sky-200' },
};

const fieldClass =
  'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

function fmtTime(t: string) {
  return t.slice(0, 5);
}

export default function TimetablePage() {
  const [schoolName, setSchoolName] = useState('School');
  const [canManage, setCanManage] = useState(false);
  const [currentUserId, setCurrentUserId] = useState('');
  const [role, setRole] = useState('');
  const [streams, setStreams] = useState<Stream[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [bellSlots, setBellSlots] = useState<BellSlot[]>([]);
  const [loads, setLoads] = useState<SubjectLoad[]>([]);
  const [entries, setEntries] = useState<TimetableEntry[]>([]);

  const [tab, setTab] = useState<'grid' | 'bell' | 'loads' | 'relief'>('grid');
  const [viewMode, setViewMode] = useState<'stream' | 'teacher' | 'master'>('stream');
  const [printPackMode, setPrintPackMode] = useState<PrintPackMode>('current');
  const [selectedStreamId, setSelectedStreamId] = useState('');
  const [selectedTeacherId, setSelectedTeacherId] = useState('');
  const [masterDay, setMasterDay] = useState(1);
  const [fillFullWeek, setFillFullWeek] = useState(true);

  const [bellDay, setBellDay] = useState(1);
  const [bellPeriod, setBellPeriod] = useState(1);
  const [bellStart, setBellStart] = useState('08:00');
  const [bellEnd, setBellEnd] = useState('08:40');
  const [bellLabel, setBellLabel] = useState('Lesson 1');
  const [bellType, setBellType] = useState<SlotType>('lesson');
  const [bellTeacherId, setBellTeacherId] = useState('');
  const [bellNotes, setBellNotes] = useState('');

  const [loadStreamId, setLoadStreamId] = useState('');
  const [loadSubject, setLoadSubject] = useState('');
  const [loadTeacherId, setLoadTeacherId] = useState('');
  const [loadWeekly, setLoadWeekly] = useState(5);
  const [loadDoubles, setLoadDoubles] = useState(0);
  const [loadRoom, setLoadRoom] = useState('');
  const [loadAvailability, setLoadAvailability] = useState<AvailabilityWindow>('any');
  const [loadUnavailDays, setLoadUnavailDays] = useState<number[]>([]);

  const [showNewTeacher, setShowNewTeacher] = useState(false);
  const [newTeacherName, setNewTeacherName] = useState('');
  const [newTeacherEmail, setNewTeacherEmail] = useState('');
  const [newTeacherPhone, setNewTeacherPhone] = useState('');
  const [newTeacherTsc, setNewTeacherTsc] = useState('');

  const [reliefDay, setReliefDay] = useState(1);
  const [reliefPeriod, setReliefPeriod] = useState(2);

  const [scanFile, setScanFile] = useState<File | null>(null);
  const [scanDefaultStreamId, setScanDefaultStreamId] = useState('');
  const [scanning, setScanning] = useState(false);
  const [syncingScan, setSyncingScan] = useState(false);
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [scanModalTab, setScanModalTab] = useState<'loads' | 'entries' | 'bell'>('loads');
  const [scanBellRows, setScanBellRows] = useState<ScanBellRow[]>([]);
  const [scanLoadRows, setScanLoadRows] = useState<ScanLoadRow[]>([]);
  const [scanEntryRows, setScanEntryRows] = useState<ScanEntryRow[]>([]);
  const [replaceExistingBell, setReplaceExistingBell] = useState(false);
  const [replaceExistingLoads, setReplaceExistingLoads] = useState(false);
  const [replaceExistingEntries, setReplaceExistingEntries] = useState(false);

  const [editingCell, setEditingCell] = useState<{
    id?: string;
    stream_id: string;
    day_of_week: number;
    period_index: number;
    subject_name: string;
    teacher_id: string;
    room_name: string;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [unplaced, setUnplaced] = useState<UnplacedReport[]>([]);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/dashboard/timetable');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load timetable.');

      setSchoolName(result.schoolName || 'School');
      setCanManage(result.canManage);
      setCurrentUserId(result.currentUserId);
      setRole(result.role);
      setStreams(result.streams ?? []);
      setTeachers(result.teachers ?? []);
      setBellSlots(result.bellSlots ?? []);
      setLoads(result.loads ?? []);
      setEntries(result.entries ?? []);

      if (result.streams?.length) {
        const populatedStream = result.streams.find((s: Stream) =>
          (result.entries ?? []).some((e: TimetableEntry) => e.stream_id === s.id),
        );
        if (!selectedStreamId) {
          setSelectedStreamId((populatedStream ?? result.streams[0]).id);
        }
        if (!loadStreamId) {
          setLoadStreamId(result.streams[0].id);
        }
      }
      if (result.role === 'teacher' && result.currentUserId) {
        setViewMode('teacher');
        setSelectedTeacherId(result.currentUserId);
      } else if (result.teachers?.length && !selectedTeacherId) {
        setSelectedTeacherId(result.teachers[0].id);
      }
      if (result.teachers?.length && !loadTeacherId) {
        setLoadTeacherId(result.teachers[0].id);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not load timetable.');
    } finally {
      setLoading(false);
    }
  }, [loadStreamId, loadTeacherId, selectedStreamId, selectedTeacherId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const streamMap = useMemo(() => new Map(streams.map((s) => [s.id, s])), [streams]);
  const teacherMap = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);

  const activeDays = useMemo(() => {
    const present = new Set(bellSlots.map((b) => b.day_of_week));
    return present.size > 0 ? DAYS.filter((d) => present.has(d.value)) : DAYS.slice(0, 5);
  }, [bellSlots]);

  const periodNumbers = useMemo(() => {
    return [...new Set(bellSlots.map((b) => b.period_index))].sort((a, b) => a - b);
  }, [bellSlots]);

  async function postAction(body: Record<string, unknown>, successMsg?: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/timetable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Timetable action failed.');
      if (successMsg) setNotice(successMsg);
      await loadWorkspace();
      return result;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Timetable action failed.');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function runSmartTimetableScan() {
    if (!scanFile) {
      setError('Choose a timetable photo, PDF, Word doc, or CSV first.');
      return;
    }
    setScanning(true);
    setError('');
    setNotice('');
    try {
      const formData = new FormData();
      formData.append('file', scanFile);
      const chosenStream = streams.find((s) => s.id === scanDefaultStreamId);
      if (chosenStream) {
        formData.append('defaultGrade', chosenStream.grade_level);
        formData.append('defaultStream', chosenStream.stream_name);
      }

      const response = await fetch('/api/dashboard/timetable/smart-scan', {
        method: 'POST',
        body: formData,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not scan timetable file.');

      const mappedEntries: ScanEntryRow[] = (result.entries ?? []).map((item: Record<string, unknown>) => {
        const rawTeacher = String(item.teacher_name ?? '').trim();
        const cleanTeacher = rawTeacher.toLowerCase().replace(/^(mr|mrs|ms|miss|tr|teacher|prof|dr)\.?\s+/i, '');
        const matchedTeacher = cleanTeacher
          ? teachers.find((t) => t.full_name.toLowerCase().includes(cleanTeacher))
          : undefined;
        return {
          grade_level: String(item.grade_level ?? 'Grade 1'),
          stream_name: String(item.stream_name ?? 'A'),
          day_of_week: Number(item.day_of_week ?? 1),
          period_index: Number(item.period_index ?? 1),
          subject_name: String(item.subject_name ?? ''),
          teacher_name: rawTeacher,
          teacher_id: matchedTeacher?.id ?? '',
          room_name: String(item.room_name ?? ''),
        };
      });

      const mappedLoads: ScanLoadRow[] = (result.subjectLoads ?? []).map((item: Record<string, unknown>) => {
        const rawTeacher = String(item.teacher_name ?? '').trim();
        const cleanTeacher = rawTeacher.toLowerCase().replace(/^(mr|mrs|ms|miss|tr|teacher|prof|dr)\.?\s+/i, '');
        const matchedTeacher = cleanTeacher
          ? teachers.find((t) => t.full_name.toLowerCase().includes(cleanTeacher))
          : undefined;
        return {
          grade_level: String(item.grade_level ?? 'Grade 1'),
          stream_name: String(item.stream_name ?? 'A'),
          subject_name: String(item.subject_name ?? ''),
          teacher_name: rawTeacher,
          teacher_id: matchedTeacher?.id ?? '',
          lessons_per_week: Number(item.lessons_per_week ?? 5),
          double_lessons: Number(item.double_lessons ?? 0),
          preferred_room: String(item.preferred_room ?? ''),
          availability_window: (item.availability_window as AvailabilityWindow) || 'any',
          unavailable_days: Array.isArray(item.unavailable_days) ? (item.unavailable_days as number[]) : [],
        };
      });

      setScanBellRows(result.bellSlots ?? []);
      setScanLoadRows(mappedLoads);
      setScanEntryRows(mappedEntries);
      setScanModalTab(
        mappedEntries.length > 0 ? 'entries' : mappedLoads.length > 0 ? 'loads' : 'bell',
      );
      setScanModalOpen(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Smart timetable scan failed.');
    } finally {
      setScanning(false);
    }
  }

  async function syncScannedTimetable() {
    setSyncingScan(true);
    setError('');
    try {
      const response = await fetch('/api/dashboard/timetable/smart-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          replaceExistingBell,
          replaceExistingLoads,
          replaceExistingEntries,
          bellSlots: scanBellRows,
          subjectLoads: scanLoadRows.filter((r) => r.subject_name.trim().length > 0),
          entries: scanEntryRows.filter((r) => r.subject_name.trim().length > 0),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save scanned timetable.');

      setScanModalOpen(false);
      setScanFile(null);
      setTab(result.savedEntries > 0 ? 'grid' : result.savedLoads > 0 ? 'loads' : 'bell');
      setNotice(
        `Synced ${result.savedBellSlots} bell slot(s), ${result.savedLoads ?? 0} subject allocation(s), and ${result.savedEntries} grid lesson(s). You can edit any row or click Auto-Generate Timetable anytime.`,
      );
      await loadWorkspace();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save scanned timetable.');
    } finally {
      setSyncingScan(false);
    }
  }

  async function saveEditedCell(event: FormEvent) {
    event.preventDefault();
    if (!editingCell) return;
    const res = await postAction(
      {
        action: 'save_entry',
        stream_id: editingCell.stream_id,
        day_of_week: editingCell.day_of_week,
        period_index: editingCell.period_index,
        subject_name: editingCell.subject_name,
        teacher_id: editingCell.teacher_id || teachers[0]?.id || currentUserId,
        room_name: editingCell.room_name || null,
        is_locked: true,
      },
      'Timetable slot updated.',
    );
    if (res?.ok) setEditingCell(null);
  }

  async function generateTimetable() {
    setBusy(true);
    setError('');
    setNotice('');
    setUnplaced([]);
    try {
      const response = await fetch('/api/dashboard/timetable/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preserveLocked: true, fillFullWeek }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not generate timetable.');

      setUnplaced(result.unplaced ?? []);
      setNotice(
        `Generated ${result.stats.totalPlaced} total periods (${result.stats.totalRequested} core subject lessons) with 0 teacher or stream collisions.`,
      );
      setTab('grid');
      await loadWorkspace();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not generate timetable.');
    } finally {
      setBusy(false);
    }
  }

  function submitBellSlot(event: FormEvent) {
    event.preventDefault();
    void postAction(
      {
        action: 'save_bell_slot',
        slot: {
          day_of_week: bellDay,
          period_index: bellPeriod,
          start_time: bellStart,
          end_time: bellEnd,
          label: bellLabel,
          slot_type: bellType,
          teacher_id: bellTeacherId || null,
          notes: bellNotes || null,
        },
      },
      'Bell schedule slot saved.',
    );
  }

  function submitSubjectLoad(event: FormEvent) {
    event.preventDefault();
    void postAction(
      {
        action: 'save_load',
        stream_id: loadStreamId,
        subject_name: loadSubject,
        teacher_id: loadTeacherId,
        lessons_per_week: Number(loadWeekly),
        double_lessons: Number(loadDoubles),
        preferred_room: loadRoom || null,
        availability_window: loadAvailability,
        unavailable_days: loadUnavailDays,
      },
      `Saved ${loadSubject} (${loadWeekly} lessons/week).`,
    );
    setLoadSubject('');
    setLoadRoom('');
  }

  async function submitNewTeacher(event: FormEvent) {
    event.preventDefault();
    const res = await postAction({
      action: 'quick_add_teacher',
      full_name: newTeacherName,
      email: newTeacherEmail,
      phone: newTeacherPhone,
      tsc_number: newTeacherTsc || null,
    });
    if (res?.ok && res.teacherId) {
      setLoadTeacherId(res.teacherId);
      setNotice(
        `Added ${newTeacherName} (Temp password: ${res.tempPassword}). Assign their subjects below and click Auto-Generate.`,
      );
      setNewTeacherName('');
      setNewTeacherEmail('');
      setNewTeacherPhone('');
      setNewTeacherTsc('');
      setShowNewTeacher(false);
    }
  }

  function toggleUnavailDay(dayVal: number) {
    setLoadUnavailDays((prev) =>
      prev.includes(dayVal) ? prev.filter((d) => d !== dayVal) : [...prev, dayVal],
    );
  }

  function triggerPrint(mode: PrintPackMode) {
    setPrintPackMode(mode);
    setTimeout(() => {
      window.print();
    }, 80);
  }

  function buildWeeklyRowsForStream(stream: Stream): string[][] {
    const classTeacher = stream.class_teacher_id ? teacherMap.get(stream.class_teacher_id)?.full_name : '';
    const rows: string[][] = [
      [`${schoolName} — CLASS TIMETABLE: ${stream.grade_level} ${stream.stream_name}${classTeacher ? ` (Class Teacher: ${classTeacher})` : ''}`],
      ['Period', 'Time', ...activeDays.map((d) => d.label)],
    ];

    for (const period of periodNumbers) {
      const sample = bellSlots.find((b) => b.period_index === period);
      const row = [
        sample?.label ?? `Period ${period}`,
        sample ? `${fmtTime(sample.start_time)}-${fmtTime(sample.end_time)}` : '',
      ];

      for (const day of activeDays) {
        const bell = bellSlots.find((b) => b.day_of_week === day.value && b.period_index === period);
        if (!bell) {
          row.push('');
          continue;
        }
        if (bell.slot_type !== 'lesson') {
          const duty = bell.teacher_id ? teacherMap.get(bell.teacher_id)?.full_name : '';
          row.push(duty ? `${bell.label} (${duty})` : bell.label);
          continue;
        }
        const entry = entries.find(
          (e) => e.day_of_week === day.value && e.period_index === period && e.stream_id === stream.id,
        );
        if (!entry) {
          row.push('');
        } else {
          const tName = teacherMap.get(entry.teacher_id)?.full_name ?? '';
          row.push(`${entry.subject_name} (${tName}${entry.room_name ? ` - ${entry.room_name}` : ''})`);
        }
      }
      rows.push(row);
    }
    return rows;
  }

  function buildWeeklyRowsForTeacher(teacher: Teacher): string[][] {
    const rows: string[][] = [
      [`${schoolName} — TEACHER TIMETABLE: ${teacher.full_name}${teacher.tsc_number ? ` (${teacher.tsc_number})` : ''}`],
      ['Period', 'Time', ...activeDays.map((d) => d.label)],
    ];

    for (const period of periodNumbers) {
      const sample = bellSlots.find((b) => b.period_index === period);
      const row = [
        sample?.label ?? `Period ${period}`,
        sample ? `${fmtTime(sample.start_time)}-${fmtTime(sample.end_time)}` : '',
      ];

      for (const day of activeDays) {
        const bell = bellSlots.find((b) => b.day_of_week === day.value && b.period_index === period);
        if (!bell) {
          row.push('');
          continue;
        }
        if (bell.slot_type !== 'lesson') {
          row.push(bell.teacher_id === teacher.id ? `${bell.label} (ON DUTY)` : bell.label);
          continue;
        }
        const entry = entries.find(
          (e) => e.day_of_week === day.value && e.period_index === period && e.teacher_id === teacher.id,
        );
        if (!entry) {
          row.push('Free Period');
        } else {
          const st = streamMap.get(entry.stream_id);
          row.push(`${entry.subject_name} — ${st ? `${st.grade_level} ${st.stream_name}` : 'Class'}${entry.room_name ? ` (${entry.room_name})` : ''}`);
        }
      }
      rows.push(row);
    }
    return rows;
  }

  function exportCsvFile(rows: string[][], filename: string) {
    const csvContent = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  function downloadCurrentCsv() {
    if (!bellSlots.length) return;
    if (viewMode === 'stream') {
      const st = streamMap.get(selectedStreamId);
      if (!st) return;
      const slug = `${st.grade_level}-${st.stream_name}`.toLowerCase().replace(/\s+/g, '-');
      exportCsvFile(buildWeeklyRowsForStream(st), `${slug}-timetable.csv`);
    } else if (viewMode === 'teacher') {
      const tr = teacherMap.get(selectedTeacherId);
      if (!tr) return;
      const slug = tr.full_name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      exportCsvFile(buildWeeklyRowsForTeacher(tr), `${slug}-timetable.csv`);
    } else {
      const dayLabel = activeDays.find((d) => d.value === masterDay)?.label ?? 'Day';
      const rows: string[][] = [
        [`${schoolName} - Master School Timetable (${dayLabel})`],
        ['Time', 'Period', ...streams.map((s) => `${s.grade_level} ${s.stream_name}`)],
      ];
      for (const period of periodNumbers) {
        const bell = bellSlots.find((b) => b.day_of_week === masterDay && b.period_index === period);
        if (!bell) continue;
        if (bell.slot_type !== 'lesson') {
          rows.push([`${fmtTime(bell.start_time)}-${fmtTime(bell.end_time)}`, bell.label, ...streams.map(() => bell.label)]);
          continue;
        }
        const row = [`${fmtTime(bell.start_time)}-${fmtTime(bell.end_time)}`, bell.label];
        for (const stream of streams) {
          const entry = entries.find((e) => e.day_of_week === masterDay && e.period_index === period && e.stream_id === stream.id);
          row.push(entry ? `${entry.subject_name} (${teacherMap.get(entry.teacher_id)?.full_name ?? ''})` : '');
        }
        rows.push(row);
      }
      exportCsvFile(rows, `master-timetable-${dayLabel.toLowerCase()}.csv`);
    }
  }

  function downloadAllClassesCsv() {
    const allRows: string[][] = [];
    streams.forEach((st, idx) => {
      if (idx > 0) allRows.push([]);
      allRows.push(...buildWeeklyRowsForStream(st));
    });
    exportCsvFile(allRows, 'all-classes-weekly-timetables.csv');
  }

  function downloadAllTeachersCsv() {
    const allRows: string[][] = [];
    teachers.forEach((tr, idx) => {
      if (idx > 0) allRows.push([]);
      allRows.push(...buildWeeklyRowsForTeacher(tr));
    });
    exportCsvFile(allRows, 'all-teachers-weekly-timetables.csv');
  }

  const reliefAnalysis = useMemo(() => {
    const busyTeacherIds = new Set<string>();
    const teachingDetails = new Map<string, string>();

    for (const e of entries) {
      if (e.day_of_week === reliefDay && e.period_index === reliefPeriod) {
        busyTeacherIds.add(e.teacher_id);
        const st = streamMap.get(e.stream_id);
        teachingDetails.set(
          e.teacher_id,
          `${e.subject_name} (${st ? `${st.grade_level} ${st.stream_name}` : 'Class'})`,
        );
      }
    }
    for (const b of bellSlots) {
      if (b.day_of_week === reliefDay && b.period_index === reliefPeriod && b.teacher_id) {
        busyTeacherIds.add(b.teacher_id);
        teachingDetails.set(b.teacher_id, `${b.label} (${b.slot_type})`);
      }
    }

    const freeTeachers = teachers.filter((t) => !busyTeacherIds.has(t.id));
    const busyTeachers = teachers
      .filter((t) => busyTeacherIds.has(t.id))
      .map((t) => ({ ...t, assignment: teachingDetails.get(t.id) ?? 'Assigned' }));

    return { freeTeachers, busyTeachers };
  }, [bellSlots, entries, reliefDay, reliefPeriod, streamMap, teachers]);

  const totalWeeklyLessons = useMemo(
    () => loads.reduce((sum, l) => sum + l.lessons_per_week, 0),
    [loads],
  );

  const activeStream = streamMap.get(selectedStreamId);
  const activeStreamClassTeacher = activeStream?.class_teacher_id
    ? teacherMap.get(activeStream.class_teacher_id)
    : null;
  const activeTeacher = teacherMap.get(selectedTeacherId);

  function renderWeeklyTableForStream(stream: Stream, interactive: boolean) {
    return (
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white print:rounded-none print:border-slate-900">
        <table className="min-w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 print:border-slate-900">
              <th className="w-36 px-3 py-2.5 font-bold">Period &amp; Time</th>
              {activeDays.map((day) => (
                <th key={day.value} className="px-3 py-2.5 font-bold">
                  {day.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 print:divide-slate-400">
            {periodNumbers.map((period) => {
              const sampleBell =
                bellSlots.find((b) => b.day_of_week === activeDays[0]?.value && b.period_index === period) ??
                bellSlots.find((b) => b.period_index === period);

              return (
                <tr key={period} className="hover:bg-slate-50/50">
                  <td className="whitespace-nowrap bg-slate-50/50 px-3 py-2 font-semibold text-slate-800">
                    <div>{sampleBell?.label ?? `Period ${period}`}</div>
                    {sampleBell && (
                      <div className="text-[11px] font-normal text-slate-500">
                        {fmtTime(sampleBell.start_time)}–{fmtTime(sampleBell.end_time)}
                      </div>
                    )}
                  </td>
                  {activeDays.map((day) => {
                    const bell = bellSlots.find(
                      (b) => b.day_of_week === day.value && b.period_index === period,
                    );
                    if (!bell) {
                      return (
                        <td key={day.value} className="px-3 py-2 text-slate-400">
                          —
                        </td>
                      );
                    }

                    if (bell.slot_type !== 'lesson') {
                      const dutyTeacher = bell.teacher_id ? teacherMap.get(bell.teacher_id) : null;
                      return (
                        <td key={day.value} className="px-3 py-2 align-top">
                          <div className={`rounded-lg border px-2.5 py-1.5 ${SLOT_TYPE_META[bell.slot_type].badge}`}>
                            <div className="font-bold">{bell.label}</div>
                            {dutyTeacher && (
                              <div className="mt-0.5 text-[10px]">Patron: {dutyTeacher.full_name}</div>
                            )}
                          </div>
                        </td>
                      );
                    }

                    const entry = entries.find(
                      (e) =>
                        e.day_of_week === day.value &&
                        e.period_index === period &&
                        e.stream_id === stream.id,
                    );

                    if (!entry) {
                      return (
                        <td key={day.value} className="px-3 py-2 text-slate-400">
                          {interactive && canManage ? (
                            <button
                              type="button"
                              onClick={() =>
                                setEditingCell({
                                  stream_id: stream.id,
                                  day_of_week: day.value,
                                  period_index: period,
                                  subject_name: '',
                                  teacher_id: teachers[0]?.id ?? currentUserId,
                                  room_name: '',
                                })
                              }
                              className="print:hidden inline-flex items-center gap-1 rounded border border-dashed border-slate-300 px-2 py-1 text-[11px] text-slate-500 hover:border-[#065F46] hover:text-[#065F46]"
                            >
                              <Plus size={11} /> Add lesson
                            </button>
                          ) : (
                            'Assign subjects in Tab 2'
                          )}
                        </td>
                      );
                    }

                    const teacher = teacherMap.get(entry.teacher_id);

                    return (
                      <td key={day.value} className="px-3 py-2 align-top">
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 p-2 print:border-slate-300 print:bg-white">
                          <div className="flex items-start justify-between gap-1">
                            <span className="font-bold text-[#0F172A]">{entry.subject_name}</span>
                            {interactive && canManage && (
                              <div className="print:hidden flex items-center gap-1">
                                <button
                                  type="button"
                                  title="Edit subject, teacher, or room"
                                  onClick={() =>
                                    setEditingCell({
                                      id: entry.id,
                                      stream_id: entry.stream_id,
                                      day_of_week: entry.day_of_week,
                                      period_index: entry.period_index,
                                      subject_name: entry.subject_name,
                                      teacher_id: entry.teacher_id,
                                      room_name: entry.room_name ?? '',
                                    })
                                  }
                                  className="text-slate-500 hover:text-[#065F46]"
                                >
                                  <Pencil size={12} />
                                </button>
                                <button
                                  type="button"
                                  title={entry.is_locked ? 'Unlock slot' : 'Lock slot before re-generating'}
                                  onClick={() =>
                                    void postAction({
                                      action: 'toggle_lock',
                                      id: entry.id,
                                      is_locked: !entry.is_locked,
                                    })
                                  }
                                  className="text-slate-500 hover:text-slate-900"
                                >
                                  {entry.is_locked ? <Lock size={12} /> : <Unlock size={12} />}
                                </button>
                              </div>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-700">
                            {teacher?.full_name ?? 'Teacher'}
                          </div>
                          {entry.room_name && (
                            <div className="mt-0.5 text-[10px] font-semibold text-emerald-800">
                              {entry.room_name}
                            </div>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  function renderWeeklyTableForTeacher(teacher: Teacher, interactive: boolean) {
    return (
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white print:rounded-none print:border-slate-900">
        <table className="min-w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 print:border-slate-900">
              <th className="w-36 px-3 py-2.5 font-bold">Period &amp; Time</th>
              {activeDays.map((day) => (
                <th key={day.value} className="px-3 py-2.5 font-bold">
                  {day.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 print:divide-slate-400">
            {periodNumbers.map((period) => {
              const sampleBell =
                bellSlots.find((b) => b.day_of_week === activeDays[0]?.value && b.period_index === period) ??
                bellSlots.find((b) => b.period_index === period);

              return (
                <tr key={period} className="hover:bg-slate-50/50">
                  <td className="whitespace-nowrap bg-slate-50/50 px-3 py-2 font-semibold text-slate-800">
                    <div>{sampleBell?.label ?? `Period ${period}`}</div>
                    {sampleBell && (
                      <div className="text-[11px] font-normal text-slate-500">
                        {fmtTime(sampleBell.start_time)}–{fmtTime(sampleBell.end_time)}
                      </div>
                    )}
                  </td>
                  {activeDays.map((day) => {
                    const bell = bellSlots.find(
                      (b) => b.day_of_week === day.value && b.period_index === period,
                    );
                    if (!bell) {
                      return (
                        <td key={day.value} className="px-3 py-2 text-slate-400">
                          —
                        </td>
                      );
                    }

                    if (bell.slot_type !== 'lesson') {
                      const isMyDuty = bell.teacher_id === teacher.id;
                      return (
                        <td key={day.value} className="px-3 py-2 align-top">
                          <div
                            className={`rounded-lg border px-2.5 py-1.5 ${SLOT_TYPE_META[bell.slot_type].badge} ${
                              isMyDuty ? 'ring-2 ring-sky-500' : ''
                            }`}
                          >
                            <div className="font-bold">{bell.label}</div>
                            {isMyDuty && <div className="mt-0.5 text-[10px] font-semibold">You are on duty</div>}
                          </div>
                        </td>
                      );
                    }

                    const entry = entries.find(
                      (e) =>
                        e.day_of_week === day.value &&
                        e.period_index === period &&
                        e.teacher_id === teacher.id,
                    );

                    if (!entry) {
                      return (
                        <td key={day.value} className="px-3 py-2 text-slate-400">
                          Free period
                        </td>
                      );
                    }

                    const stream = streamMap.get(entry.stream_id);

                    return (
                      <td key={day.value} className="px-3 py-2 align-top">
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 p-2 print:border-slate-300 print:bg-white">
                          <div className="flex items-start justify-between gap-1">
                            <span className="font-bold text-[#0F172A]">{entry.subject_name}</span>
                            {interactive && canManage && (
                              <button
                                type="button"
                                title={entry.is_locked ? 'Unlock slot' : 'Lock slot before re-generating'}
                                onClick={() =>
                                  void postAction({
                                    action: 'toggle_lock',
                                    id: entry.id,
                                    is_locked: !entry.is_locked,
                                  })
                                }
                                className="print:hidden text-slate-500 hover:text-slate-900"
                              >
                                {entry.is_locked ? <Lock size={12} /> : <Unlock size={12} />}
                              </button>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-700">
                            {stream ? `${stream.grade_level} · ${stream.stream_name}` : 'Class'}
                          </div>
                          {entry.room_name && (
                            <div className="mt-0.5 text-[10px] font-semibold text-emerald-800">
                              {entry.room_name}
                            </div>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl">
      <style jsx global>{`
        @media print {
          @page {
            size: A4 landscape;
            margin: 10mm;
          }
          body {
            background: #ffffff !important;
          }
        }
      `}</style>

      {/* Screen Header */}
      <div className="print:hidden flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm font-semibold text-[#D97706]">ACADEMIC OPERATIONS</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">
            Collision-Free Timetabler
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Configure your school bell, breaks, lunch, clubs &amp; games, set teacher availability &amp; subject loads, and print or download timetables per class or per teacher.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <button
              type="button"
              onClick={() => void generateTimetable()}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50"
            >
              {busy ? <LoaderCircle size={16} className="animate-spin" /> : <Sparkles size={16} />}
              Auto-Generate Timetable
            </button>
          )}
        </div>
      </div>

      {/* Dedicated Print / Save-as-PDF Pack Banner */}
      {bellSlots.length > 0 && (
        <div className="print:hidden mt-5 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-[#065F46]">
                Print &amp; Download Weekly Timetables (Landscape A4)
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                Print or save a PDF packet with 1 page per class or 1 page per teacher, or export single/all spreadsheets.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => triggerPrint('current')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer size={14} /> Print Current View
              </button>
              <button
                type="button"
                onClick={() => triggerPrint('all_classes')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-bold text-[#065F46] hover:bg-emerald-50"
              >
                <Printer size={14} /> Print / PDF: All Classes ({streams.length})
              </button>
              <button
                type="button"
                onClick={() => triggerPrint('all_teachers')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-bold text-[#065F46] hover:bg-emerald-50"
              >
                <Printer size={14} /> Print / PDF: All Teachers ({teachers.length})
              </button>
              <button
                type="button"
                onClick={downloadCurrentCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download size={14} /> CSV (This View)
              </button>
              <button
                type="button"
                onClick={downloadAllClassesCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FileSpreadsheet size={14} /> CSV (All Classes)
              </button>
              <button
                type="button"
                onClick={downloadAllTeachersCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FileSpreadsheet size={14} /> CSV (All Teachers)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MULTI-PAGE PRINT PACK: ALL CLASSES (1 CLASS PER PAGE) */}
      {printPackMode === 'all_classes' && (
        <div className="hidden print:block">
          {streams.map((stream, index) => {
            const ct = stream.class_teacher_id ? teacherMap.get(stream.class_teacher_id) : null;
            return (
              <div
                key={stream.id}
                className={index < streams.length - 1 ? 'break-after-page pb-4' : 'pb-2'}
              >
                <div className="mb-3 flex items-end justify-between border-b-2 border-slate-900 pb-2">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-widest text-slate-600">{schoolName}</p>
                    <h2 className="text-xl font-extrabold text-slate-900">
                      CLASS TIMETABLE — {stream.grade_level.toUpperCase()} ({stream.stream_name.toUpperCase()})
                    </h2>
                  </div>
                  <div className="text-right text-xs text-slate-700">
                    {ct && <p className="font-semibold">Class Teacher: {ct.full_name}</p>}
                    <p>Full Weekly Schedule (Monday – Friday)</p>
                  </div>
                </div>
                {renderWeeklyTableForStream(stream, false)}
                <div className="mt-4 flex items-center justify-between text-xs text-slate-700">
                  <div>Class Teacher Signature: ___________________________</div>
                  <div>Deputy Principal / D.O.S Approval: ___________________________</div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MULTI-PAGE PRINT PACK: ALL TEACHERS (1 TEACHER PER PAGE) */}
      {printPackMode === 'all_teachers' && (
        <div className="hidden print:block">
          {teachers.map((teacher, index) => {
            const lessonCount = entries.filter((e) => e.teacher_id === teacher.id).length;
            return (
              <div
                key={teacher.id}
                className={index < teachers.length - 1 ? 'break-after-page pb-4' : 'pb-2'}
              >
                <div className="mb-3 flex items-end justify-between border-b-2 border-slate-900 pb-2">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-widest text-slate-600">{schoolName}</p>
                    <h2 className="text-xl font-extrabold text-slate-900">
                      TEACHER TIMETABLE — {teacher.full_name.toUpperCase()}
                    </h2>
                  </div>
                  <div className="text-right text-xs text-slate-700">
                    {teacher.tsc_number && <p className="font-semibold">TSC No: {teacher.tsc_number}</p>}
                    <p>Weekly Teaching Load: {lessonCount} periods</p>
                  </div>
                </div>
                {renderWeeklyTableForTeacher(teacher, false)}
                <div className="mt-4 flex items-center justify-between text-xs text-slate-700">
                  <div>Teacher Signature: ___________________________</div>
                  <div>Deputy Principal / D.O.S Approval: ___________________________</div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* SINGLE CURRENT VIEW PRINT HEADER */}
      {printPackMode === 'current' && (
        <div className="hidden print:block mb-3 border-b-2 border-slate-900 pb-2">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-slate-600">{schoolName}</p>
              <h2 className="mt-0.5 text-xl font-extrabold text-slate-900">
                {viewMode === 'stream' && activeStream
                  ? `CLASS TIMETABLE — ${activeStream.grade_level.toUpperCase()} (${activeStream.stream_name.toUpperCase()})`
                  : viewMode === 'teacher' && activeTeacher
                    ? `TEACHER TIMETABLE — ${activeTeacher.full_name.toUpperCase()}`
                    : `MASTER SCHOOL TIMETABLE — ${activeDays.find((d) => d.value === masterDay)?.label.toUpperCase() ?? ''}`}
              </h2>
            </div>
            <div className="text-right text-xs text-slate-700">
              {viewMode === 'stream' && activeStreamClassTeacher && (
                <p className="font-semibold">Class Teacher: {activeStreamClassTeacher.full_name}</p>
              )}
              <p>Generated via Somaa Academic Operations</p>
            </div>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="print:hidden mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">Streams Covered</p>
          <p className="mt-1 text-2xl font-bold text-[#0F172A]">{streams.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">Bell Slots Configured</p>
          <p className="mt-1 text-2xl font-bold text-[#0F172A]">{bellSlots.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">Core Subject Lessons / Wk</p>
          <p className="mt-1 text-2xl font-bold text-[#0F172A]">{totalWeeklyLessons}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">Total Scheduled Periods</p>
          <div className="mt-1 flex items-center gap-2">
            <p className="text-2xl font-bold text-[#065F46]">{entries.length}</p>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
              <ShieldCheck size={13} /> 0 collisions
            </span>
          </div>
        </div>
      </div>

      {canManage && (
        <section className="print:hidden mt-6 rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-[#065F46]">
                <Sparkles size={13} /> Smart Timetable Scan (AI)
              </span>
              <h2 className="mt-2 text-base font-bold text-[#0F172A]">
                Import Existing Timetable via Photo, PDF, Word, or CSV — or Enter Manually Below
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Upload a photo, PDF, Word doc, or CSV of your bell schedule, teacher subject workload sheet, or existing timetable grid. AI extracts everything into an editable preview before saving—ready for instant viewing or 1-click Auto-Generate.
              </p>
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs font-semibold text-slate-700">
                Default class (optional)
                <select
                  className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
                  value={scanDefaultStreamId}
                  onChange={(e) => setScanDefaultStreamId(e.target.value)}
                >
                  <option value="">Auto-detect from timetable</option>
                  {streams.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.grade_level} · {s.stream_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-semibold text-slate-700">
                Timetable photo or file
                <input
                  type="file"
                  accept="image/*,.pdf,.doc,.docx,.csv,.tsv,.txt"
                  onChange={(e) => setScanFile(e.target.files?.[0] ?? null)}
                  className="mt-1 block max-w-[230px] rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 file:mr-2 file:rounded file:border-0 file:bg-white file:px-2 file:py-1 file:text-xs file:font-semibold file:text-slate-700"
                />
              </label>

              <button
                type="button"
                disabled={!scanFile || scanning}
                onClick={() => void runSmartTimetableScan()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {scanning ? <LoaderCircle size={15} className="animate-spin" /> : <Upload size={15} />}
                {scanning ? 'Scanning timetable…' : 'Scan & preview timetable'}
              </button>
            </div>
          </div>
        </section>
      )}

      {error && <p role="alert" className="print:hidden mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="print:hidden mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {unplaced.length > 0 && (
        <div className="print:hidden mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-bold">Some lessons could not be placed without a collision:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {unplaced.map((item, idx) => {
              const st = streamMap.get(item.stream_id);
              const tr = teacherMap.get(item.teacher_id);
              return (
                <li key={idx}>
                  <span className="font-semibold">
                    {st ? `${st.grade_level} ${st.stream_name}` : 'Class'} · {item.subject_name}
                  </span>{' '}
                  ({tr?.full_name ?? 'Teacher'}) — {item.missing_lessons} lesson(s) unplaced. {item.reason}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="print:hidden mt-6 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'grid', label: 'Timetable Grid & Wall Chart' },
          ...(canManage
            ? [
                { id: 'bell', label: '1. Bell, Breaks, Clubs & Games' },
                { id: 'loads', label: '2. Teachers, Subjects & Availability' },
                { id: 'relief', label: 'Relief / Cover Finder' },
              ]
            : []),
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as typeof tab)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              tab === item.id
                ? 'bg-[#065F46] text-white'
                : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="mt-12 flex items-center justify-center gap-2 text-sm text-slate-500">
          <LoaderCircle size={18} className="animate-spin" /> Loading timetable workspace…
        </div>
      ) : tab === 'grid' ? (
        <section className={`mt-6 ${printPackMode !== 'current' ? 'print:hidden' : ''}`}>
          <div className="print:hidden flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'stream', label: 'Class Wall Chart (By Stream)' },
                { id: 'teacher', label: role === 'teacher' ? 'My Teaching Timetable' : 'By Teacher' },
                { id: 'master', label: 'Master School Grid (Daily)' },
              ].map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setViewMode(mode.id as typeof viewMode)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    viewMode === mode.id
                      ? 'bg-[#0F172A] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {viewMode === 'stream' && (
                <select
                  aria-label="Select stream"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800"
                  value={selectedStreamId}
                  onChange={(e) => setSelectedStreamId(e.target.value)}
                >
                  {streams.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.grade_level} · {s.stream_name}
                    </option>
                  ))}
                </select>
              )}

              {viewMode === 'teacher' && (
                <select
                  aria-label="Select teacher"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800"
                  value={selectedTeacherId}
                  onChange={(e) => setSelectedTeacherId(e.target.value)}
                >
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.full_name} {t.id === currentUserId ? '(You)' : ''}
                    </option>
                  ))}
                </select>
              )}

              {viewMode === 'master' && (
                <select
                  aria-label="Select day"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800"
                  value={masterDay}
                  onChange={(e) => setMasterDay(Number(e.target.value))}
                >
                  {activeDays.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {bellSlots.length === 0 ? (
            <div className="mt-6 rounded-xl border border-slate-200 bg-white p-10 text-center">
              <CalendarClock className="mx-auto text-slate-400" size={32} />
              <h2 className="mt-3 text-lg font-bold text-slate-900">No bell schedule configured yet</h2>
              <p className="mt-1 text-sm text-slate-600">
                {canManage
                  ? 'Go to “1. Bell, Breaks, Clubs & Games” to load a Kenyan Primary or Secondary template or enter your own school times.'
                  : 'Ask your school admin or principal to configure the school bell schedule.'}
              </p>
            </div>
          ) : viewMode === 'master' ? (
            <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white print:mt-0 print:rounded-none print:border-slate-900">
              <table className="min-w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 print:border-slate-900">
                    <th className="px-3 py-3 font-bold">Time / Period</th>
                    {streams.map((s) => (
                      <th key={s.id} className="px-3 py-3 font-bold">
                        {s.grade_level} {s.stream_name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 print:divide-slate-400">
                  {periodNumbers.map((period) => {
                    const bell = bellSlots.find(
                      (b) => b.day_of_week === masterDay && b.period_index === period,
                    );
                    if (!bell) return null;
                    const dutyTeacher = bell.teacher_id ? teacherMap.get(bell.teacher_id) : null;

                    if (bell.slot_type !== 'lesson') {
                      return (
                        <tr key={period} className="bg-slate-50/80">
                          <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-slate-700">
                            {fmtTime(bell.start_time)}–{fmtTime(bell.end_time)}
                          </td>
                          <td colSpan={Math.max(1, streams.length)} className="px-3 py-2.5">
                            <span
                              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 font-semibold ${SLOT_TYPE_META[bell.slot_type].badge}`}
                            >
                              {bell.label}
                              {dutyTeacher ? ` · Patron/Coach: ${dutyTeacher.full_name}` : ''}
                            </span>
                          </td>
                        </tr>
                      );
                    }

                    return (
                      <tr key={period} className="hover:bg-slate-50/60">
                        <td className="whitespace-nowrap px-3 py-3 font-semibold text-slate-700">
                          <div>{bell.label}</div>
                          <div className="text-[11px] font-normal text-slate-500">
                            {fmtTime(bell.start_time)}–{fmtTime(bell.end_time)}
                          </div>
                        </td>
                        {streams.map((stream) => {
                          const entry = entries.find(
                            (e) =>
                              e.day_of_week === masterDay &&
                              e.period_index === period &&
                              e.stream_id === stream.id,
                          );
                          const teacher = entry ? teacherMap.get(entry.teacher_id) : null;
                          return (
                            <td key={stream.id} className="px-3 py-2.5 align-top">
                              {entry ? (
                                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2 print:border-slate-300 print:bg-white">
                                  <div className="font-bold text-[#0F172A]">{entry.subject_name}</div>
                                  <div className="mt-0.5 text-[11px] text-slate-600">
                                    {teacher?.full_name ?? 'Teacher'}
                                  </div>
                                  {entry.room_name && (
                                    <div className="mt-0.5 text-[10px] font-medium text-emerald-800">
                                      Room: {entry.room_name}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400">No subjects assigned</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : viewMode === 'stream' && activeStream ? (
            <div className="mt-6 print:mt-0">{renderWeeklyTableForStream(activeStream, true)}</div>
          ) : viewMode === 'teacher' && activeTeacher ? (
            <div className="mt-6 print:mt-0">{renderWeeklyTableForTeacher(activeTeacher, true)}</div>
          ) : null}

          {printPackMode === 'current' && (
            <div className="hidden print:mt-4 print:flex print:items-center print:justify-between print:text-xs print:text-slate-700">
              <div>Class Teacher / Teacher Signature: ___________________________</div>
              <div>Deputy Principal / D.O.S Approval: ___________________________</div>
            </div>
          )}
        </section>
      ) : tab === 'bell' && canManage ? (
        <section className="mt-6 space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-bold text-[#0F172A]">Quick Kenyan Bell Schedule Presets</h2>
                <p className="mt-1 text-xs text-slate-600">
                  Populate Monday–Friday with standard lesson durations, breaks, lunch, clubs &amp; games—then customize any slot below.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void postAction(
                      { action: 'apply_preset', preset: 'primary' },
                      'Loaded CBC Primary bell schedule (35-min lessons, breaks, lunch, clubs & games).',
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-[#065F46] hover:bg-emerald-100"
                >
                  <RefreshCw size={14} /> Load Primary Preset (35 min)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void postAction(
                      { action: 'apply_preset', preset: 'secondary' },
                      'Loaded Secondary / JSS bell schedule (40-min lessons, breaks, lunch, clubs & games).',
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw size={14} /> Load Secondary / JSS Preset (40 min)
                </button>
              </div>
            </div>
          </div>

          <form onSubmit={submitBellSlot} className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="font-bold text-[#0F172A]">Add or Update Bell / Activity Slot</h3>
            <p className="mt-1 text-xs text-slate-600">
              Set exact start &amp; end times for lessons, tea break, lunch, assembly, clubs, or games, and assign the Games/Clubs teacher if applicable.
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-xs font-semibold text-slate-700">
                Day of week
                <select className={fieldClass} value={bellDay} onChange={(e) => setBellDay(Number(e.target.value))}>
                  {DAYS.map((d) => (
                    <option key={d.value} value={d.value}>{d.label}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Period order #
                <input
                  type="number"
                  min={1}
                  max={20}
                  required
                  className={fieldClass}
                  value={bellPeriod}
                  onChange={(e) => setBellPeriod(Number(e.target.value))}
                />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Start time
                <input type="time" required className={fieldClass} value={bellStart} onChange={(e) => setBellStart(e.target.value)} />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                End time
                <input type="time" required className={fieldClass} value={bellEnd} onChange={(e) => setBellEnd(e.target.value)} />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Slot type
                <select className={fieldClass} value={bellType} onChange={(e) => setBellType(e.target.value as SlotType)}>
                  {Object.entries(SLOT_TYPE_META).map(([value, meta]) => (
                    <option key={value} value={value}>{meta.label}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Slot label
                <input
                  required
                  maxLength={80}
                  placeholder="e.g. Lesson 1, Tea Break, Lunch, Games"
                  className={fieldClass}
                  value={bellLabel}
                  onChange={(e) => setBellLabel(e.target.value)}
                />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Games / Clubs Teacher (optional)
                <select className={fieldClass} value={bellTeacherId} onChange={(e) => setBellTeacherId(e.target.value)}>
                  <option value="">None / All teachers</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>{t.full_name}</option>
                  ))}
                </select>
              </label>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#065F46] px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <Plus size={16} /> Save Bell Slot
                </button>
              </div>
            </div>
          </form>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-700">
                <tr>
                  <th className="px-4 py-3 font-bold">Day</th>
                  <th className="px-4 py-3 font-bold">#</th>
                  <th className="px-4 py-3 font-bold">Time</th>
                  <th className="px-4 py-3 font-bold">Type</th>
                  <th className="px-4 py-3 font-bold">Label</th>
                  <th className="px-4 py-3 font-bold">Assigned Games / Duty Teacher</th>
                  <th className="px-4 py-3 font-bold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bellSlots.map((slot) => {
                  const dayObj = DAYS.find((d) => d.value === slot.day_of_week);
                  const duty = slot.teacher_id ? teacherMap.get(slot.teacher_id) : null;
                  return (
                    <tr key={slot.id}>
                      <td className="px-4 py-2.5 font-semibold text-slate-800">{dayObj?.label ?? slot.day_of_week}</td>
                      <td className="px-4 py-2.5 text-slate-600">{slot.period_index}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-700">
                        {fmtTime(slot.start_time)} – {fmtTime(slot.end_time)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${SLOT_TYPE_META[slot.slot_type].badge}`}>
                          {SLOT_TYPE_META[slot.slot_type].label}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-800">{slot.label}</td>
                      <td className="px-4 py-2.5 text-slate-600">{duty?.full_name ?? '—'}</td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              setBellDay(slot.day_of_week);
                              setBellPeriod(slot.period_index);
                              setBellStart(fmtTime(slot.start_time));
                              setBellEnd(fmtTime(slot.end_time));
                              setBellType(slot.slot_type);
                              setBellLabel(slot.label);
                              setBellTeacherId(slot.teacher_id ?? '');
                              setBellNotes(slot.notes ?? '');
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="inline-flex items-center gap-1 font-semibold text-[#065F46] hover:underline"
                          >
                            <Pencil size={13} /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void postAction({ action: 'delete_bell_slot', id: slot.id })}
                            className="inline-flex items-center gap-1 text-red-600 hover:underline"
                          >
                            <Trash2 size={13} /> Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : tab === 'loads' && canManage ? (
        <section className="mt-6 space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-bold text-[#0F172A]">New Teacher Joined?</h2>
                <p className="mt-1 text-xs text-slate-600">
                  Add a new teacher right here, assign their subject &amp; class below, and click Auto-Generate to update the whole school timetable immediately.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewTeacher((prev) => !prev)}
                className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-[#065F46] hover:bg-emerald-100"
              >
                <UserPlus size={15} /> {showNewTeacher ? 'Close Form' : 'Quick Add Teacher'}
              </button>
            </div>

            {showNewTeacher && (
              <form onSubmit={(e) => void submitNewTeacher(e)} className="mt-4 border-t border-slate-100 pt-4">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  <label className="text-xs font-semibold text-slate-700">
                    Full Name
                    <input
                      required
                      placeholder="e.g. Mr. Samuel Kiprop"
                      className={fieldClass}
                      value={newTeacherName}
                      onChange={(e) => setNewTeacherName(e.target.value)}
                    />
                  </label>
                  <label className="text-xs font-semibold text-slate-700">
                    Email
                    <input
                      type="email"
                      required
                      placeholder="teacher@school.ac.ke"
                      className={fieldClass}
                      value={newTeacherEmail}
                      onChange={(e) => setNewTeacherEmail(e.target.value)}
                    />
                  </label>
                  <label className="text-xs font-semibold text-slate-700">
                    Phone
                    <input
                      required
                      placeholder="+254712345678"
                      className={fieldClass}
                      value={newTeacherPhone}
                      onChange={(e) => setNewTeacherPhone(e.target.value)}
                    />
                  </label>
                  <label className="text-xs font-semibold text-slate-700">
                    TSC Number (optional)
                    <input
                      placeholder="TSC-123456"
                      className={fieldClass}
                      value={newTeacherTsc}
                      onChange={(e) => setNewTeacherTsc(e.target.value)}
                    />
                  </label>
                  <div className="flex items-end">
                    <button
                      type="submit"
                      disabled={busy}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#065F46] px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <UserPlus size={14} /> Save Teacher
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>

          <form onSubmit={submitSubjectLoad} className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-bold text-[#0F172A]">Assign Subject, Teacher Load &amp; Availability</h2>
                <p className="mt-1 text-xs text-slate-600">
                  Restrict a teacher to Morning Only, Afternoon Only, or specific days if they are part-time or visiting.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={fillFullWeek}
                  onChange={(e) => setFillFullWeek(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#065F46]"
                />
                Auto-fill remaining class periods with Library / Prep (zero blank dashes)
              </label>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-xs font-semibold text-slate-700">
                Class / Stream
                <select
                  required
                  className={fieldClass}
                  value={loadStreamId}
                  onChange={(e) => setLoadStreamId(e.target.value)}
                >
                  <option value="" disabled>Select stream</option>
                  {streams.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.grade_level} · {s.stream_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Subject / Learning Area
                <input
                  required
                  maxLength={100}
                  placeholder="e.g. Mathematics"
                  className={fieldClass}
                  value={loadSubject}
                  onChange={(e) => setLoadSubject(e.target.value)}
                />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Teacher
                <select
                  required
                  className={fieldClass}
                  value={loadTeacherId}
                  onChange={(e) => setLoadTeacherId(e.target.value)}
                >
                  <option value="" disabled>Select teacher</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>{t.full_name}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Teacher Availability Window
                <select
                  className={fieldClass}
                  value={loadAvailability}
                  onChange={(e) => setLoadAvailability(e.target.value as AvailabilityWindow)}
                >
                  <option value="any">Any Time (Full Day)</option>
                  <option value="morning_only">Morning Only (Before Lunch)</option>
                  <option value="afternoon_only">Afternoon Only (After Lunch)</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Lessons / Week
                <input
                  type="number"
                  min={1}
                  max={20}
                  required
                  className={fieldClass}
                  value={loadWeekly}
                  onChange={(e) => setLoadWeekly(Number(e.target.value))}
                />
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Double Lessons
                <select
                  className={fieldClass}
                  value={loadDoubles}
                  onChange={(e) => setLoadDoubles(Number(e.target.value))}
                >
                  <option value={0}>0 (Singles only)</option>
                  <option value={1}>1 double lesson</option>
                  <option value={2}>2 double lessons</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Special Room (optional)
                <input
                  maxLength={80}
                  placeholder="e.g. Science Lab"
                  className={fieldClass}
                  value={loadRoom}
                  onChange={(e) => setLoadRoom(e.target.value)}
                />
              </label>
              <div className="text-xs font-semibold text-slate-700">
                <span>Days Off / Unavailable</span>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {DAYS.slice(0, 5).map((d) => {
                    const active = loadUnavailDays.includes(d.value);
                    return (
                      <button
                        key={d.value}
                        type="button"
                        onClick={() => toggleUnavailDay(d.value)}
                        className={`rounded px-2 py-1 text-[11px] font-bold ${
                          active
                            ? 'bg-red-100 text-red-800 ring-1 ring-red-300'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {d.short}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={busy || !streams.length || !teachers.length}
                className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <Plus size={16} /> Save Subject Allocation
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void generateTimetable()}
                className="inline-flex items-center gap-2 rounded-lg border border-[#065F46] bg-emerald-50 px-4 py-2 text-sm font-semibold text-[#065F46] hover:bg-emerald-100 disabled:opacity-50"
              >
                <Sparkles size={16} /> Save &amp; Regenerate Now
              </button>
            </div>
          </form>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-700">
                <tr>
                  <th className="px-4 py-3 font-bold">Stream</th>
                  <th className="px-4 py-3 font-bold">Subject</th>
                  <th className="px-4 py-3 font-bold">Teacher</th>
                  <th className="px-4 py-3 font-bold">Availability</th>
                  <th className="px-4 py-3 font-bold">Lessons / Wk</th>
                  <th className="px-4 py-3 font-bold">Room</th>
                  <th className="px-4 py-3 font-bold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loads.map((load) => {
                  const st = streamMap.get(load.stream_id);
                  const tr = teacherMap.get(load.teacher_id);
                  const avail = load.availability_window ?? 'any';
                  const offDays = (load.unavailable_days ?? [])
                    .map((d) => DAYS.find((x) => x.value === d)?.short)
                    .filter(Boolean);
                  return (
                    <tr key={load.id}>
                      <td className="px-4 py-2.5 font-semibold text-slate-800">
                        {st ? `${st.grade_level} · ${st.stream_name}` : 'Stream'}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-800">{load.subject_name}</td>
                      <td className="px-4 py-2.5 text-slate-700">{tr?.full_name ?? 'Teacher'}</td>
                      <td className="px-4 py-2.5 text-slate-600">
                        <div>{AVAILABILITY_LABELS[avail]}</div>
                        {offDays.length > 0 && (
                          <div className="text-[10px] font-semibold text-red-700">Off: {offDays.join(', ')}</div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-[#065F46]">
                        {load.lessons_per_week} {load.double_lessons > 0 ? `(${load.double_lessons} dbl)` : ''}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{load.preferred_room || 'Home Classroom'}</td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void postAction({ action: 'delete_load', id: load.id })}
                          className="inline-flex items-center gap-1 text-red-600 hover:underline"
                        >
                          <Trash2 size={13} /> Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="mt-6 space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-bold text-[#0F172A]">Absent Teacher Relief &amp; Cover Finder</h2>
            <p className="mt-1 text-xs text-slate-600">
              Select a day and period to instantly see which teachers have a free lesson and can cover an absent colleague.
            </p>
            <div className="mt-4 flex flex-wrap gap-4">
              <label className="text-xs font-semibold text-slate-700">
                Day
                <select
                  className={fieldClass}
                  value={reliefDay}
                  onChange={(e) => setReliefDay(Number(e.target.value))}
                >
                  {activeDays.map((d) => (
                    <option key={d.value} value={d.value}>{d.label}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Period
                <select
                  className={fieldClass}
                  value={reliefPeriod}
                  onChange={(e) => setReliefPeriod(Number(e.target.value))}
                >
                  {periodNumbers.map((p) => {
                    const bell = bellSlots.find((b) => b.day_of_week === reliefDay && b.period_index === p);
                    return (
                      <option key={p} value={p}>
                        {bell ? `${bell.label} (${fmtTime(bell.start_time)}–${fmtTime(bell.end_time)})` : `Period ${p}`}
                      </option>
                    );
                  })}
                </select>
              </label>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-emerald-200 bg-white p-5">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="text-emerald-700" size={18} />
                <h3 className="font-bold text-[#0F172A]">
                  Available / Free Teachers ({reliefAnalysis.freeTeachers.length})
                </h3>
              </div>
              <div className="mt-4 space-y-2">
                {reliefAnalysis.freeTeachers.map((t) => (
                  <div key={t.id} className="flex items-center justify-between rounded-lg bg-emerald-50/70 px-3 py-2 text-sm">
                    <span className="font-semibold text-slate-800">{t.full_name}</span>
                    <span className="text-xs font-medium text-emerald-800">Free for cover</span>
                  </div>
                ))}
                {reliefAnalysis.freeTeachers.length === 0 && (
                  <p className="text-xs text-slate-500">All active teachers are assigned during this period.</p>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-2">
                <Users className="text-slate-600" size={18} />
                <h3 className="font-bold text-[#0F172A]">
                  In Class / On Duty ({reliefAnalysis.busyTeachers.length})
                </h3>
              </div>
              <div className="mt-4 space-y-2">
                {reliefAnalysis.busyTeachers.map((t) => (
                  <div key={t.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
                    <span className="font-semibold text-slate-800">{t.full_name}</span>
                    <span className="text-xs text-slate-600">{t.assignment}</span>
                  </div>
                ))}
                {reliefAnalysis.busyTeachers.length === 0 && (
                  <p className="text-xs text-slate-500">No teachers are scheduled during this period.</p>
                )}
              </div>
            </div>
          </div>
        </section>
      )}
      {/* AI Smart Timetable Review & Edit Modal */}
      {scanModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-[#065F46]">
                  <Sparkles size={12} /> AI Timetable Extraction Preview
                </span>
                <h2 className="mt-1.5 text-xl font-bold text-[#0F172A]">
                  Review &amp; Edit Extracted Timetable Before Syncing
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Edit any subject, teacher, class, day, or bell time below. Missing classes/streams are created automatically when you sync.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScanModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-6 py-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setScanModalTab('loads')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    scanModalTab === 'loads' ? 'bg-[#065F46] text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200'
                  }`}
                >
                  Subject Allocations ({scanLoadRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setScanModalTab('entries')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    scanModalTab === 'entries' ? 'bg-[#065F46] text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200'
                  }`}
                >
                  Grid Lessons ({scanEntryRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setScanModalTab('bell')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    scanModalTab === 'bell' ? 'bg-[#065F46] text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200'
                  }`}
                >
                  Bell &amp; Break Slots ({scanBellRows.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={replaceExistingBell}
                    onChange={(e) => setReplaceExistingBell(e.target.checked)}
                    className="rounded border-slate-300 text-[#065F46]"
                  />
                  Replace bell slots
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={replaceExistingLoads}
                    onChange={(e) => setReplaceExistingLoads(e.target.checked)}
                    className="rounded border-slate-300 text-[#065F46]"
                  />
                  Replace allocations
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={replaceExistingEntries}
                    onChange={(e) => setReplaceExistingEntries(e.target.checked)}
                    className="rounded border-slate-300 text-[#065F46]"
                  />
                  Replace grid entries
                </label>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-6">
              {scanModalTab === 'loads' ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-slate-600">
                      These subject loads populate <strong>Tab 2 (Teachers, Subjects &amp; Availability)</strong> so you can run <strong>Auto-Generate Timetable</strong> anytime.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setScanLoadRows((prev) => [
                          ...prev,
                          {
                            grade_level: 'Grade 5',
                            stream_name: 'East',
                            subject_name: '',
                            teacher_name: '',
                            teacher_id: teachers[0]?.id ?? '',
                            lessons_per_week: 5,
                            double_lessons: 0,
                            preferred_room: '',
                            availability_window: 'any',
                            unavailable_days: [],
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Plus size={14} /> Add Subject Load
                    </button>
                  </div>

                  <table className="min-w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th className="px-2 py-2">Grade</th>
                        <th className="px-2 py-2">Stream</th>
                        <th className="px-2 py-2">Subject</th>
                        <th className="px-2 py-2">Teacher</th>
                        <th className="px-2 py-2">Lessons/Wk</th>
                        <th className="px-2 py-2">Doubles</th>
                        <th className="px-2 py-2">Availability</th>
                        <th className="px-2 py-2">Room</th>
                        <th className="px-2 py-2"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {scanLoadRows.map((row, idx) => (
                        <tr key={idx}>
                          <td className="p-1.5">
                            <input
                              className="w-24 rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.grade_level}
                              onChange={(e) =>
                                setScanLoadRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, grade_level: e.target.value } : r)),
                                )
                              }
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              className="w-20 rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.stream_name}
                              onChange={(e) =>
                                setScanLoadRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, stream_name: e.target.value } : r)),
                                )
                              }
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              className="w-36 rounded border border-slate-300 px-2 py-1 text-xs font-medium"
                              value={row.subject_name}
                              onChange={(e) =>
                                setScanLoadRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, subject_name: e.target.value } : r)),
                                )
                              }
                            />
                          </td>
                          <td className="p-1.5">
                            <select
                              className="w-40 rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.teacher_id}
                              onChange={(e) =>
                                setScanLoadRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, teacher_id: e.target.value } : r)),
                                )
                              }
                            >
                              <option value="">
                                {row.teacher_name ? `Auto-match (${row.teacher_name})` : 'Default / Unassigned'}
                              </option>
                              {teachers.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.full_name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-1.5">
                            <input
                              type="number"
                              min={1}
                              max={20}
                              className="w-16 rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.lessons_per_week}
                              onChange={(e) =>
                                setScanLoadRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, lessons_per_week: Number(e.target.value) } : r)),
                                )
                              }
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              type="number"
                              min={0}
                              max={5}
                              className="w-14 rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.double_lessons}
                              onChange={(e) =>
                                setScanLoadRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, double_lessons: Number(e.target.value) } : r)),
                                )
                              }
                            />
                          </td>
                          <td className="p-1.5">
                            <select
                              className="rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.availability_window}
                              onChange={(e) =>
                                setScanLoadRows((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, availability_window: e.target.value as AvailabilityWindow } : r,
                                  ),
                                )
                              }
                            >
                              <option value="any">Full Day</option>
                              <option value="morning_only">Morning Only</option>
                              <option value="afternoon_only">Afternoon Only</option>
                            </select>
                          </td>
                          <td className="p-1.5">
                            <input
                              className="w-24 rounded border border-slate-300 px-2 py-1 text-xs"
                              placeholder="Optional"
                              value={row.preferred_room}
                              onChange={(e) =>
                                setScanLoadRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, preferred_room: e.target.value } : r)),
                                )
                              }
                            />
                          </td>
                          <td className="p-1.5">
                            <button
                              type="button"
                              onClick={() => setScanLoadRows((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-red-600 hover:text-red-800"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : scanModalTab === 'entries' ? (
                <div className="space-y-3">
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setScanEntryRows((prev) => [
                          ...prev,
                          {
                            grade_level: 'Grade 5',
                            stream_name: 'East',
                            day_of_week: 1,
                            period_index: 1,
                            subject_name: '',
                            teacher_name: '',
                            teacher_id: teachers[0]?.id ?? '',
                            room_name: '',
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Plus size={14} /> Add Lesson Row
                    </button>
                  </div>

                  <table className="min-w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th className="px-2 py-2">Grade / Class</th>
                        <th className="px-2 py-2">Stream</th>
                        <th className="px-2 py-2">Day</th>
                        <th className="px-2 py-2">Period #</th>
                        <th className="px-2 py-2">Subject</th>
                        <th className="px-2 py-2">Teacher</th>
                        <th className="px-2 py-2">Room</th>
                        <th className="px-2 py-2"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {scanEntryRows.map((row, idx) => (
                        <tr key={idx}>
                          <td className="p-1.5">
                            <input
                              className="w-24 rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.grade_level}
                              onChange={(e) =>
                                setScanEntryRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, grade_level: e.target.value } : r)),
                                )
                              }
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              className="w-20 rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.stream_name}
                              onChange={(e) =>
                                setScanEntryRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, stream_name: e.target.value } : r)),
                                )
                              }
                            />
                          </td>
                          <td className="p-1.5">
                            <select
                              className="rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.day_of_week}
                              onChange={(e) =>
                                setScanEntryRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, day_of_week: Number(e.target.value) } : r)),
                                )
                              }
                            >
                              {DAYS.map((d) => (
                                <option key={d.value} value={d.value}>
                                  {d.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-1.5">
                            <input
                              type="number"
                              min={1}
                              max={20}
                              className="w-16 rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.period_index}
                              onChange={(e) =>
                                setScanEntryRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, period_index: Number(e.target.value) } : r)),
                                )
                              }
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              className="w-36 rounded border border-slate-300 px-2 py-1 text-xs font-medium"
                              value={row.subject_name}
                              onChange={(e) =>
                                setScanEntryRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, subject_name: e.target.value } : r)),
                                )
                              }
                            />
                          </td>
                          <td className="p-1.5">
                            <select
                              className="w-40 rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.teacher_id}
                              onChange={(e) =>
                                setScanEntryRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, teacher_id: e.target.value } : r)),
                                )
                              }
                            >
                              <option value="">
                                {row.teacher_name ? `Auto-match (${row.teacher_name})` : 'Default / Unassigned'}
                              </option>
                              {teachers.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.full_name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-1.5">
                            <input
                              className="w-24 rounded border border-slate-300 px-2 py-1 text-xs"
                              placeholder="Optional"
                              value={row.room_name}
                              onChange={(e) =>
                                setScanEntryRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, room_name: e.target.value } : r)),
                                )
                              }
                            />
                          </td>
                          <td className="p-1.5">
                            <button
                              type="button"
                              onClick={() => setScanEntryRows((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-red-600 hover:text-red-800"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setScanBellRows((prev) => [
                          ...prev,
                          {
                            day_of_week: 1,
                            period_index: prev.length + 1,
                            start_time: '08:00',
                            end_time: '08:40',
                            label: `Lesson ${prev.length + 1}`,
                            slot_type: 'lesson',
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Plus size={14} /> Add Bell Row
                    </button>
                  </div>

                  <table className="min-w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th className="px-2 py-2">Day</th>
                        <th className="px-2 py-2">Period #</th>
                        <th className="px-2 py-2">Start</th>
                        <th className="px-2 py-2">End</th>
                        <th className="px-2 py-2">Slot Type</th>
                        <th className="px-2 py-2">Label</th>
                        <th className="px-2 py-2"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {scanBellRows.map((row, idx) => (
                        <tr key={idx}>
                          <td className="p-1.5">
                            <select
                              className="rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.day_of_week}
                              onChange={(e) =>
                                setScanBellRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, day_of_week: Number(e.target.value) } : r)),
                                )
                              }
                            >
                              {DAYS.map((d) => (
                                <option key={d.value} value={d.value}>
                                  {d.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-1.5">
                            <input
                              type="number"
                              min={1}
                              max={20}
                              className="w-16 rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.period_index}
                              onChange={(e) =>
                                setScanBellRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, period_index: Number(e.target.value) } : r)),
                                )
                              }
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              type="time"
                              className="rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.start_time}
                              onChange={(e) =>
                                setScanBellRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, start_time: e.target.value } : r)),
                                )
                              }
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              type="time"
                              className="rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.end_time}
                              onChange={(e) =>
                                setScanBellRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, end_time: e.target.value } : r)),
                                )
                              }
                            />
                          </td>
                          <td className="p-1.5">
                            <select
                              className="rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.slot_type}
                              onChange={(e) =>
                                setScanBellRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, slot_type: e.target.value as SlotType } : r)),
                                )
                              }
                            >
                              {Object.entries(SLOT_TYPE_META).map(([val, meta]) => (
                                <option key={val} value={val}>
                                  {meta.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-1.5">
                            <input
                              className="w-40 rounded border border-slate-300 px-2 py-1 text-xs"
                              value={row.label}
                              onChange={(e) =>
                                setScanBellRows((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r)),
                                )
                              }
                            />
                          </td>
                          <td className="p-1.5">
                            <button
                              type="button"
                              onClick={() => setScanBellRows((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-red-600 hover:text-red-800"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-4">
              <p className="text-xs text-slate-600">
                After syncing, click any lesson cell on the Timetable Grid or Edit on any Bell row to keep refining.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setScanModalOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={syncingScan}
                  onClick={() => void syncScannedTimetable()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-5 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {syncingScan ? <LoaderCircle size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  {syncingScan
                    ? 'Saving timetable…'
                    : `Sync ${scanBellRows.length} Bell, ${scanLoadRows.length} Allocations & ${scanEntryRows.length} Lessons`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Post-Save Inline Cell Editor Modal */}
      {editingCell && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={(e) => void saveEditedCell(e)}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#0F172A]">Edit Timetable Lesson Slot</h3>
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
              >
                <X size={16} />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {DAYS.find((d) => d.value === editingCell.day_of_week)?.label} · Period {editingCell.period_index}
            </p>

            <div className="mt-4 space-y-4">
              <label className="block text-xs font-semibold text-slate-700">
                Subject / Learning Area
                <input
                  required
                  maxLength={100}
                  placeholder="e.g. Mathematics"
                  className={fieldClass}
                  value={editingCell.subject_name}
                  onChange={(e) => setEditingCell({ ...editingCell, subject_name: e.target.value })}
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Assigned Teacher
                <select
                  required
                  className={fieldClass}
                  value={editingCell.teacher_id}
                  onChange={(e) => setEditingCell({ ...editingCell, teacher_id: e.target.value })}
                >
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.full_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Room / Lab (optional)
                <input
                  maxLength={80}
                  placeholder="e.g. Room 4 or Science Lab"
                  className={fieldClass}
                  value={editingCell.room_name}
                  onChange={(e) => setEditingCell({ ...editingCell, room_name: e.target.value })}
                />
              </label>
            </div>

            <div className="mt-6 flex items-center justify-between gap-2">
              {editingCell.id ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const id = editingCell.id!;
                    setEditingCell(null);
                    void postAction({ action: 'delete_entry', id }, 'Cleared timetable slot.');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                >
                  <Trash2 size={13} /> Clear Slot
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingCell(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-[#065F46] px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  Save Changes
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
