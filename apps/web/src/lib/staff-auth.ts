import type { StaffRole } from '@somaa/shared';
import { createServerSupabaseClient } from './supabase-server';

export type StaffContextResult =
  | {
      authorized: true;
      schoolId: string;
      userId: string;
      role: StaffRole;
    }
  | {
      authorized: false;
      status: 401 | 403;
      message: string;
    };

export async function getStaffContext(
  allowedRoles: readonly StaffRole[],
): Promise<StaffContextResult> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.getUser();

  if (error || !data.user) {
    return { authorized: false, status: 401, message: 'Please sign in.' };
  }

  const { school_id: schoolId, role } = data.user.app_metadata;
  const staffRoles: StaffRole[] = [
    'admin',
    'principal',
    'bursar',
    'teacher',
    'nurse',
    'librarian',
    'gate',
    'driver',
  ];
  const staffRole =
    typeof role === 'string' ? staffRoles.find((candidate) => candidate === role) : undefined;

  if (
    typeof schoolId !== 'string' ||
    !staffRole ||
    !allowedRoles.includes(staffRole)
  ) {
    return {
      authorized: false,
      status: 403,
      message: 'You do not have permission to access this school workspace.',
    };
  }

  return {
    authorized: true,
    schoolId,
    userId: data.user.id,
    role: staffRole,
  };
}
