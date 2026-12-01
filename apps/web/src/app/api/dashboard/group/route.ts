import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';

const requestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create-group'),
    name: z.string().trim().min(2).max(160),
  }),
  z.object({
    action: z.literal('invite-campus'),
    slug: z.string().trim().min(1).max(80),
  }),
  z.object({
    action: z.literal('respond'),
    invitationId: z.string().uuid(),
    accept: z.boolean(),
  }),
]);

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal'], 'campus_analytics');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const { data: school, error: schoolError } = await supabase
    .from('schools')
    .select('name, subscription_tier')
    .eq('id', staff.schoolId)
    .single();
  if (schoolError) {
    console.error('School group plan lookup failed:', schoolError.message);
    return NextResponse.json({ error: 'Could not load campus group information.' }, { status: 500 });
  }
  if (school.subscription_tier !== 'enterprise') {
    return NextResponse.json({ error: 'Campus group analytics are available on the Enterprise plan.' }, { status: 403 });
  }

  const [groupResult, invitationResult] = await Promise.all([
    supabase
      .from('school_groups')
      .select('id, name, created_at')
      .eq('school_id', staff.schoolId)
      .maybeSingle(),
    supabase
      .from('school_group_members')
      .select('id, group_id, school_id, created_at')
      .eq('member_school_id', staff.schoolId)
      .eq('status', 'pending')
      .limit(100),
  ]);
  if (groupResult.error || invitationResult.error) {
    console.error('School group load failed:', groupResult.error?.message ?? invitationResult.error?.message);
    return NextResponse.json({ error: 'Could not load campus group records.' }, { status: 500 });
  }

  const ownerIds = [...new Set(invitationResult.data.map((invitation) => invitation.school_id))];
  const { data: owners, error: ownersError } = ownerIds.length
    ? await supabase.from('schools').select('id, name, slug').in('id', ownerIds)
    : { data: [], error: null };
  if (ownersError) {
    console.error('Campus invitation owners load failed:', ownersError.message);
    return NextResponse.json({ error: 'Could not load campus invitation details.' }, { status: 500 });
  }
  const ownerById = new Map((owners ?? []).map((owner) => [owner.id, owner] as const));
  const invitations = invitationResult.data.map((invitation) => ({
    ...invitation,
    owner: ownerById.get(invitation.school_id) ?? null,
  }));

  if (!groupResult.data) {
    return NextResponse.json({ school, group: null, campuses: [], invitations, outgoingInvitations: [] });
  }
  const [rollupResult, outgoingResult] = await Promise.all([
    supabase.rpc('get_school_group_rollup', {
      p_owner_school_id: staff.schoolId,
      p_group_id: groupResult.data.id,
    }),
    supabase
      .from('school_group_members')
      .select('id, member_school_id, created_at')
      .eq('school_id', staff.schoolId)
      .eq('group_id', groupResult.data.id)
      .eq('status', 'pending')
      .limit(100),
  ]);
  if (rollupResult.error || outgoingResult.error) {
    console.error('School group analytics load failed:', rollupResult.error?.message ?? outgoingResult.error?.message);
    return NextResponse.json({ error: 'Could not calculate campus analytics.' }, { status: 500 });
  }
  const invitedCampusIds = outgoingResult.data.map((invitation) => invitation.member_school_id);
  const { data: invitedCampuses, error: invitedCampusesError } = invitedCampusIds.length
    ? await supabase.from('schools').select('id, name, slug').in('id', invitedCampusIds)
    : { data: [], error: null };
  if (invitedCampusesError) {
    console.error('Outgoing campus invitation lookup failed:', invitedCampusesError.message);
    return NextResponse.json({ error: 'Could not load campus invitation status.' }, { status: 500 });
  }
  const invitedCampusById = new Map((invitedCampuses ?? []).map((campus) => [campus.id, campus] as const));

  return NextResponse.json({
    school,
    group: groupResult.data,
    campuses: rollupResult.data ?? [],
    invitations,
    outgoingInvitations: outgoingResult.data.map((invitation) => ({
      ...invitation,
      campus: invitedCampusById.get(invitation.member_school_id) ?? null,
    })),
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal'], 'campus_analytics');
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
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Campus group request is invalid.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: school, error: schoolError } = await supabase
    .from('schools')
    .select('subscription_tier')
    .eq('id', staff.schoolId)
    .single();
  if (schoolError) {
    console.error('Campus group plan validation failed:', schoolError.message);
    return NextResponse.json({ error: 'Could not verify the school plan.' }, { status: 500 });
  }
  if (school.subscription_tier !== 'enterprise') {
    return NextResponse.json({ error: 'Campus group analytics are available on the Enterprise plan.' }, { status: 403 });
  }

  if (parsed.data.action === 'respond') {
    const { data: accepted, error } = await supabase.rpc('respond_to_school_group_invitation', {
      p_member_id: parsed.data.invitationId,
      p_member_school_id: staff.schoolId,
      p_approved_by: staff.userId,
      p_accept: parsed.data.accept,
    });
    if (error) {
      console.error('Campus group invitation response failed:', error.message);
      return NextResponse.json({ error: 'Could not respond to this invitation. This campus may already belong to a group.' }, { status: 409 });
    }
    if (!accepted) return NextResponse.json({ error: 'This invitation is no longer available.' }, { status: 409 });
    return NextResponse.json({ updated: true });
  }

  if (parsed.data.action === 'create-group') {
    const { data: groupId, error } = await supabase.rpc('create_school_group', {
      p_school_id: staff.schoolId,
      p_name: parsed.data.name,
      p_created_by: staff.userId,
    });
    if (error) {
      console.error('School group creation failed:', error.message);
      return NextResponse.json({ error: 'Could not create the campus group. This school may already own a group.' }, { status: 409 });
    }
    return NextResponse.json({ groupId }, { status: 201 });
  }

  const { data: group, error: groupError } = await supabase
    .from('school_groups')
    .select('id')
    .eq('school_id', staff.schoolId)
    .maybeSingle();
  if (groupError) {
    console.error('School group lookup failed:', groupError.message);
    return NextResponse.json({ error: 'Could not load the school group.' }, { status: 500 });
  }
  if (!group) return NextResponse.json({ error: 'Create a campus group before inviting other schools.' }, { status: 409 });

  const { data: campus, error: campusError } = await supabase
    .from('schools')
    .select('id')
    .eq('slug', parsed.data.slug.toLowerCase())
    .eq('is_active', true)
    .eq('subscription_tier', 'enterprise')
    .maybeSingle();
  if (campusError) {
    console.error('Campus invitation target lookup failed:', campusError.message);
    return NextResponse.json({ error: 'Could not verify the invited campus.' }, { status: 500 });
  }
  if (!campus) return NextResponse.json({ error: 'Enter the slug of an active Enterprise campus.' }, { status: 404 });

  const { data: invitationId, error } = await supabase.rpc('invite_school_group_campus', {
    p_owner_school_id: staff.schoolId,
    p_group_id: group.id,
    p_member_school_id: campus.id,
    p_invited_by: staff.userId,
  });
  if (error) {
    console.error('Campus group invitation failed:', error.message);
    return NextResponse.json({ error: 'Could not invite this campus. It may already belong to a group.' }, { status: 409 });
  }
  return NextResponse.json({ invitationId }, { status: 201 });
}
