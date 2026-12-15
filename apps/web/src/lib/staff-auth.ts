import { cache } from 'react';
import {
  canAccessFeature,
  getEffectiveSubscriptionStatus,
  requiredTierForFeature,
  type StaffRole,
  type SubscriptionFeature,
  type SubscriptionTier,
} from '@somaa/shared';
import { createSupabaseAdminClient } from './supabase-admin';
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
      status: 401 | 403 | 503;
      message: string;
      subscriptionRequired?: boolean;
      requiredTier?: SubscriptionTier;
    };


const getCachedAuthUser = cache(async () => {
  const supabase = await createServerSupabaseClient();
  return supabase.auth.getUser();
});

export async function getStaffContext(
  allowedRoles: readonly StaffRole[],
  feature: SubscriptionFeature | null = 'students_streams',
): Promise<StaffContextResult> {
  const { data, error } = await getCachedAuthUser();

  if (error || !data.user) {
    return { authorized: false, status: 401, message: 'Please sign in.' };
  }

  const { school_id: schoolId, role } = data.user.app_metadata;
  const staffRoles: StaffRole[] = [
    'admin',
    'principal',
    'bursar',
    'teacher',
    'staff',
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

  const { data: profile, error: profileError } = await createSupabaseAdminClient()
    .from('staff_profiles')
    .select('id')
    .eq('id', data.user.id)
    .eq('school_id', schoolId)
    .eq('role', staffRole)
    .eq('is_active', true)
    .maybeSingle();
  if (profileError) {
    console.error('Staff membership check failed:', profileError.message);
    return {
      authorized: false,
      status: 503,
      message: 'Could not verify school staff access.',
    };
  }
  if (!profile) {
    return {
      authorized: false,
      status: 403,
      message: 'Your school staff access is inactive or has changed.',
    };
  }

  if (feature) {
    const { data: school, error: schoolError } = await createSupabaseAdminClient()
      .from('schools')
      .select('is_active, subscription_tier, subscription_status, trial_ends_at')
      .eq('id', schoolId)
      .maybeSingle();
    if (schoolError) {
      console.error('Subscription access check failed:', schoolError.message);
      return {
        authorized: false,
        status: 503,
        message: 'Could not verify the school subscription.',
      };
    }
    if (!school?.is_active) {
      return {
        authorized: false,
        status: 403,
        message: 'This school workspace is inactive.',
      };
    }
    const effectiveStatus = getEffectiveSubscriptionStatus(
      school.subscription_status,
      school.trial_ends_at,
    );
    if (!canAccessFeature(school.subscription_tier, effectiveStatus, feature)) {
      return {
        authorized: false,
        status: 403,
        message: 'This feature requires an active subscription on a higher plan.',
        subscriptionRequired: true,
        requiredTier: requiredTierForFeature(feature),
      };
    }
  }

  return {
    authorized: true,
    schoolId,
    userId: data.user.id,
    role: staffRole,
  };
}
