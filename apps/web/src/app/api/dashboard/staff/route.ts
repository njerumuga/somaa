import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';

function getSetPasswordRedirectUrl(): string {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://somaa.sokohubonline.co.ke')
    .replace(/\/+$/, '');
  return `${siteUrl}/auth/set-password`;
}

const createSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().min(7).max(40),
  role: z.enum(['teacher', 'bursar', 'admin', 'nurse', 'librarian', 'gate', 'driver', 'staff']),
});

const updateSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(['teacher', 'bursar', 'admin', 'principal', 'staff', 'nurse', 'librarian', 'gate', 'driver']),
  isActive: z.boolean(),
  phone: z.string().trim().min(7).max(40).optional(),
});

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from('staff_profiles')
    .select('id, full_name, email, phone, role, is_active, created_at')
    .eq('school_id', staff.schoolId)
    .order('full_name');
  if (error) {
    console.error('Staff directory load failed:', error.message);
    return NextResponse.json({ error: 'Could not load school staff.' }, { status: 500 });
  }

  const staffWithInviteStatus = await Promise.all(data.map(async (member) => {
    const { data: authResult, error: authError } = await supabase.auth.admin.getUserById(member.id);
    if (authError || !authResult.user) {
      console.error('Staff invite status lookup failed:', authError?.message ?? 'Auth user not found.');
      throw new Error('Could not verify school staff invite status.');
    }
    return {
      ...member,
      pendingInvite: Boolean(authResult.user.invited_at && !authResult.user.email_confirmed_at),
    };
  })).catch((statusError: unknown) => {
    console.error('Staff invite status load failed:', statusError instanceof Error ? statusError.message : 'unknown error');
    return null;
  });
  if (!staffWithInviteStatus) {
    return NextResponse.json({ error: 'Could not verify school staff invite status.' }, { status: 500 });
  }
  return NextResponse.json({ staff: staffWithInviteStatus });
}

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = createSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Staff details are invalid.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: invited, error: inviteError } = await supabase.auth.admin.inviteUserByEmail(
    parsed.data.email,
    {
      data: { full_name: parsed.data.fullName, phone: parsed.data.phone },
      redirectTo: getSetPasswordRedirectUrl(),
    },
  );
  if (inviteError || !invited.user) {
    console.error('Staff invitation failed:', inviteError?.message ?? 'No user returned.');
    return NextResponse.json({ error: 'Could not invite this staff member. Check whether the email is already registered.' }, { status: 409 });
  }

  const { error: metadataError } = await supabase.auth.admin.updateUserById(invited.user.id, {
    app_metadata: { school_id: staff.schoolId, role: parsed.data.role },
  });
  if (metadataError) {
    console.error('Staff role assignment failed:', metadataError.message);
    const { error: cleanupError } = await supabase.auth.admin.deleteUser(invited.user.id);
    if (cleanupError) console.error('Failed invitation cleanup:', cleanupError.message);
    return NextResponse.json({ error: 'Could not assign school access to this invitation.' }, { status: 500 });
  }

  const { error: profileError } = await supabase.from('staff_profiles').insert({
    id: invited.user.id,
    school_id: staff.schoolId,
    full_name: parsed.data.fullName,
    email: parsed.data.email,
    phone: parsed.data.phone,
    role: parsed.data.role,
    is_active: true,
  });
  if (profileError) {
    console.error('Staff profile creation failed:', profileError.message);
    const { error: cleanupError } = await supabase.auth.admin.deleteUser(invited.user.id);
    if (cleanupError) console.error('Failed invitation cleanup:', cleanupError.message);
    return NextResponse.json({ error: 'Could not create the staff profile.' }, { status: 500 });
  }

  return NextResponse.json({ invited: true }, { status: 201 });
}

export async function PATCH(request: Request) {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = updateSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Staff update is invalid.' }, { status: 400 });
  }
  if (parsed.data.id === staff.userId) {
    return NextResponse.json({ error: 'You cannot change your own role or active status.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: member, error: memberError } = await supabase
    .from('staff_profiles')
    .select('id, role, is_active')
    .eq('school_id', staff.schoolId)
    .eq('id', parsed.data.id)
    .maybeSingle();
  if (memberError) {
    console.error('Staff update lookup failed:', memberError.message);
    return NextResponse.json({ error: 'Could not load this staff member.' }, { status: 500 });
  }
  if (!member) return NextResponse.json({ error: 'Staff member not found.' }, { status: 404 });

  const isRemovingAdministrator =
    ['admin', 'principal'].includes(member.role) &&
    (parsed.data.role !== member.role || !parsed.data.isActive);
  if (isRemovingAdministrator) {
    const { count, error: countError } = await supabase
      .from('staff_profiles')
      .select('id', { count: 'exact', head: true })
      .eq('school_id', staff.schoolId)
      .eq('is_active', true)
      .in('role', ['admin', 'principal']);
    if (countError) {
      console.error('Administrator safety check failed:', countError.message);
      return NextResponse.json({ error: 'Could not verify school administrator coverage.' }, { status: 500 });
    }
    if ((count ?? 0) <= 1) {
      return NextResponse.json({ error: 'A school must keep at least one active administrator.' }, { status: 409 });
    }
  }

  const nextAuthRole = parsed.data.isActive ? parsed.data.role : 'disabled';
  const { error: authError } = await supabase.auth.admin.updateUserById(parsed.data.id, {
    app_metadata: {
      school_id: staff.schoolId,
      role: nextAuthRole,
    },
  });
  if (authError) {
    console.error('Staff account update failed:', authError.message);
    return NextResponse.json({ error: 'Could not update this staff account.' }, { status: 500 });
  }

  const { error: profileError } = await supabase
    .from('staff_profiles')
    .update({
      role: parsed.data.role,
      is_active: parsed.data.isActive,
      ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
    })
    .eq('school_id', staff.schoolId)
    .eq('id', parsed.data.id);
  if (profileError) {
    console.error('Staff profile update failed:', profileError.message);
    const { error: rollbackError } = await supabase.auth.admin.updateUserById(parsed.data.id, {
      app_metadata: { school_id: staff.schoolId, role: member.role },
    });
    if (rollbackError) console.error('Staff account update rollback failed:', rollbackError.message);
    return NextResponse.json({ error: 'Could not save this staff profile.' }, { status: 500 });
  }
  return NextResponse.json({ updated: true });
}


export async function DELETE(request: Request) {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!id || !z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Valid staff ID is required.' }, { status: 400 });
  }
  if (id === staff.userId) {
    return NextResponse.json({ error: 'You cannot remove your own account.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: member, error: memberError } = await supabase
    .from('staff_profiles')
    .select('id, role, is_active')
    .eq('school_id', staff.schoolId)
    .eq('id', id)
    .maybeSingle();

  if (memberError) {
    return NextResponse.json({ error: 'Could not look up staff member.' }, { status: 500 });
  }
  if (!member) {
    return NextResponse.json({ error: 'Staff member not found.' }, { status: 404 });
  }

  if (['admin', 'principal'].includes(member.role) && member.is_active) {
    const { count } = await supabase
      .from('staff_profiles')
      .select('id', { count: 'exact', head: true })
      .eq('school_id', staff.schoolId)
      .eq('is_active', true)
      .in('role', ['admin', 'principal']);
    if ((count ?? 0) <= 1) {
      return NextResponse.json({ error: 'A school must keep at least one active administrator.' }, { status: 409 });
    }
  }

  const { error: deleteProfileError } = await supabase
    .from('staff_profiles')
    .delete()
    .eq('school_id', staff.schoolId)
    .eq('id', id);

  if (deleteProfileError) {
    return NextResponse.json(
      { error: 'Could not permanently remove staff member because they have linked school records. Deactivate them instead.' },
      { status: 409 },
    );
  }

  await supabase.auth.admin.deleteUser(id).catch(() => null);
  return NextResponse.json({ removed: true });
}
