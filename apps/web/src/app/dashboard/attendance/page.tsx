'use client';

import { CalendarDays, CloudOff, LoaderCircle, Wifi } from 'lucide-react';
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

  const selectedStream = useMemo(() => streams.find((stream) => stream.id === streamId), [streams, streamId]);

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

  return (
    <div className="mx-auto max-w-7xl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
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

      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <section className="mt-7 rounded-xl border border-slate-200 bg-white p-5">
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

      <section className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white">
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
          <div className="overflow-x-auto">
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
        )}
      </section>
    </div>
  );
}
