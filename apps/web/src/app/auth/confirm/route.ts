import { NextResponse, type NextRequest } from 'next/server';
import { createServerSupabaseClient } from '../../../lib/supabase-server';

const otpTypes = new Set(['invite', 'signup', 'magiclink', 'recovery', 'email_change']);

export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get('token_hash');
  const type = request.nextUrl.searchParams.get('type');
  if (!tokenHash || !type || !otpTypes.has(type)) {
    return NextResponse.redirect(new URL('/auth/set-password#error=otp_expired', request.url));
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: type as 'invite' | 'signup' | 'magiclink' | 'recovery' | 'email_change',
  });
  if (error) {
    console.error('Auth email confirmation failed:', error.message);
    return NextResponse.redirect(new URL('/auth/set-password#error=otp_expired', request.url));
  }
  return NextResponse.redirect(new URL('/auth/set-password', request.url));
}
