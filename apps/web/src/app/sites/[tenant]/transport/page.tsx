import { notFound } from 'next/navigation';
import { canAccessFeature, getEffectiveSubscriptionStatus } from '@somaa/shared';
import { createPublicSupabaseClient } from '../../../../lib/supabase';
import { GuardianTransportPortal } from './transport-portal';

export default async function SchoolTransportPage({
  params,
}: {
  params: Promise<{ tenant: string }>;
}) {
  const { tenant } = await params;
  const { data: school, error } = await createPublicSupabaseClient()
    .from('schools')
    .select('name, slug, subscription_tier, subscription_status, trial_ends_at')
    .eq('slug', tenant)
    .eq('is_active', true)
    .maybeSingle();
  if (error) throw new Error(`Could not load school transport portal: ${error.message}`);
  if (
    !school
    || !canAccessFeature(
      school.subscription_tier,
      getEffectiveSubscriptionStatus(school.subscription_status, school.trial_ends_at),
      'live_bus_gps',
    )
  ) notFound();

  return <GuardianTransportPortal schoolName={school.name} schoolSlug={school.slug} />;
}
