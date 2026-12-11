'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { BusFront, LoaderCircle, MapPin, Radio, Route, Wifi } from 'lucide-react';
import { createBrowserSupabaseClient } from '../../../lib/supabase-browser';

interface Location {
  id: number;
  route_id: string;
  lat: number;
  lng: number;
  speed_kmh: number | null;
  recorded_at: string;
}

interface BusRoute {
  id: string;
  vehicle_reg: string;
  route_name: string;
  driver_id: string | null;
  driver_name: string;
  driver_phone: string;
  is_active_trip: boolean;
  updated_at: string;
  latestLocation: Location | null;
}

interface Driver {
  id: string;
  full_name: string;
  phone: string;
}

interface TransportData {
  schoolId: string;
  schoolSlug: string;
  role: 'admin' | 'principal' | 'driver';
  routes: BusRoute[];
  drivers: Driver[];
}

interface RouteForm {
  vehicleReg: string;
  routeName: string;
  driverId: string;
  driverName: string;
  driverPhone: string;
}

const emptyForm: RouteForm = {
  vehicleReg: '',
  routeName: '',
  driverId: '',
  driverName: '',
  driverPhone: '',
};

const fieldClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

function formatPing(value: string) {
  return new Intl.DateTimeFormat('en-KE', {
    timeZone: 'Africa/Nairobi',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export default function TransportPage() {
  const [data, setData] = useState<TransportData | null>(null);
  const [form, setForm] = useState<RouteForm>(emptyForm);
  const [selectedRouteId, setSelectedRouteId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const watchId = useRef<number | null>(null);
  const lastSentAt = useRef(0);

  const loadData = useCallback(async () => {
    const response = await fetch('/api/dashboard/transport', { cache: 'no-store' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load transport records.');
    setData(result);
    setSelectedRouteId((current) => current || result.routes[0]?.id || '');
  }, []);

  useEffect(() => {
    let active = true;
    void loadData()
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load transport records.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadData]);

  useEffect(() => {
    if (!data?.schoolId) return;
    const supabase = createBrowserSupabaseClient();
    const channel = supabase
      .channel(`school-bus-locations-${data.schoolId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'bus_locations',
        filter: `school_id=eq.${data.schoolId}`,
      }, (payload) => {
        const location = payload.new as Location;
        setData((current) => current ? {
          ...current,
          routes: current.routes.map((route) => route.id === location.route_id
            ? { ...route, latestLocation: location }
            : route),
        } : current);
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setError('Live location subscription disconnected. Refresh the page to reconnect.');
        }
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [data?.schoolId]);

  const selectedRoute = data?.routes.find((route) => route.id === selectedRouteId) ?? null;

  useEffect(() => {
    if (!selectedRoute?.is_active_trip) {
      setTracking(false);
      return;
    }
    if (!navigator.geolocation) {
      setError('This device does not support GPS location sharing.');
      return;
    }

    let active = true;
    setTracking(true);
    watchId.current = navigator.geolocation.watchPosition(
      async (position) => {
        if (!active || Date.now() - lastSentAt.current < 5_000) return;
        lastSentAt.current = Date.now();
        const response = await fetch('/api/dashboard/transport', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'location',
            routeId: selectedRoute.id,
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            speedKmh: position.coords.speed === null ? null : Math.max(0, position.coords.speed * 3.6),
          }),
        });
        const result = await response.json();
        if (!response.ok && active) {
          setError(result.error || 'Could not send this GPS update.');
          if (response.status === 403 || response.status === 409) setTracking(false);
        } else if (active) {
          setError('');
        }
      },
      (geoError) => {
        if (active) {
          setTracking(false);
          setError(geoError.code === geoError.PERMISSION_DENIED
            ? 'Allow location access to publish this bus trip.'
            : 'Could not read the device GPS location.');
        }
      },
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 15_000 },
    );

    return () => {
      active = false;
      if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
      setTracking(false);
    };
  }, [selectedRoute?.id, selectedRoute?.is_active_trip]);

  async function sendAction(action: Record<string, unknown>, successMessage: string): Promise<boolean> {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/transport', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update transport records.');
      setNotice(successMessage);
      await loadData();
      return true;
    } catch (actionError: unknown) {
      setError(actionError instanceof Error ? actionError.message : 'Could not update transport records.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  function createRoute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendAction({
      action: 'create-route',
      vehicleReg: form.vehicleReg,
      routeName: form.routeName,
      ...(data?.role === 'driver'
        ? {}
        : {
            driverId: form.driverId || null,
            driverName: form.driverName,
            driverPhone: form.driverPhone,
          }),
    }, 'Bus route created.').then((created) => {
      if (created) setForm(emptyForm);
    });
  }

  function selectDriver(driverId: string) {
    const driver = data?.drivers.find((person) => person.id === driverId);
    setForm((current) => ({
      ...current,
      driverId,
      driverName: driver?.full_name ?? current.driverName,
      driverPhone: driver?.phone ?? current.driverPhone,
    }));
  }

  async function toggleTrip(route: BusRoute) {
    await sendAction({
      action: 'set-trip',
      routeId: route.id,
      active: !route.is_active_trip,
    }, route.is_active_trip ? 'Bus trip stopped.' : 'Bus trip started. Allow location access to share live coordinates.');
  }

  if (loading) {
    return <div className="flex items-center justify-center gap-2 p-16 text-sm text-slate-500"><LoaderCircle className="animate-spin" size={18} /> Loading transport workspace…</div>;
  }

  return (
    <div className="mx-auto max-w-7xl">
      <p className="text-sm font-semibold text-[#D97706]">ENTERPRISE TRANSPORT</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Live bus tracking</h1>
      <p className="mt-2 text-sm text-slate-600">Create routes, start morning or evening trips, and stream location updates from the driver&apos;s device.</p>
      {data && (
        <p className="mt-2 text-sm text-slate-600">
          Guardian live portal: <a className="font-semibold text-[#065F46] underline" href={`/sites/${encodeURIComponent(data.schoolSlug)}/transport`} target="_blank" rel="noreferrer">/sites/{data.schoolSlug}/transport</a>
        </p>
      )}
      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {(
        <form onSubmit={createRoute} className="mt-6 grid gap-4 rounded-xl border border-slate-200 bg-white p-5 md:grid-cols-2 xl:grid-cols-3">
          <div className="md:col-span-2 xl:col-span-3">
            <h2 className="font-bold text-[#0F172A]">{data?.role === 'driver' ? 'Register your bus route' : 'Add a bus route'}</h2>
          </div>
          <label className="text-sm font-medium text-slate-700">Route name<input className={fieldClass} required minLength={2} maxLength={120} value={form.routeName} onChange={(event) => setForm((current) => ({ ...current, routeName: event.target.value }))} placeholder="e.g. North morning route" /></label>
          <label className="text-sm font-medium text-slate-700">Vehicle registration<input className={fieldClass} required minLength={2} maxLength={24} value={form.vehicleReg} onChange={(event) => setForm((current) => ({ ...current, vehicleReg: event.target.value.toUpperCase() }))} /></label>
          {data?.role === 'driver' ? (
            <p className="self-center text-sm text-slate-600">This route will be assigned to your driver profile.</p>
          ) : (
            <>
              <label className="text-sm font-medium text-slate-700">Registered driver<select className={fieldClass} value={form.driverId} onChange={(event) => selectDriver(event.target.value)}><option value="">Unassigned / external driver</option>{data?.drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.full_name}</option>)}</select></label>
              <label className="text-sm font-medium text-slate-700">Driver name<input className={fieldClass} required minLength={2} maxLength={120} value={form.driverName} onChange={(event) => setForm((current) => ({ ...current, driverName: event.target.value }))} /></label>
              <label className="text-sm font-medium text-slate-700">Driver phone<input className={fieldClass} type="tel" required maxLength={24} value={form.driverPhone} onChange={(event) => setForm((current) => ({ ...current, driverPhone: event.target.value }))} placeholder="+254 7XX XXX XXX" /></label>
            </>
          )}
          <div className="flex items-end"><button disabled={saving} className="rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Create route'}</button></div>
        </form>
      )}

      <section className="mt-7">
        <div className="flex items-center gap-2">
          <Route size={19} className="text-[#065F46]" />
          <h2 className="text-xl font-bold text-[#0F172A]">School routes</h2>
        </div>
        {!data?.routes.length ? (
          <p className="mt-4 rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">No bus routes have been set up.</p>
        ) : (
          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            {data.routes.map((route) => (
              <article key={route.id} className={`rounded-xl border bg-white p-5 ${selectedRouteId === route.id ? 'border-emerald-300 shadow-sm' : 'border-slate-200'}`}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-[#065F46]"><BusFront size={20} /></span>
                    <div>
                      <h3 className="font-bold text-[#0F172A]">{route.route_name}</h3>
                      <p className="mt-1 text-sm text-slate-600">{route.vehicle_reg} · {route.driver_name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{route.driver_phone}</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => setSelectedRouteId(route.id)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">Monitor</button>
                    <button disabled={saving || (!['admin', 'principal'].includes(data.role) && !route.driver_id)} onClick={() => void toggleTrip(route)} className={`rounded-lg px-3 py-2 text-xs font-semibold text-white disabled:opacity-50 ${route.is_active_trip ? 'bg-red-700' : 'bg-[#065F46]'}`}>
                      {route.is_active_trip ? 'Stop trip' : 'Start trip'}
                    </button>
                  </div>
                </div>
                <div className="mt-4 rounded-lg bg-slate-50 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                      {route.is_active_trip ? <Radio size={16} className="text-emerald-700" /> : <Wifi size={16} className="text-slate-400" />}
                      {route.is_active_trip ? 'Active trip' : 'Trip stopped'}
                    </p>
                    {route.id === selectedRouteId && route.is_active_trip && (
                      <span className="text-xs font-semibold text-[#065F46]">
                        {tracking || (route.latestLocation && Date.now() - new Date(route.latestLocation.recorded_at).getTime() < 5 * 60_000)
                          ? 'GPS sharing enabled'
                          : 'Waiting for GPS permission'}
                      </span>
                    )}
                  </div>
                  {route.latestLocation ? (
                    <div className="mt-3 text-sm">
                      <p className="flex items-center gap-2 font-semibold text-[#065F46]"><MapPin size={16} /> {route.latestLocation.lat.toFixed(5)}, {route.latestLocation.lng.toFixed(5)}</p>
                      <p className="mt-1 text-slate-600">Speed: {route.latestLocation.speed_kmh === null ? '—' : `${Number(route.latestLocation.speed_kmh).toFixed(1)} km/h`} · Last ping: {formatPing(route.latestLocation.recorded_at)}</p>
                      <a className="mt-2 inline-block text-xs font-semibold text-[#065F46] underline" href={`https://www.openstreetmap.org/?mlat=${route.latestLocation.lat}&mlon=${route.latestLocation.lng}#map=16/${route.latestLocation.lat}/${route.latestLocation.lng}`} target="_blank" rel="noreferrer">Open location map</a>
                    </div>
                  ) : <p className="mt-3 text-sm text-slate-500">No location has been received yet.</p>}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
