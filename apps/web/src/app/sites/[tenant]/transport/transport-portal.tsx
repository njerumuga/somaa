'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { MapPin, MessageCircle, ShieldCheck } from 'lucide-react';

interface LiveRoute {
  id: string;
  route_name: string;
  vehicle_reg: string;
  is_active_trip: boolean;
  latestLocation: {
    lat: number;
    lng: number;
    speed_kmh: number | null;
    recorded_at: string;
  } | null;
}

interface Learner {
  id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
}

interface PortalData {
  routes: LiveRoute[];
  learners: Learner[];
}

interface IssuedPickup {
  pickupCode: string;
  learnerName: string;
  admissionNumber: string;
  collectorName: string;
  collectorPhone: string;
  expiresAt: string;
}

const fieldClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

function formatPing(value: string) {
  return new Intl.DateTimeFormat('en-KE', {
    timeZone: 'Africa/Nairobi',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function buildCollectorWhatsAppUrl(schoolName: string, pickup: IssuedPickup): string {
  const digits = pickup.collectorPhone.replace(/\D/g, '');
  const text = [
    `*${schoolName} — Gate Pickup Pass*`,
    `Learner: ${pickup.learnerName} (${pickup.admissionNumber})`,
    `Authorized Collector: ${pickup.collectorName}`,
    `Pickup Code: *${pickup.pickupCode}*`,
    `Valid until: ${formatPing(pickup.expiresAt)}`,
    `Present this code and your ID at the school gate.`,
  ].join('\n');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function GuardianTransportPortal({
  schoolName,
  schoolSlug,
}: {
  schoolName: string;
  schoolSlug: string;
}) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [portal, setPortal] = useState<PortalData | null>(null);
  const [learnerId, setLearnerId] = useState('');
  const [collectorName, setCollectorName] = useState('');
  const [collectorPhone, setCollectorPhone] = useState('');
  const [issuedPickup, setIssuedPickup] = useState<IssuedPickup | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadPortal = useCallback(async () => {
    const response = await fetch(`/api/public/transport/${encodeURIComponent(schoolSlug)}`, {
      cache: 'no-store',
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load live transport data.');
    setPortal(result);
    setLearnerId((current) => current || result.learners[0]?.id || '');
  }, [schoolSlug]);

  useEffect(() => {
    let active = true;
    void fetch(`/api/public/transport/${encodeURIComponent(schoolSlug)}`, { cache: 'no-store' })
      .then(async (response) => {
        if (response.status === 401) return null;
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load live transport data.');
        return result as PortalData;
      })
      .then((result) => {
        if (!active || !result) return;
        setPortal(result);
        setLearnerId(result.learners[0]?.id ?? '');
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load live transport data.');
      });
    return () => {
      active = false;
    };
  }, [schoolSlug]);

  useEffect(() => {
    if (!portal) return;
    const intervalId = window.setInterval(() => {
      void loadPortal().catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : 'Could not refresh bus locations.');
      });
    }, 10_000);
    return () => window.clearInterval(intervalId);
  }, [loadPortal, portal]);

  async function submit(action: Record<string, unknown>, successMessage: string): Promise<boolean> {
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/public/transport/${encodeURIComponent(schoolSlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not complete the request.');
      if (action.action === 'request-code') {
        setChallengeId(result.challengeId);
        setNotice(result.previewOtp ? `${result.message} (Test OTP: ${result.previewOtp})` : result.message);
      } else if (action.action === 'verify-code') {
        await loadPortal();
        setNotice('Guardian phone verified. Live routes will refresh automatically.');
      } else {
        const channelLabel = result.channel === 'whatsapp' ? 'via WhatsApp' : 'to your registered guardian number';
        const baseMsg = `Pickup code sent ${channelLabel}. It expires in 15 minutes.`;
        setNotice(result.previewOtp ? `${baseMsg} (Test Pickup OTP: ${result.previewOtp})` : (successMessage || baseMsg));
        if (result.pickupCode) {
          setIssuedPickup({
            pickupCode: result.pickupCode,
            learnerName: result.learnerName,
            admissionNumber: result.admissionNumber,
            collectorName: result.collectorName,
            collectorPhone: result.collectorPhone,
            expiresAt: result.expiresAt,
          });
        }
      }
      return true;
    } catch (submitError: unknown) {
      setError(submitError instanceof Error ? submitError.message : 'Could not complete the request.');
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  function requestCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit({ action: 'request-code', phone }, '');
  }

  function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit({ action: 'verify-code', challengeId, code }, '');
  }

  function createPickup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIssuedPickup(null);
    void submit({
      action: 'create-pickup',
      learnerId,
      collectorName,
      collectorPhone,
    }, '')
      .then((created) => {
        if (created) {
          setCollectorName('');
          setCollectorPhone('');
        }
      });
  }

  async function signOut() {
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/public/transport/${encodeURIComponent(schoolSlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not sign out.');
      setPortal(null);
      setChallengeId('');
      setCode('');
      setIssuedPickup(null);
      setNotice('You have signed out of the guardian transport portal.');
    } catch (signOutError: unknown) {
      setError(signOutError instanceof Error ? signOutError.message : 'Could not sign out.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 sm:px-6 sm:py-16">
      <div className="mx-auto max-w-4xl">
        <a href={`/sites/${encodeURIComponent(schoolSlug)}`} className="text-sm font-semibold text-[#065F46] hover:underline">
          ← {schoolName} home
        </a>
        <header className="mt-8">
          <p className="flex items-center gap-2 text-sm font-bold uppercase tracking-[0.16em] text-[#D97706]">
            <ShieldCheck size={17} /> Guardian transport portal
          </p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[#0F172A] sm:text-4xl">
            {schoolName} live transport
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
            Verify the phone number registered with the school to view active bus locations or issue a time-limited pickup code.
          </p>
        </header>

        {error && <p role="alert" className="mt-6 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="mt-6 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

        {!portal && !challengeId && (
          <form onSubmit={requestCode} className="mt-7 max-w-xl rounded-xl border border-slate-200 bg-white p-5 sm:p-7">
            <h2 className="font-bold text-[#0F172A]">Verify your guardian phone</h2>
            <p className="mt-1 text-xs text-slate-500">We&apos;ll send a 6-digit code via WhatsApp (with automatic SMS fallback).</p>
            <label className="mt-4 block text-sm font-medium text-slate-700">
              Registered Kenyan mobile number
              <input
                className={fieldClass}
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                required
                maxLength={24}
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="+254 7XX XXX XXX"
              />
            </label>
            <button disabled={submitting} className="mt-5 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {submitting ? 'Requesting…' : 'Send verification code'}
            </button>
          </form>
        )}

        {!portal && challengeId && (
          <form onSubmit={verifyCode} className="mt-7 max-w-xl rounded-xl border border-slate-200 bg-white p-5 sm:p-7">
            <h2 className="font-bold text-[#0F172A]">Enter your six-digit code</h2>
            <label className="mt-4 block text-sm font-medium text-slate-700">
              Verification code
              <input
                className={fieldClass}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                minLength={6}
                maxLength={6}
                pattern="[0-9]{6}"
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </label>
            <button disabled={submitting} className="mt-5 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {submitting ? 'Verifying…' : 'Verify and continue'}
            </button>
          </form>
        )}

        {portal && (
          <>
            <div className="mt-6 flex justify-end">
              <button disabled={submitting} onClick={() => void signOut()} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">Sign out</button>
            </div>
            <section className="mt-7 rounded-xl border border-slate-200 bg-white p-5 sm:p-7">
              <h2 className="font-bold text-[#0F172A]">Active school buses</h2>
              <p className="mt-1 text-sm text-slate-500">Locations refresh every 10 seconds. Only active trips are shown.</p>
              {portal.routes.length ? (
                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  {portal.routes.map((route) => (
                    <article key={route.id} className="rounded-lg border border-emerald-100 bg-emerald-50/50 p-4">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <h3 className="font-bold text-[#0F172A]">{route.route_name}</h3>
                          <p className="mt-1 text-sm text-slate-600">{route.vehicle_reg}</p>
                        </div>
                        <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">Trip active</span>
                      </div>
                      {route.latestLocation ? (
                        <div className="mt-4 text-sm">
                          <p className="flex items-center gap-2 font-semibold text-[#065F46]">
                            <MapPin size={16} /> {route.latestLocation.lat.toFixed(5)}, {route.latestLocation.lng.toFixed(5)}
                          </p>
                          <p className="mt-2 text-slate-600">
                            Speed: {route.latestLocation.speed_kmh === null ? '—' : `${Number(route.latestLocation.speed_kmh).toFixed(1)} km/h`}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">Last ping: {formatPing(route.latestLocation.recorded_at)}</p>
                          <a
                            className="mt-3 inline-block text-xs font-semibold text-[#065F46] underline"
                            href={`https://www.openstreetmap.org/?mlat=${route.latestLocation.lat}&mlon=${route.latestLocation.lng}#map=16/${route.latestLocation.lat}/${route.latestLocation.lng}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open location map
                          </a>
                        </div>
                      ) : (
                        <p className="mt-4 text-sm text-slate-500">Waiting for the driver&apos;s first location update.</p>
                      )}
                    </article>
                  ))}
                </div>
              ) : (
                <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">There are no active bus trips right now.</p>
              )}
            </section>

            <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-7">
              <h2 className="font-bold text-[#0F172A]">Authorize a learner pickup</h2>
              <p className="mt-1 text-sm text-slate-500">A six-digit code will be sent via WhatsApp or SMS and expires in 15 minutes.</p>

              {issuedPickup && (
                <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">Active Gate Pickup Pass</p>
                      <p className="mt-1 text-lg font-extrabold tracking-widest text-[#0F172A]">
                        Code: {issuedPickup.pickupCode}
                      </p>
                      <p className="mt-1 text-sm text-slate-700">
                        {issuedPickup.learnerName} ({issuedPickup.admissionNumber}) · Collector: <strong>{issuedPickup.collectorName}</strong> ({issuedPickup.collectorPhone})
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">Expires at {formatPing(issuedPickup.expiresAt)}</p>
                    </div>
                    <a
                      href={buildCollectorWhatsAppUrl(schoolName, issuedPickup)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 rounded-lg bg-[#25D366] px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#1ebe5d]"
                    >
                      <MessageCircle size={17} /> Send to Collector via WhatsApp
                    </a>
                  </div>
                </div>
              )}

              {portal.learners.length ? (
                <form onSubmit={createPickup} className="mt-4 grid gap-4 md:grid-cols-2">
                  <label className="text-sm font-medium text-slate-700">
                    Learner
                    <select className={fieldClass} value={learnerId} required onChange={(event) => setLearnerId(event.target.value)}>
                      {portal.learners.map((learner) => (
                        <option key={learner.id} value={learner.id}>
                          {learner.first_name} {learner.last_name} · {learner.admission_number}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm font-medium text-slate-700">
                    Authorized collector name
                    <input className={fieldClass} required minLength={2} maxLength={120} value={collectorName} onChange={(event) => setCollectorName(event.target.value)} />
                  </label>
                  <label className="text-sm font-medium text-slate-700">
                    Collector phone
                    <input className={fieldClass} type="tel" required maxLength={24} value={collectorPhone} onChange={(event) => setCollectorPhone(event.target.value)} placeholder="+254 7XX XXX XXX" />
                  </label>
                  <div className="flex items-end">
                    <button disabled={submitting || !learnerId} className="rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                      {submitting ? 'Sending…' : 'Send pickup OTP'}
                    </button>
                  </div>
                </form>
              ) : (
                <p className="mt-4 text-sm text-slate-600">No active learners are linked to this guardian account.</p>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
