import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { createSupabaseAdminClient } from '../../lib/supabase-admin';
import { getStaffContext } from '../../lib/staff-auth';
import { DashboardSidebar } from './_components/sidebar';
import { SubscriptionAccess } from './_components/subscription-access';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const staff = await getStaffContext([
    'admin',
    'principal',
    'bursar',
    'teacher',
    'staff',
    'nurse',
    'librarian',
    'gate',
    'driver',
  ], null);
  if (staff.authorized === false) redirect('/login');

  const { data: school, error: schoolError } = await createSupabaseAdminClient()
    .from('schools')
    .select('name, slug, subscription_tier, subscription_status, trial_ends_at')
    .eq('id', staff.schoolId)
    .single();

  if (schoolError || !school) {
    throw new Error('Could not load the school workspace for this administrator.');
  }

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      <DashboardSidebar schoolName={school.name} role={staff.role} />
      <main className="min-w-0 flex-1 p-5 sm:p-8 lg:p-10">
        <SubscriptionAccess
          tier={school.subscription_tier}
          status={school.subscription_status}
          trialEndsAt={school.trial_ends_at}
        >
          {children}
        </SubscriptionAccess>
      </main>
    </div>
  );
}
