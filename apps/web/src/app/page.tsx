import Link from 'next/link';

export default function SomaaLandingPage() {
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'somaa.sokohubonline.co.ke';
  return (
    <main className="min-h-screen flex flex-col justify-between">
      <header className="border-b bg-white px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-lg bg-somaa-primary text-white font-bold flex items-center justify-center">
            S
          </div>
          <span className="text-xl font-bold tracking-tight text-somaa-secondary">Somaa</span>
        </div>
        <div className="flex items-center gap-4">
          <Link href="/login" className="text-sm font-medium text-slate-600 hover:text-somaa-secondary">
            Portal Login
          </Link>
          <Link
            href="/onboarding"
            className="rounded-lg bg-somaa-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-95"
          >
            Launch Your School
          </Link>
        </div>
      </header>

      <section className="max-w-4xl mx-auto px-6 py-20 text-center">
        <span className="inline-block rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-somaa-primary mb-4">
          Built for Kenyan Primary, Junior & Secondary Schools
        </span>
        <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-somaa-secondary mb-6">
          Run Your Entire School, M-Pesa Fees & Website in One Place.
        </h1>
        <p className="text-lg text-slate-600 mb-8 max-w-2xl mx-auto">
          Instant school website on{' '}
          <code className="text-somaa-primary font-semibold">yourschool.{rootDomain}</code>,
          automated M-Pesa reconciliation, offline CBC grading, and a zero-login WhatsApp parent bot.
        </p>
        <div className="flex justify-center gap-4">
          <Link
            href="/onboarding"
            className="rounded-lg bg-somaa-primary px-6 py-3 font-semibold text-white shadow-sm hover:opacity-95"
          >
            Register Your School in 60 Seconds
          </Link>
        </div>
      </section>

      <footer className="border-t bg-white py-6 text-center text-xs text-slate-500">
        Somaa Technologies Kenya &bull; ODPC Data Protection Compliant
      </footer>
    </main>
  );
}
