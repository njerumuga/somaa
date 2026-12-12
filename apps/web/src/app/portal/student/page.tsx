'use client';

import { useCallback, useEffect, useState } from 'react';
import { BookOpenCheck, CalendarCheck, CalendarClock, LoaderCircle, Megaphone } from 'lucide-react';
import { AssessmentHub } from '../../../components/portal/assessment-hub';

interface StudentPortalData {
  students: Array<{ id: string; name: string; admissionNumber: string }>;
  selectedStudent: null | {
    id: string;
    name: string;
    schoolName: string;
    grade: string;
    assessments: Array<{ subject_name: string; raw_score: number | null; cbc_level: string | null; teacher_remarks: string | null; updated_at: string }>;
    attendance: Array<{ date: string; status: string }>;
    notices: Array<{ id: string; title: string; body: string; published_at: string | null }>;
    timetable?: {
      bellSlots: Array<{ day_of_week: number; period_index: number; start_time: string; end_time: string; label: string; slot_type: string }>;
      entries: Array<{ day_of_week: number; period_index: number; subject_name: string; teacher_name: string; room_name: string | null }>;
    };
  };
}

export default function StudentPortalPage() {
  const [data, setData] = useState<StudentPortalData>({ students: [], selectedStudent: null });
  const [studentId, setStudentId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async (id?: string) => {
    setLoading(true);
    setError('');
    try {
      const query = id ? `?studentId=${encodeURIComponent(id)}` : '';
      const response = await fetch(`/api/portal/student${query}`, { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load the student portal.');
      setData(result);
      if (result.selectedStudent) setStudentId(result.selectedStudent.id);
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load the student portal.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <header className="rounded-2xl bg-[#0F172A] p-6 text-white sm:flex sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-emerald-300">SOMAA STUDENT PORTAL</p>
            <h1 className="mt-2 text-2xl font-bold">Your learning dashboard</h1>
            <p className="mt-1 text-sm text-slate-300">CBC results, attendance and school notices.</p>
          </div>
          {data.students.length > 1 && <label className="mt-5 block text-sm font-medium sm:mt-0">Student account
            <select className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 sm:min-w-64" value={studentId} onChange={(event) => { setStudentId(event.target.value); void loadData(event.target.value); }}>
              {data.students.map((student) => <option key={student.id} value={student.id}>{student.name} · {student.admissionNumber}</option>)}
            </select>
          </label>}
        </header>

        {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {loading ? (
          <div className="mt-12 flex items-center justify-center gap-2 text-sm text-slate-500"><LoaderCircle size={18} className="animate-spin" /> Loading your school records…</div>
        ) : !data.selectedStudent ? (
          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-8 text-center">
            <h2 className="font-bold text-slate-900">No learner account linked</h2>
            <p className="mt-2 text-sm text-slate-600">Sign in with your verified school-registered email or phone.</p>
          </section>
        ) : (
          <>
            <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-xl font-bold text-[#0F172A]">{data.selectedStudent.name}</h2>
              <p className="mt-1 text-sm text-slate-600">{data.selectedStudent.schoolName} · {data.selectedStudent.grade}</p>
            </section>
            <AssessmentHub role="student" learnerId={data.selectedStudent.id} />
            <div className="mt-5 grid gap-5 lg:grid-cols-2">
              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-2"><BookOpenCheck className="text-[#065F46]" size={20} /><h2 className="font-bold text-[#0F172A]">CBC results</h2></div>
                <div className="mt-4 space-y-3">
                  {data.selectedStudent.assessments.map((assessment, index) => (
                    <article key={`${assessment.subject_name}-${assessment.updated_at}-${index}`} className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3 last:border-0">
                      <div><p className="font-semibold text-slate-800">{assessment.subject_name}</p><p className="text-xs text-slate-500">{assessment.teacher_remarks || '—'}</p></div>
                      <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-sm font-bold text-emerald-800">{assessment.cbc_level ?? (assessment.raw_score === null ? '—' : `${assessment.raw_score}%`)}</span>
                    </article>
                  ))}
                  {!data.selectedStudent.assessments.length && <p className="text-sm text-slate-500">No results have been published.</p>}
                </div>
              </section>
              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-2"><CalendarCheck className="text-[#065F46]" size={20} /><h2 className="font-bold text-[#0F172A]">Attendance</h2></div>
                <div className="mt-4 space-y-2">
                  {data.selectedStudent.attendance.map((record) => (
                    <div key={record.date} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
                      <span>{new Date(`${record.date}T00:00:00`).toLocaleDateString('en-KE')}</span><span className="font-semibold capitalize">{record.status}</span>
                    </div>
                  ))}
                  {!data.selectedStudent.attendance.length && <p className="text-sm text-slate-500">No attendance records yet.</p>}
                </div>
              </section>
            </div>
            <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-2"><Megaphone className="text-[#065F46]" size={20} /><h2 className="font-bold text-[#0F172A]">School notices</h2></div>
              <div className="mt-4 space-y-3">
                {data.selectedStudent.notices.map((notice) => (
                  <article key={notice.id} className="rounded-lg bg-slate-50 p-4">
                    <h3 className="font-semibold text-slate-800">{notice.title}</h3>
                    <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-600">{notice.body}</p>
                    {notice.published_at && <p className="mt-2 text-xs text-slate-400">{new Date(notice.published_at).toLocaleDateString('en-KE')}</p>}
                  </article>
                ))}
                {!data.selectedStudent.notices.length && <p className="text-sm text-slate-500">There are no current notices.</p>}
              </div>
            </section>
            {data.selectedStudent.timetable && data.selectedStudent.timetable.bellSlots.length > 0 && (
              <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-2">
                  <CalendarClock className="text-[#065F46]" size={20} />
                  <h2 className="font-bold text-[#0F172A]">Weekly Class Timetable</h2>
                </div>
                <div className="mt-4 overflow-x-auto">
                  <table className="min-w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                        <th className="px-3 py-2.5 font-bold">Time</th>
                        {[
                          { d: 1, label: 'Mon' },
                          { d: 2, label: 'Tue' },
                          { d: 3, label: 'Wed' },
                          { d: 4, label: 'Thu' },
                          { d: 5, label: 'Fri' },
                        ].map((day) => (
                          <th key={day.d} className="px-3 py-2.5 font-bold">{day.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {[...new Set(data.selectedStudent.timetable.bellSlots.map((b) => b.period_index))]
                        .sort((a, b) => a - b)
                        .map((period) => {
                          const sample = data.selectedStudent?.timetable?.bellSlots.find((b) => b.period_index === period);
                          return (
                            <tr key={period}>
                              <td className="whitespace-nowrap px-3 py-2 font-semibold text-slate-700">
                                {sample ? `${sample.start_time.slice(0, 5)}–${sample.end_time.slice(0, 5)}` : `P${period}`}
                              </td>
                              {[1, 2, 3, 4, 5].map((day) => {
                                const bell = data.selectedStudent?.timetable?.bellSlots.find(
                                  (b) => b.day_of_week === day && b.period_index === period,
                                );
                                if (!bell) return <td key={day} className="px-3 py-2 text-slate-400">—</td>;
                                if (bell.slot_type !== 'lesson') {
                                  return (
                                    <td key={day} className="px-3 py-2">
                                      <span className="inline-block rounded bg-slate-100 px-2 py-1 font-semibold text-slate-700">
                                        {bell.label}
                                      </span>
                                    </td>
                                  );
                                }
                                const lesson = data.selectedStudent?.timetable?.entries.find(
                                  (e) => e.day_of_week === day && e.period_index === period,
                                );
                                return (
                                  <td key={day} className="px-3 py-2">
                                    {lesson ? (
                                      <div className="rounded bg-emerald-50 px-2 py-1.5">
                                        <div className="font-bold text-slate-900">{lesson.subject_name}</div>
                                        <div className="text-[11px] text-slate-600">{lesson.teacher_name}</div>
                                        {lesson.room_name && (
                                          <div className="text-[10px] text-emerald-800">{lesson.room_name}</div>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="text-slate-400">—</span>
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
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
