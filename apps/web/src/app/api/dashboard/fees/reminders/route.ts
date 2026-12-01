import { NextResponse } from 'next/server';
import { normalizeKenyanPhone } from '@somaa/shared';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';
import { requestWorker, workerError } from '../../../../../lib/worker-client';

const reminderSchema = z.object({
  termId: z.string().uuid(),
  campaignId: z.string().uuid(),
});

function formatKes(amount: number): string {
  return new Intl.NumberFormat('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'bursar'], 'bulk_sms');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = reminderSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Choose an academic term for arrears reminders.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const [termResult, schoolResult, invoicesResult] = await Promise.all([
    supabase
      .from('academic_terms')
      .select('id, academic_year, term_number')
      .eq('school_id', staff.schoolId)
      .eq('id', parsed.data.termId)
      .maybeSingle(),
    supabase.from('schools').select('name').eq('id', staff.schoolId).single(),
    supabase
      .from('fee_invoices')
      .select('id, learner_id, balance')
      .eq('school_id', staff.schoolId)
      .eq('term_id', parsed.data.termId)
      .gt('balance', 0)
      .order('created_at', { ascending: true })
      .range(0, 2000),
  ]);
  if (termResult.error || schoolResult.error || invoicesResult.error) {
    console.error('Fee reminder data load failed:', {
      term: termResult.error?.message,
      school: schoolResult.error?.message,
      invoices: invoicesResult.error?.message,
    });
    return NextResponse.json({ error: 'Could not load fee arrears for reminders.' }, { status: 500 });
  }
  if (!termResult.data) {
    return NextResponse.json({ error: 'This term does not belong to the school.' }, { status: 400 });
  }
  if (invoicesResult.data.length > 2000) {
    return NextResponse.json(
      { error: 'This reminder batch exceeds 2,000 invoices. Contact Somaa support to queue a larger campaign.' },
      { status: 413 },
    );
  }
  if (invoicesResult.data.length === 0) {
    return NextResponse.json({ queued: 0, skipped: 0 });
  }

  const learnerIds = [...new Set(invoicesResult.data.map((invoice) => invoice.learner_id))];
  const { data: learners, error: learnersError } = await supabase
    .from('learners')
    .select('id, guardian_id, first_name, last_name')
    .eq('school_id', staff.schoolId)
    .in('id', learnerIds);
  if (learnersError) {
    console.error('Fee reminder learner load failed:', learnersError.message);
    return NextResponse.json({ error: 'Could not load guardian details for reminders.' }, { status: 500 });
  }

  const guardianIds = [...new Set(learners.flatMap((learner) => learner.guardian_id ? [learner.guardian_id] : []))];
  const guardiansResult =
    guardianIds.length > 0
      ? await supabase
          .from('guardians')
          .select('id, phone_e164')
          .eq('school_id', staff.schoolId)
          .in('id', guardianIds)
      : { data: [], error: null };
  if (guardiansResult.error) {
    console.error('Fee reminder guardian load failed:', guardiansResult.error.message);
    return NextResponse.json({ error: 'Could not load guardian contact details.' }, { status: 500 });
  }

  const learnerById = new Map(learners.map((learner) => [learner.id, learner] as const));
  const guardianById = new Map(guardiansResult.data.map((guardian) => [guardian.id, guardian] as const));
  const messages = invoicesResult.data.flatMap((invoice) => {
    const learner = learnerById.get(invoice.learner_id);
    const guardian = learner?.guardian_id ? guardianById.get(learner.guardian_id) : undefined;
    const recipientPhone = guardian ? normalizeKenyanPhone(guardian.phone_e164) : null;
    if (!learner || !recipientPhone) return [];
    return [{
      schoolId: staff.schoolId,
      recipientPhone,
      purpose: 'fee_arrears_reminder',
      dedupeKey: `arrears:${parsed.data.termId}:${parsed.data.campaignId}:${invoice.id}`,
      message: `${schoolResult.data.name}: ${learner.first_name} ${learner.last_name} has an outstanding fee balance of KES ${formatKes(Number(invoice.balance))} for Term ${termResult.data.term_number}, ${termResult.data.academic_year}. Please contact the school bursar for assistance.`,
    }];
  });

  if (messages.length === 0) {
    return NextResponse.json({ queued: 0, skipped: invoicesResult.data.length });
  }

  try {
    const result = await requestWorker('/internal/sms/bulk', { messages }, 60000);
    if (!result.ok) {
      return NextResponse.json({ error: workerError(result.body) }, { status: result.status });
    }
    return NextResponse.json({
      queued: messages.length,
      skipped: invoicesResult.data.length - messages.length,
    }, { status: 202 });
  } catch (error: unknown) {
    console.error('Fee arrears reminder enqueue failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Could not reach the SMS queue.' }, { status: 503 });
  }
}
