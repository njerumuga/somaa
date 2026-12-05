import { createServerSupabaseClient } from './supabase-server';

export async function getPortalUser(expectedRole: 'parent' | 'student') {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return { authorized: false as const, status: 401 as const, message: 'Please sign in.' };
  }

  const { data: linkedRoles, error: linkingError } = await supabase.rpc('link_portal_user');
  if (linkingError) {
    console.error('Portal account linking failed:', linkingError.message);
    return { authorized: false as const, status: 503 as const, message: 'Could not verify portal access.' };
  }
  if (!Array.isArray(linkedRoles) || !linkedRoles.includes(expectedRole)) {
    return { authorized: false as const, status: 403 as const, message: 'This account is not linked to this portal.' };
  }
  return { authorized: true as const, userId: data.user.id };
}
