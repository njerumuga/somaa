export default function DashboardLoading() {
  return (
    <div className="mx-auto max-w-7xl animate-pulse space-y-6">
      <div className="space-y-2">
        <div className="h-3.5 w-32 rounded bg-slate-200" />
        <div className="h-8 w-64 rounded-lg bg-slate-200" />
        <div className="h-4 w-96 max-w-full rounded bg-slate-100" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-28 rounded-xl border border-slate-200 bg-white p-5" />
        <div className="h-28 rounded-xl border border-slate-200 bg-white p-5" />
        <div className="h-28 rounded-xl border border-slate-200 bg-white p-5" />
      </div>
      <div className="h-72 rounded-xl border border-slate-200 bg-white p-6" />
    </div>
  );
}
