'use client';

import { CalendarDays, CloudOff, Download, LoaderCircle, Printer, Wifi } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  cacheClassroomRoster,
  saveAttendanceOffline,
  somaaOfflineDb,
  syncPendingClassroomRecords,
  type AttendanceStatus,
} from '../../../lib/offline-db';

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

interface MonthlyLearner extends Learner {}

interface MonthlyAttendance {
  school: { name: string };
  stream: Stream;
  month: string;
  learners: MonthlyLearner[];
  attendance: Array<{ learner_id: string; date: string; status: AttendanceStatus }>;
}

const fieldClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

function localDate(): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const value = new Map(parts.map((part) => [part.type, part.value]));
  return `${value.get('year')}-${value.get('month')}-${value.get('day')}`;
}

export default function AttendancePage() {
  const [schoolId, setSchoolId] = useState('');
  const [streams, setStreams] = useState<Stream[]>([]);
  const [streamId, setStreamId] = useState('');
  const [date, setDate] = useState(localDate());
  const [learners, setLearners] = useState<Learner[]>([]);
  const [statuses, setStatuses] = useState<Record<string, AttendanceStatus | ''>>({});
  const [online, setOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [month, setMonth] = useState(localDate().slice(0, 7));
  const [monthlyData, setMonthlyData] = useState<MonthlyAttendance | null>(null);
  const [monthlyLoading, setMonthlyLoading] = useState(false);
  const [monthlyError, setMonthlyError] = useState('');

  const selectedStream = useMemo(() => streams.find((stream) => stream.id === streamId), [streams, streamId]);
  const monthlyRows = useMemo(() => {
    if (!monthlyData) return [];
    const counts = new Map<string, { present: number; absent: number; late: number }>();
    for (const learner of monthlyData.learners) counts.set(learner.id, { present: 0, absent: 0, late: 0 });
    for (const record of monthlyData.attendance) {
      const count = counts.get(record.learner_id);
      if (count) count[record.status] += 1;
    }
    return monthlyData.learners.map((learner) => {
      const count = counts.get(learner.id) ?? { present: 0, absent: 0, late: 0 };
      const daysRecorded = count.present + count.absent + count.late;
      return {
        ...learner,
        ...count,
        daysRecorded,
        attendancePercent: daysRecorded ? Math.round(((count.present + count.late) / daysRecorded) * 1000) / 10 : 0,
        flagged: count.absent >= 3,
      };
    });
  }, [monthlyData]);

  const refreshPendingCount = useCallback(async (activeSchoolId: string) => {
    const pending = await somaaOfflineDb.offline_attendance
      .where('[school_id+sync_status]')
      .equals([activeSchoolId, 'pending'])
      .count();
    setPendingCount(pending);
  }, []);

  const syncPending = useCallback(async () => {
    if (!schoolId || !navigator.onLine || syncing) return;
    setSyncing(true);
    setError('');
    try {
      const count = await syncPendingClassroomRecords(schoolId);
      if (count > 0) setNotice(`${count} classroom record${count === 1 ? '' : 's'} synced.`);
      await refreshPendingCount(schoolId);
    } catch (syncError: unknown) {
      setError(syncError instanceof Error ? syncError.message : 'Could not synchronize attendance.');
      await refreshPendingCount(schoolId);
    } finally {
      setSyncing(false);
    }
  }, [refreshPendingCount, schoolId, syncing]);

  useEffect(() => {
    const setConnection = () => setOnline(navigator.onLine);
    window.addEventListener('online', setConnection);
    window.addEventListener('offline', setConnection);
    setConnection();
    return () => {
      window.removeEventListener('online', setConnection);
      window.removeEventListener('offline', setConnection);
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function loadStreams() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(`/api/dashboard/attendance?date=${encodeURIComponent(date)}`);
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load attendance streams.');
        if (!active) return;
        setSchoolId(result.schoolId);
        window.localStorage.setItem('somaa-active-school-id', result.schoolId);
        setStreams(result.streams);
        const cached = await somaaOfflineDb.classroom_rosters
          .where('school_id')
          .equals(result.schoolId)
          .toArray();
        if (!active) return;
        if (cached.some((row) => !result.streams.some((stream: Stream) => stream.id === row.stream_id))) {
          setStreams((current) => [
            ...current,
            ...cached
              .filter((row) => !current.some((stream) => stream.id === row.stream_id))
              .map((row) => ({ id: row.stream_id, grade_level: row.grade_level, stream_name: row.stream_name })),
          ]);
        }
        if (!streamId && result.streams.length) setStreamId(result.streams[0].id);
        await refreshPendingCount(result.schoolId);
      } catch (loadError: unknown) {
        if (!active) return;
        const cachedSchoolId = window.localStorage.getItem('somaa-active-school-id') ?? '';
        if (!navigator.onLine && cachedSchoolId) {
          const cached = await somaaOfflineDb.classroom_rosters
            .where('school_id')
            .equals(cachedSchoolId)
            .toArray();
          setSchoolId(cachedSchoolId);
          setStreams(cached.map(({ stream_id, grade_level, stream_name }) => ({
            id: stream_id,
            grade_level,
            stream_name,
          })));
          if (cached[0]) setStreamId(cached[0].stream_id);
          await refreshPendingCount(cachedSchoolId);
        } else {
          setError(loadError instanceof Error ? loadError.message : 'Could not load attendance streams.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadStreams();
    return () => {
      active = false;
    };
  // The initial stream selection is intentionally set only once from the first server response.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, refreshPendingCount]);

  const loadRoster = useCallback(async () => {
    if (!streamId || !schoolId) {
      setLearners([]);
      setStatuses({});
      return;
    }

    setError('');
    let response: Response | null = null;
    try {
      response = await fetch(
        `/api/dashboard/attendance?date=${encodeURIComponent(date)}&streamId=${encodeURIComponent(streamId)}`,
      );
    } catch { /* Use the cached roster when the browser is offline. */ }

    if (response?.ok) {
      const result = await response.json();
      const roster = result.learners as Learner[];
      setLearners(roster);
      const attendanceRows = result.attendance as Array<{
        learner_id: string;
        date: string;
        status: AttendanceStatus;
        client_updated_at: string;
      }>;
      const nextStatuses: Record<string, AttendanceStatus | ''> = {};
      for (const learner of roster) nextStatuses[learner.id] = '';
      for (const row of attendanceRows) nextStatuses[row.learner_id] = row.status;
      const stream = (result.streams as Stream[]).find((item) => item.id === streamId);
      if (stream) {
        await cacheClassroomRoster({
          school_id: schoolId,
          stream_id: streamId,
          grade_level: stream.grade_level,
          stream_name: stream.stream_name,
          learners: roster,
        });
      }

      const cachedRows = await somaaOfflineDb.offline_attendance
        .where('[school_id+learner_id+date]')
        .anyOf(roster.map((learner) => [schoolId, learner.id, date] as [string, string, string]))
        .toArray();
      for (const row of cachedRows) {
        if (row.sync_status === 'pending') nextStatuses[row.learner_id] = row.status;
        else if (!(row.learner_id in nextStatuses) || !nextStatuses[row.learner_id]) {
          nextStatuses[row.learner_id] = row.status;
        }
      }
      setStatuses(nextStatuses);
      return;
    }

    if (response && !response.ok) {
      const result = await response.json().catch(() => null);
      setError(
        result && typeof result.error === 'string'
          ? result.error
          : 'Could not load this stream roster.',
      );
      return;
    }

    const cachedRoster = await somaaOfflineDb.classroom_rosters.get(`${schoolId}:${streamId}`);
    if (!cachedRoster) {
      setError('This stream has not been cached on this device. Connect to the internet once to enable offline roll-call.');
      setLearners([]);
      setStatuses({});
      return;
    }

    setLearners(cachedRoster.learners);
    const rows = await somaaOfflineDb.offline_attendance
      .where('[school_id+learner_id+date]')
      .anyOf(cachedRoster.learners.map((learner) => [schoolId, learner.id, date] as [string, string, string]))
      .toArray();
    const nextStatuses: Record<string, AttendanceStatus | ''> = {};
    for (const learner of cachedRoster.learners) nextStatuses[learner.id] = '';
    for (const row of rows) nextStatuses[row.learner_id] = row.status;
    setStatuses(nextStatuses);
  }, [date, schoolId, streamId]);

  useEffect(() => {
    void loadRoster();
  }, [loadRoster]);

  useEffect(() => {
    if (!schoolId || !online || pendingCount === 0) return;
    const timer = window.setTimeout(() => void syncPending(), 700);
    return () => window.clearTimeout(timer);
  }, [online, pendingCount, schoolId, syncPending]);

  useEffect(() => {
    const syncOnReconnect = () => void syncPending();
    window.addEventListener('online', syncOnReconnect);
    return () => window.removeEventListener('online', syncOnReconnect);
  }, [syncPending]);

  useEffect(() => {
    if (!streamId || !month) {
      setMonthlyData(null);
      return;
    }
    let active = true;
    setMonthlyLoading(true);
    setMonthlyError('');
    const params = new URLSearchParams({ month, streamId });
    fetch(`/api/dashboard/attendance/monthly?${params.toString()}`, { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load the monthly register.');
        if (active) setMonthlyData(result);
      })
      .catch((loadError: unknown) => {
        if (active) {
          setMonthlyData(null);
          setMonthlyError(loadError instanceof Error ? loadError.message : 'Could not load the monthly register.');
        }
      })
      .finally(() => {
        if (active) setMonthlyLoading(false);
      });
    return () => {
      active = false;
    };
  }, [month, streamId]);

  async function markAttendance(learnerId: string, value: AttendanceStatus | '') {
    setStatuses((current) => ({ ...current, [learnerId]: value }));
    setNotice('');
    if (!value || !schoolId) return;
    try {
      await saveAttendanceOffline({ schoolId, learnerId, date, status: value });
      await refreshPendingCount(schoolId);
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save this roll-call entry.');
    }
  }

  function downloadMonthlyCsv() {
    if (!monthlyData) return;
    const csvCell = (value: string | number) => {
      const text = String(value);
      const safe = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
      return `"${safe.replaceAll('"', '""')}"`;
    };
    const rows = [
      ['Admission Number', 'Learner Name', 'Days Present', 'Days Absent', 'Late Count', 'Days Recorded', 'Attendance Percentage', 'Flag'],
      ...monthlyRows.map((row) => [
        row.admission_number,
        `${row.first_name} ${row.last_name}`,
        row.present,
        row.absent,
        row.late,
        row.daysRecorded,
        `${row.attendancePercent}%`,
        row.flagged ? '3+ absences' : '',
      ]),
    ];
    const content = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${monthlyData.stream.grade_level}-${monthlyData.stream.stream_name}-${month}-attendance-register.csv`.replace(/[^a-zA-Z0-9._-]/g, '-');
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mx-auto max-w-7xl">
      <div className="attendance-daily flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-[#D97706]">CLASSROOM</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Daily attendance</h1>
          <p className="mt-2 text-sm text-slate-600">Roll-call saves on this device and syncs when connectivity returns.</p>
        </div>
        <div
          role="status"
          className={`inline-flex items-center gap-2 self-start rounded-full px-3 py-2 text-sm font-semibold sm:self-auto ${
            online && pendingCount === 0
              ? 'bg-emerald-50 text-emerald-800'
              : 'bg-amber-50 text-amber-800'
          }`}
        >
          {syncing ? <LoaderCircle size={16} className="animate-spin" /> : online ? <Wifi size={16} /> : <CloudOff size={16} />}
          {!online ? 'Offline · Pending sync' : syncing ? 'Syncing…' : pendingCount ? `${pendingCount} pending sync` : 'Online · Synced'}
        </div>
      </div>

      {error && <p role="alert" className="attendance-daily mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="attendance-daily mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <section className="attendance-daily mt-7 glass-card p-5">
        <div className="grid gap-4 md:grid-cols-2">
          <label className="text-sm font-medium text-slate-700">
            Attendance date
            <input
              className={fieldClass}
              type="date"
              max={localDate()}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Stream
            <select className={fieldClass} value={streamId} onChange={(event) => setStreamId(event.target.value)}>
              <option value="">Select stream</option>
              {streams.map((stream) => (
                <option key={stream.id} value={stream.id}>{stream.grade_level} · {stream.stream_name}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className="attendance-daily mt-6 overflow-hidden glass-card">
        <div className="flex items-center gap-3 border-b border-slate-200 p-5">
          <CalendarDays className="text-[#065F46]" size={20} />
          <div>
            <h2 className="font-bold text-[#0F172A]">{selectedStream ? `${selectedStream.grade_level} · ${selectedStream.stream_name}` : 'Roll-call roster'}</h2>
            <p className="mt-1 text-sm text-slate-500">{date} · {learners.length} active learner{learners.length === 1 ? '' : 's'}</p>
          </div>
        </div>
        {loading ? (
          <div className="p-12 text-center text-sm text-slate-500">Loading attendance…</div>
        ) : !streamId ? (
          <p className="p-10 text-center text-sm text-slate-500">Choose a stream to begin roll-call.</p>
        ) : learners.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">No cached learners are available for this stream.</p>
        ) : (
          <>
            {/* Mobile one-tap roll-call cards */}
            <div className="divide-y divide-slate-200/60 md:hidden">
              {learners.map((learner) => {
                const current = statuses[learner.id] ?? '';
                return (
                  <div key={learner.id} className="space-y-2.5 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-[#0F172A]">{learner.first_name} {learner.last_name}</p>
                        <p className="font-mono text-xs text-slate-500">{learner.admission_number}</p>
                      </div>
                      {current && (
                        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold capitalize ${
                          current === 'present'
                            ? 'bg-emerald-100 text-emerald-800'
                            : current === 'late'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-red-100 text-red-800'
                        }`}>
                          {current}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          ['present', 'Present', 'bg-[#065F46] text-white border-[#065F46]'],
                          ['absent', 'Absent', 'bg-red-600 text-white border-red-600'],
                          ['late', 'Late', 'bg-[#D97706] text-white border-[#D97706]'],
                        ] as const
                      ).map(([value, label, activeStyle]) => (
                        <button
                          key={value}
                          type="button"
                          onClick={() => void markAttendance(learner.id, current === value ? '' : value)}
                          className={`rounded-xl border py-2 text-xs font-bold transition active:scale-95 ${
                            current === value
                              ? activeStyle
                              : 'border-white/80 bg-white/75 text-slate-700 hover:bg-white'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop roll-call table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-5 py-3">Admission no.</th>
                  <th scope="col" className="px-5 py-3">Learner</th>
                  <th scope="col" className="min-w-52 px-5 py-3">Attendance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {learners.map((learner) => (
                  <tr key={learner.id}>
                    <td className="whitespace-nowrap px-5 py-3 font-medium text-slate-800">{learner.admission_number}</td>
                    <td className="whitespace-nowrap px-5 py-3 text-slate-700">{learner.first_name} {learner.last_name}</td>
                    <td className="px-5 py-2">
                      <select
                        aria-label={`Attendance for ${learner.first_name} ${learner.last_name}`}
                        className="w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-[#065F46]"
                        value={statuses[learner.id] ?? ''}
                        onChange={(event) => void markAttendance(learner.id, event.target.value as AttendanceStatus | '')}
                      >
                        <option value="">Not marked</option>
                        <option value="present">Present</option>
                        <option value="absent">Absent</option>
                        <option value="late">Late</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>

      <section className="monthly-register mt-7 overflow-hidden glass-card">
        <div className="register-controls flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 p-5">
          <div>
            <p className="text-sm font-semibold text-[#D97706]">ATTENDANCE REPORT</p>
            <h2 className="mt-1 text-xl font-bold text-[#0F172A]">Monthly Register &amp; Export</h2>
            <p className="mt-1 text-xs text-slate-500">Attendance percentage treats late arrivals as attended days.</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm font-medium text-slate-700">Month
              <input type="month" max={localDate().slice(0, 7)} className={fieldClass} value={month} onChange={(event) => setMonth(event.target.value)} />
            </label>
            <button type="button" disabled={!monthlyData || monthlyLoading} onClick={downloadMonthlyCsv} className="inline-flex items-center gap-1.5 rounded-lg border border-[#065F46] px-3 py-2.5 text-sm font-semibold text-[#065F46] disabled:opacity-50">
              <Download size={15} /> Export CSV
            </button>
            <button type="button" disabled={!monthlyData || monthlyLoading} onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#065F46] px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              <Printer size={15} /> Print / Save PDF
            </button>
          </div>
        </div>
        {monthlyError && <p role="alert" className="register-controls m-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{monthlyError}</p>}
        {monthlyLoading ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm text-slate-500"><LoaderCircle size={18} className="animate-spin" /> Loading monthly register…</div>
        ) : !streamId ? (
          <p className="p-10 text-center text-sm text-slate-500">Choose a stream to view its monthly register.</p>
        ) : monthlyData ? (
          <div className="p-5">
            <header className="mb-4 text-center">
              <h3 className="text-lg font-bold uppercase text-[#0F172A]">{monthlyData.school.name}</h3>
              <p className="mt-1 text-sm font-semibold">{monthlyData.stream.grade_level} · {monthlyData.stream.stream_name} · Attendance Register · {month}</p>
            </header>
            <div className="space-y-2.5 md:hidden print:hidden">
              {monthlyRows.map((row) => (
                <div key={row.id} className={`rounded-2xl border p-3.5 ${row.flagged ? 'border-red-200 bg-red-50/70' : 'border-white/80 bg-white/70'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#0F172A]">{row.first_name} {row.last_name}</p>
                      <p className="font-mono text-xs text-slate-500">{row.admission_number}</p>
                    </div>
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-extrabold text-[#065F46]">
                      {row.daysRecorded ? `${row.attendancePercent}%` : '—'}
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <span className="rounded-lg bg-white/80 px-2 py-0.5 font-semibold text-emerald-800">Present: {row.present}</span>
                    <span className="rounded-lg bg-white/80 px-2 py-0.5 font-semibold text-red-700">Absent: {row.absent}</span>
                    <span className="rounded-lg bg-white/80 px-2 py-0.5 font-semibold text-amber-800">Late: {row.late}</span>
                    {row.flagged && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">3+ absences</span>}
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block print:block">
              <table className="attendance-register-table min-w-full border-collapse text-left text-xs sm:text-sm">
                <thead className="bg-slate-100 text-slate-700"><tr>
                  {['Admission No.', 'Learner Name', 'Days Present', 'Days Absent', 'Late', 'Days Recorded', 'Attendance %', 'Flag'].map((heading) => <th key={heading} className="whitespace-nowrap border border-slate-300 px-2 py-2">{heading}</th>)}
                </tr></thead>
                <tbody>
                  {monthlyRows.map((row) => <tr key={row.id} className={row.flagged ? 'bg-red-50' : 'odd:bg-white even:bg-slate-50'}>
                    <td className="whitespace-nowrap border border-slate-300 px-2 py-2">{row.admission_number}</td>
                    <td className="whitespace-nowrap border border-slate-300 px-2 py-2 font-medium">{row.first_name} {row.last_name}</td>
                    <td className="border border-slate-300 px-2 py-2 text-center">{row.present}</td>
                    <td className="border border-slate-300 px-2 py-2 text-center">{row.absent}</td>
                    <td className="border border-slate-300 px-2 py-2 text-center">{row.late}</td>
                    <td className="border border-slate-300 px-2 py-2 text-center">{row.daysRecorded}</td>
                    <td className="border border-slate-300 px-2 py-2 text-center">{row.daysRecorded ? `${row.attendancePercent}%` : '—'}</td>
                    <td className="whitespace-nowrap border border-slate-300 px-2 py-2 font-semibold text-red-700">{row.flagged ? '3+ absences' : '—'}</td>
                  </tr>)}
                  {!monthlyRows.length && <tr><td colSpan={8} className="border border-slate-300 p-8 text-center text-slate-500">No active learners in this stream.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-slate-500">Flagged learners have at least three recorded absences during the selected month. Unmarked days are excluded from the percentage.</p>
            <div className="mt-12 grid grid-cols-2 gap-10 text-center text-sm">
              <div><div className="h-8 border-b border-slate-500" /><p className="mt-2 font-semibold">Class Teacher&apos;s Signature / Date</p></div>
              <div><div className="h-8 border-b border-slate-500" /><p className="mt-2 font-semibold">Principal&apos;s Signature / Date</p></div>
            </div>
          </div>
        ) : (
          <p className="p-10 text-center text-sm text-slate-500">Monthly register is unavailable.</p>
        )}
      </section>
      <style jsx global>{`
        @media print {
          @page { size: A4 landscape; margin: 10mm; }
          body { background: white !important; }
          body * { visibility: hidden !important; }
          .monthly-register, .monthly-register * { visibility: visible !important; }
          .monthly-register { position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; max-width: none !important; margin: 0 !important; border: 0 !important; }
          .register-controls, aside, nav { display: none !important; }
          main { padding: 0 !important; }
          .attendance-register-table { font-size: 8pt !important; }
          .attendance-register-table th, .attendance-register-table td { padding: 3px !important; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>
    </div>
  );
}
