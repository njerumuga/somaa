import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '../../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../../lib/staff-auth';

function getSetPasswordRedirectUrl(): string {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://somaa.sokohubonline.co.ke')
    .replace(/\/+$/, '');
  return `${siteUrl}/auth/set-password`;
}

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const { id } = await params;
  const supabase = createSupabaseAdminClient();
  const { data: member, error: memberError } = await supabase
    .from('staff_profiles')
    .select('id, email')
    .eq('school_id', staff.schoolId)
    .eq('id', id)
    .maybeSingle();
  if (memberError) {
    console.error('Staff invite resend lookup failed:', memberError.message);
    return NextResponse.json({ error: 'Could not load this staff member.' }, { status: 500 });
  }
  if (!member) return NextResponse.json({ error: 'Staff member not found.' }, { status: 404 });

  const { data: authResult, error: authError } = await supabase.auth.admin.getUserById(member.id);
  if (authError || !authResult.user) {
    console.error('Staff invite resend status lookup failed:', authError?.message ?? 'Auth user not found.');
    return NextResponse.json({ error: 'Could not verify this staff member’s invite status.' }, { status: 500 });
  }
  if (!authResult.user.invited_at || authResult.user.email_confirmed_at) {
    return NextResponse.json({
      error: 'This staff account is no longer waiting for its initial invite. Ask the staff member to use Forgot / Set Password on the login page.',
    }, { status: 409 });
  }

  const { error: resendError } = await supabase.auth.resend({
    type: 'signup',
    email: member.email,
    options: { emailRedirectTo: getSetPasswordRedirectUrl() },
  });
  if (resendError) {
    console.error('Staff invite resend failed:', resendError.message);
    return NextResponse.json({ error: 'Could not resend this invitation. Please try again later.' }, { status: 502 });
  }

  return NextResponse.json({ sent: true });
}
