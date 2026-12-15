import { getEffectiveSubscriptionStatus, type SubscriptionStatus, type SubscriptionTier } from '@somaa/shared';
import type { SupabaseClient } from '@supabase/supabase-js';

export const MIN_BILLABLE_LEARNERS = 50;
export const TRIAL_LEARNER_LIMIT = 2000;
export const GRACE_BUFFER_RATIO = 0.1;

export interface SchoolSeatSummary {
  effectiveStatus: SubscriptionStatus;
  activeLearnerCount: number;
  paidLearnersThisTerm: number;
  maxAllowedLearners: number;
  remainingSeats: number;
  billableLearners: number;
  additionalLearnersToPay: number;
  isTopUp: boolean;
}

export async function getSchoolSeatSummary(
  supabase: SupabaseClient,
  schoolId: string,
): Promise<SchoolSeatSummary> {
  const [schoolResult, learnersResult, termResult] = await Promise.all([
    supabase
      .from('schools')
      .select('subscription_tier, subscription_status, trial_ends_at')
      .eq('id', schoolId)
      .maybeSingle(),
    supabase
      .from('learners')
      .select('id', { count: 'exact', head: true })
      .eq('school_id', schoolId)
      .eq('status', 'active'),
    supabase
      .from('academic_terms')
      .select('id')
      .eq('school_id', schoolId)
      .eq('is_current', true)
      .order('academic_year', { ascending: false })
      .order('term_number', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (schoolResult.error) throw new Error(schoolResult.error.message);
  if (learnersResult.error) throw new Error(learnersResult.error.message);
  if (termResult.error) throw new Error(termResult.error.message);

  const school = schoolResult.data;
  const activeLearnerCount = learnersResult.count ?? 0;
  const effectiveStatus = school
    ? getEffectiveSubscriptionStatus(
        school.subscription_status as SubscriptionStatus,
        school.trial_ends_at,
      )
    : 'trialing';

  let paidLearnersThisTerm = 0;
  if (termResult.data?.id) {
    const { data: paidInvoices, error: invoiceError } = await supabase
      .from('saas_invoices')
      .select('learner_count')
      .eq('school_id', schoolId)
      .eq('term_id', termResult.data.id)
      .eq('status', 'paid');

    if (invoiceError) throw new Error(invoiceError.message);
    paidLearnersThisTerm = (paidInvoices ?? []).reduce(
      (sum, row) => sum + (Number(row.learner_count) || 0),
      0,
    );
  }

  let maxAllowedLearners = 0;
  if (effectiveStatus === 'trialing') {
    maxAllowedLearners = TRIAL_LEARNER_LIMIT;
  } else if (effectiveStatus === 'active') {
    const effectivePaidBase = Math.max(paidLearnersThisTerm, MIN_BILLABLE_LEARNERS);
    maxAllowedLearners = Math.ceil(effectivePaidBase * (1 + GRACE_BUFFER_RATIO));
  } else {
    maxAllowedLearners = 0;
  }

  const remainingSeats = Math.max(0, maxAllowedLearners - activeLearnerCount);
  const billableLearners = Math.max(activeLearnerCount, MIN_BILLABLE_LEARNERS);
  const isTopUp = effectiveStatus === 'active' && paidLearnersThisTerm > 0;
  const additionalLearnersToPay = isTopUp
    ? Math.max(0, activeLearnerCount - paidLearnersThisTerm)
    : billableLearners;

  return {
    effectiveStatus,
    activeLearnerCount,
    paidLearnersThisTerm,
    maxAllowedLearners,
    remainingSeats,
    billableLearners,
    additionalLearnersToPay,
    isTopUp,
  };
}

export function formatSeatLimitError(
  summary: SchoolSeatSummary,
  incomingCount: number,
  _tier?: SubscriptionTier,
): string {
  if (summary.effectiveStatus === 'past_due' || summary.effectiveStatus === 'suspended') {
    return 'Your school subscription has expired. Renew your termly plan on Subscription & Billing to unlock learner enrollment (staff accounts remain free).';
  }
  if (summary.effectiveStatus === 'trialing') {
    return `Free trial allows up to ${TRIAL_LEARNER_LIMIT} active learners (you have ${summary.activeLearnerCount} and are adding ${incomingCount}). Activate a termly plan on Subscription & Billing to unlock more learner seats.`;
  }
  return `Seat limit reached: your current term payment covers ${summary.paidLearnersThisTerm} learners (plus 10% grace buffer = ${summary.maxAllowedLearners} max). You currently have ${summary.activeLearnerCount} active learners. Top up extra learner seats on Subscription & Billing to unlock more capacity.`;
}
