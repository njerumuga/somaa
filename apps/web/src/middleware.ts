import { createServerClient } from '@supabase/ssr';
import { NextRequest, NextResponse } from 'next/server';

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/health).*)'],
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

    await supabase.auth.getUser();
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
