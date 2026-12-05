'use client';

import { useEffect, useState } from 'react';
import { Download, LoaderCircle, Printer } from 'lucide-react';

interface ClassRoster {
  school: { name: string; motto: string | null; logo_url: string | null };
  stream: { grade_level: string; stream_name: string };
  includeGuardian: boolean;
  learners: Array<{
    admission_number: string;
    full_name: string;
    gender: string | null;
    nemis_upi: string | null;
    guardian_name: string | null;
    guardian_phone: string | null;
  }>;
}

function csvCell(value: string | null | undefined): string {
  const text = value ?? '';
  const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replaceAll('"', '""')}"`;
}

export default function ClassRosterPrintPage() {
  const [roster, setRoster] = useState<ClassRoster | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const streamId = params.get('streamId');
    const shouldPrint = params.get('print') === '1';
    if (!streamId) {
      setError('Choose a class stream to print.');
      setLoading(false);
      return;
    }

    fetch(`/api/dashboard/students/roster?streamId=${encodeURIComponent(streamId)}`, { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load this class roster.');
        if (active) {
          setRoster(result);
          if (shouldPrint) window.setTimeout(() => window.print(), 400);
        }
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load this class roster.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  function downloadCsv() {
    if (!roster) return;
    const headers = [
      'Admission Number',
      'Learner Full Name',
      'Gender',
      'UPI/NEMIS Number',
      ...(roster.includeGuardian ? ['Guardian Name', 'Guardian Phone'] : []),
      'Score / 100',
      'Remarks',
    ];
    const rows = roster.learners.map((learner) => [
      learner.admission_number,
      learner.full_name,
      learner.gender ?? '',
      learner.nemis_upi ?? '',
      ...(roster.includeGuardian ? [learner.guardian_name ?? '', learner.guardian_phone ?? ''] : []),
      '',
      '',
    ]);
    const csv = `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${roster.stream.grade_level}-${roster.stream.stream_name}-class-list.csv`.replace(/[^a-zA-Z0-9._-]/g, '-');
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <div className="no-print mx-auto mb-5 flex max-w-6xl flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">Print this page or choose “Save as PDF” in the print dialog.</p>
        {roster && (
          <div className="flex gap-2">
            <button type="button" onClick={downloadCsv} className="inline-flex items-center gap-2 rounded-lg border border-[#065F46] px-4 py-2 text-sm font-semibold text-[#065F46]">
              <Download size={16} /> Download CSV
            </button>
            <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2 text-sm font-semibold text-white">
              <Printer size={16} /> Print / Save PDF
            </button>
          </div>
        )}
      </div>
      {error && <p role="alert" className="mx-auto max-w-6xl rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
          <LoaderCircle size={18} className="animate-spin" /> Loading class roster…
        </div>
      ) : roster && (
        <article className="roster-print-page mx-auto max-w-6xl bg-white p-6 shadow-sm sm:p-10">
          <header className="flex items-center justify-center gap-5 border-b-2 border-[#065F46] pb-5 text-center">
            {roster.school.logo_url && <img src={roster.school.logo_url} alt="" className="h-16 max-w-24 object-contain" />}
            <div>
              <h1 className="text-2xl font-extrabold uppercase text-[#0F172A]">{roster.school.name}</h1>
              {roster.school.motto && <p className="mt-1 text-sm italic text-slate-600">{roster.school.motto}</p>}
              <h2 className="mt-3 text-lg font-bold">{roster.stream.grade_level} · {roster.stream.stream_name} Class List</h2>
            </div>
          </header>
          <table className="mt-5 w-full table-fixed border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-100">
                <th className="w-[8%] border border-slate-400 p-2">No.</th>
                <th className="w-[14%] border border-slate-400 p-2">Admission No.</th>
                <th className="w-[19%] border border-slate-400 p-2">Learner Full Name</th>
                <th className="w-[7%] border border-slate-400 p-2">Gender</th>
                <th className="w-[12%] border border-slate-400 p-2">UPI / NEMIS</th>
                {roster.includeGuardian && <>
                  <th className="w-[14%] border border-slate-400 p-2">Guardian Name</th>
                  <th className="w-[13%] border border-slate-400 p-2">Guardian Phone</th>
                </>}
                <th className="w-[8%] border border-slate-400 p-2">Score / 100</th>
                <th className="border border-slate-400 p-2">Remarks</th>
              </tr>
            </thead>
            <tbody>
              {roster.learners.map((learner, index) => (
                <tr key={learner.admission_number} className="h-10">
                  <td className="border border-slate-400 p-2">{index + 1}</td>
                  <td className="border border-slate-400 p-2">{learner.admission_number}</td>
                  <td className="border border-slate-400 p-2">{learner.full_name}</td>
                  <td className="border border-slate-400 p-2">{learner.gender ?? ''}</td>
                  <td className="border border-slate-400 p-2">{learner.nemis_upi ?? ''}</td>
                  {roster.includeGuardian && <>
                    <td className="border border-slate-400 p-2">{learner.guardian_name ?? ''}</td>
                    <td className="border border-slate-400 p-2">{learner.guardian_phone ?? ''}</td>
                  </>}
                  <td className="border border-slate-400 p-2" />
                  <td className="border border-slate-400 p-2" />
                </tr>
              ))}
            </tbody>
          </table>
          {!roster.learners.length && <p className="py-12 text-center text-sm text-slate-500">No active learners in this stream.</p>}
        </article>
      )}
      <style jsx global>{`
        @media print {
          @page { size: A4 landscape; margin: 10mm; }
          body { background: white !important; }
          aside, nav, .no-print { display: none !important; }
          main { min-height: 0 !important; padding: 0 !important; }
          .roster-print-page { max-width: none !important; padding: 0 !important; box-shadow: none !important; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>
    </main>
  );
}
