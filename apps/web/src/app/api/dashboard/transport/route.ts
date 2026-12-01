import { NextResponse } from 'next/server';
import { z } from 'zod';
import { normalizeKenyanPhone } from '@somaa/shared';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';

const createRouteSchema = z.object({
  action: z.literal('create-route'),
  vehicleReg: z.string().trim().min(2).max(24),
  routeName: z.string().trim().min(2).max(120),
  driverId: z.string().uuid().nullable().optional(),
  driverName: z.string().trim().min(2).max(120).optional(),
  driverPhone: z.string().trim().min(8).max(24).optional(),
});

const tripSchema = z.object({
  action: z.literal('set-trip'),
  routeId: z.string().uuid(),
  active: z.boolean(),
});

const locationSchema = z.object({
  action: z.literal('location'),
  routeId: z.string().uuid(),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  speedKmh: z.number().finite().min(0).max(300).nullable(),
});

const requestSchema = z.discriminatedUnion('action', [
  createRouteSchema,
  tripSchema,
  locationSchema,
]);

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal', 'driver'], 'live_bus_gps');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const [schoolResult, staffResult] = await Promise.all([
    supabase
      .from('schools')
      .select('slug, subscription_tier')
      .eq('id', staff.schoolId)
      .single(),
    staff.role === 'driver'
      ? Promise.resolve({ data: [], error: null })
      : supabase
          .from('staff_profiles')
          .select('id, full_name, phone')
          .eq('school_id', staff.schoolId)
          .eq('role', 'driver')
          .eq('is_active', true)
          .order('full_name'),
  ]);
  if (schoolResult.error || staffResult.error) {
    console.error('Transport workspace load failed:', schoolResult.error?.message ?? staffResult.error?.message);
    return NextResponse.json({ error: 'Could not load transport records.' }, { status: 500 });
  }
  if (schoolResult.data.subscription_tier !== 'enterprise') {
    return NextResponse.json({ error: 'Live transport tracking is available on the Enterprise plan.' }, { status: 403 });
  }

  let routesQuery = supabase
    .from('bus_routes')
    .select('id, vehicle_reg, route_name, driver_id, driver_name, driver_phone, is_active_trip, updated_at')
    .eq('school_id', staff.schoolId)
    .order('route_name');
  if (staff.role === 'driver') routesQuery = routesQuery.eq('driver_id', staff.userId);

  const routesResult = await routesQuery;
  if (routesResult.error) {
    console.error('Transport route load failed:', routesResult.error.message);
    return NextResponse.json({ error: 'Could not load transport records.' }, { status: 500 });
  }

  const routeIds = routesResult.data.map((route) => route.id);
  const { data: locations, error: locationsError } = routeIds.length
    ? await supabase
        .from('bus_locations')
        .select('id, route_id, lat, lng, speed_kmh, recorded_at')
        .eq('school_id', staff.schoolId)
        .in('route_id', routeIds)
        .order('recorded_at', { ascending: false })
        .limit(Math.min(routeIds.length * 5, 1000))
    : { data: [], error: null };
  if (locationsError) {
    console.error('Bus location load failed:', locationsError.message);
    return NextResponse.json({ error: 'Could not load live bus locations.' }, { status: 500 });
  }

  const latestLocations = new Map<string, (typeof locations)[number]>();
  for (const location of locations ?? []) {
    if (!latestLocations.has(location.route_id)) latestLocations.set(location.route_id, location);
  }
  return NextResponse.json({
    schoolId: staff.schoolId,
    role: staff.role,
    routes: routesResult.data.map((route) => ({
      ...route,
      latestLocation: latestLocations.get(route.id) ?? null,
    })),
    drivers: staffResult.data,
    schoolSlug: schoolResult.data.slug,
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'driver'], 'live_bus_gps');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Transport request is invalid.' },
      { status: 400 },
    );
  }

  const supabase = createSupabaseAdminClient();
  const { data: school, error: schoolError } = await supabase
    .from('schools')
    .select('subscription_tier')
    .eq('id', staff.schoolId)
    .single();
  if (schoolError) {
    console.error('Transport plan lookup failed:', schoolError.message);
    return NextResponse.json({ error: 'Could not verify the school transport plan.' }, { status: 500 });
  }
  if (school.subscription_tier !== 'enterprise') {
    return NextResponse.json({ error: 'Live transport tracking is available on the Enterprise plan.' }, { status: 403 });
  }

  if (parsed.data.action === 'create-route') {
    let driverId = parsed.data.driverId ?? null;
    let driverName = parsed.data.driverName;
    let driverPhone = parsed.data.driverPhone;
    if (staff.role === 'driver') {
      if (parsed.data.driverId && parsed.data.driverId !== staff.userId) {
        return NextResponse.json({ error: 'Drivers can only create routes assigned to themselves.' }, { status: 403 });
      }
      const { data: driver, error: driverError } = await supabase
        .from('staff_profiles')
        .select('full_name, phone')
        .eq('school_id', staff.schoolId)
        .eq('id', staff.userId)
        .eq('role', 'driver')
        .eq('is_active', true)
        .single();
      if (driverError) {
        console.error('Bus driver profile lookup failed:', driverError.message);
        return NextResponse.json({ error: 'Could not verify the driver profile.' }, { status: 500 });
      }
      const normalizedPhone = normalizeKenyanPhone(driver.phone ?? '');
      if (!normalizedPhone) {
        return NextResponse.json({ error: 'Add a valid Kenyan mobile number to your driver profile before creating a route.' }, { status: 400 });
      }
      driverId = staff.userId;
      driverName = driver.full_name;
      driverPhone = normalizedPhone;
    } else if (driverId) {
      const { data: driver, error: driverError } = await supabase
        .from('staff_profiles')
        .select('id, full_name, phone')
        .eq('school_id', staff.schoolId)
        .eq('id', parsed.data.driverId)
        .eq('role', 'driver')
        .eq('is_active', true)
        .maybeSingle();
      if (driverError) {
        console.error('Bus driver validation failed:', driverError.message);
        return NextResponse.json({ error: 'Could not verify the selected driver.' }, { status: 500 });
      }
      if (!driver) {
        return NextResponse.json({ error: 'Select an active driver from this school.' }, { status: 400 });
      }
      const normalizedPhone = normalizeKenyanPhone(driver.phone ?? '');
      if (!normalizedPhone) {
        return NextResponse.json({ error: 'The selected driver needs a valid Kenyan mobile number in their staff profile.' }, { status: 400 });
      }
      driverName = driver.full_name;
      driverPhone = normalizedPhone;
    } else {
      driverPhone = normalizeKenyanPhone(driverPhone ?? '') ?? undefined;
    }
    if (!driverName || !driverPhone) {
      return NextResponse.json({ error: 'Enter the driver name and a valid Kenyan mobile number.' }, { status: 400 });
    }

    const { data, error } = await supabase.from('bus_routes').insert({
      school_id: staff.schoolId,
      vehicle_reg: parsed.data.vehicleReg.toUpperCase(),
      route_name: parsed.data.routeName,
      driver_id: driverId,
      driver_name: driverName,
      driver_phone: driverPhone,
    }).select('id').single();
    if (error) {
      console.error('Bus route creation failed:', error.message);
      return NextResponse.json({ error: 'Could not create this route. Check that the vehicle registration is unique.' }, { status: 409 });
    }
    return NextResponse.json({ routeId: data.id }, { status: 201 });
  }

  const routeId = parsed.data.routeId;
  const { data: route, error: routeError } = await supabase
    .from('bus_routes')
    .select('id, driver_id, is_active_trip')
    .eq('school_id', staff.schoolId)
    .eq('id', routeId)
    .maybeSingle();
  if (routeError) {
    console.error('Bus route lookup failed:', routeError.message);
    return NextResponse.json({ error: 'Could not verify this route.' }, { status: 500 });
  }
  if (!route) return NextResponse.json({ error: 'Bus route not found.' }, { status: 404 });

  const isAdministrator = ['admin', 'principal'].includes(staff.role);
  if (!isAdministrator && route.driver_id !== staff.userId) {
    return NextResponse.json({ error: 'You are not assigned to this route.' }, { status: 403 });
  }

  if (parsed.data.action === 'set-trip') {
    const { error } = await supabase
      .from('bus_routes')
      .update({ is_active_trip: parsed.data.active, updated_at: new Date().toISOString() })
      .eq('school_id', staff.schoolId)
      .eq('id', route.id);
    if (error) {
      console.error('Bus trip status update failed:', error.message);
      return NextResponse.json({ error: 'Could not update this bus trip.' }, { status: 500 });
    }
    return NextResponse.json({ updated: true });
  }

  if (!route.is_active_trip) {
    return NextResponse.json({ error: 'Start this route trip before sharing its location.' }, { status: 409 });
  }

  const { data: lastLocation, error: lastLocationError } = await supabase
    .from('bus_locations')
    .select('recorded_at')
    .eq('school_id', staff.schoolId)
    .eq('route_id', route.id)
    .order('recorded_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lastLocationError) {
    console.error('Bus location throttle lookup failed:', lastLocationError.message);
    return NextResponse.json({ error: 'Could not verify location update timing.' }, { status: 500 });
  }
  if (lastLocation && Date.now() - new Date(lastLocation.recorded_at).getTime() < 5_000) {
    return NextResponse.json({ error: 'Please wait before sending another GPS update.' }, { status: 429 });
  }

  const { error } = await supabase.from('bus_locations').insert({
    school_id: staff.schoolId,
    route_id: route.id,
    lat: parsed.data.lat,
    lng: parsed.data.lng,
    speed_kmh: parsed.data.speedKmh,
  });
  if (error) {
    console.error('Bus location write failed:', error.message);
    return NextResponse.json({ error: 'Could not publish the bus location.' }, { status: 500 });
  }
  return NextResponse.json({ published: true }, { status: 201 });
}
