import { createServerClient } from '@supabase/ssr';
import { NextRequest, NextResponse } from 'next/server';

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|api/health).*)'],
};

export async function middleware(req: NextRequest) {
  const hostname = req.nextUrl.hostname.toLowerCase().replace(/\.$/, '');
  const rootDomain = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'somaa.sokohubonline.co.ke')
    .toLowerCase()
    .replace(/\.$/, '');

  const isRootHost =
    hostname === rootDomain ||
    hostname === `www.${rootDomain}` ||
    hostname === 'localhost';

  if (isRootHost && req.nextUrl.pathname.startsWith('/sites/')) {
    return NextResponse.next();
  }

  let response = NextResponse.next({ request: req });
  const isProtectedRoute =
    req.nextUrl.pathname.startsWith('/dashboard') ||
    req.nextUrl.pathname.startsWith('/api/dashboard');
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (isRootHost && isProtectedRoute && supabaseUrl && supabaseAnonKey) {
    const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll() {
          return req.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            req.cookies.set(name, value);
          }
          response = NextResponse.next({ request: req });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    });

    const { data } = await supabase.auth.getUser();
    if (data.user) {
      const role = data.user.app_metadata.role;
      const pathname = req.nextUrl.pathname;
      const isApi = pathname.startsWith('/api/dashboard/');
      const allowedPage =
        pathname === '/dashboard' ||
        pathname === '/dashboard/' ||
        (role === 'teacher' &&
          [
            '/dashboard/students',
            '/dashboard/attendance',
            '/dashboard/exams',
            '/dashboard/lesson-plans',
            '/dashboard/assessments',
          ].some(
            (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
          )) ||
        (role === 'bursar' &&
          ['/dashboard/admissions', '/dashboard/fees', '/dashboard/payroll'].some(
            (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
          ));
      const allowedApi =
        (role === 'teacher' &&
          [
            '/api/dashboard/attendance',
            '/api/dashboard/exams',
            '/api/dashboard/students',
            '/api/dashboard/lesson-plans',
            '/api/dashboard/assessments',
          ].some(
            (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
          )) ||
        (role === 'bursar' &&
          ['/api/dashboard/admissions', '/api/dashboard/fees', '/api/dashboard/payroll'].some(
            (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
          ));

      if (
        (pathname === '/dashboard/staff' ||
          pathname.startsWith('/dashboard/staff/') ||
          pathname === '/api/dashboard/staff' ||
          pathname.startsWith('/api/dashboard/staff/')) &&
        role !== 'admin' &&
        role !== 'principal'
      ) {
        if (isApi) {
          return NextResponse.json({ error: 'Only school administrators can manage staff roles.' }, { status: 403 });
        }
        const url = req.nextUrl.clone();
        url.pathname = '/dashboard';
        url.search = '';
        return NextResponse.redirect(url);
      }

      if (
        (role === 'teacher' || role === 'bursar' || role === 'staff') &&
        ((isApi && !allowedApi) || (!isApi && !allowedPage))
      ) {
        if (isApi) {
          return NextResponse.json({ error: 'You do not have permission to access this module.' }, { status: 403 });
        }
        const url = req.nextUrl.clone();
        url.pathname = '/dashboard';
        url.search = '';
        return NextResponse.redirect(url);
      }

      if (
        role === 'teacher' &&
        pathname === '/api/dashboard/students' &&
        req.method !== 'GET'
      ) {
        return NextResponse.json({ error: 'Teachers have read-only access to the student roster.' }, { status: 403 });
      }
    }
  }

  if (isRootHost) return response;

  let tenant = hostname;
  if (hostname.endsWith(`.${rootDomain}`)) {
    tenant = hostname.slice(0, -(rootDomain.length + 1));
  } else if (hostname.endsWith('.localhost')) {
    tenant = hostname.slice(0, -'.localhost'.length);
  }

  if (
    !/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/.test(
      tenant,
    )
  ) {
    return NextResponse.next();
  }

  const url = req.nextUrl.clone();
  url.pathname = `/sites/${encodeURIComponent(tenant)}${url.pathname}`;
  return NextResponse.rewrite(url);
}
