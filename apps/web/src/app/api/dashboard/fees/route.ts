import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';

const structureSchema = z.object({
  termId: z.string().uuid(),
  gradeLevel: z.string().trim().min(1).max(80),
  boardingStatus: z.enum(['day', 'boarding']),
  amount: z.coerce.number().positive().max(9_999_999_999.99),
});

export async function GET(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'bursar']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const { data: terms, error: termsError } = await supabase
    .from('academic_terms')
    .select('id, academic_year, term_number, start_date, end_date, is_current')
    .eq('school_id', staff.schoolId)
    .order('academic_year', { ascending: false })
    .order('term_number');

  if (termsError) {
    console.error('Fee terms load failed:', termsError.message);
    return NextResponse.json({ error: 'Could not load academic terms.' }, { status: 500 });
  }

  const requestedTermId = new URL(request.url).searchParams.get('termId');
  const term = requestedTermId
    ? terms.find((item) => item.id === requestedTermId)
    : terms.find((item) => item.is_current);
  if (requestedTermId && !term) {
    return NextResponse.json({ error: 'The selected term does not belong to this school.' }, { status: 400 });
  }

  const [streamsResult, schoolResult] = await Promise.all([
    supabase
      .from('streams')
      .select('id, grade_level, stream_name')
      .eq('school_id', staff.schoolId)
      .order('grade_level')
      .order('stream_name'),
    supabase.from('schools').select('name').eq('id', staff.schoolId).single(),
  ]);
  if (streamsResult.error || schoolResult.error) {
    console.error('Fee workspace data load failed:', {
      streams: streamsResult.error?.message,
      school: schoolResult.error?.message,
    });
    return NextResponse.json({ error: 'Could not load fee workspace.' }, { status: 500 });
  }

  if (!term) {
    return NextResponse.json({
      school: schoolResult.data,
      terms,
      term: null,
      streams: streamsResult.data,
      structures: [],
      invoices: [],
      payments: [],
      creditRollovers: [],
      creditRolloversOut: [],
    });
  }

  const [structuresResult, invoicesResult] = await Promise.all([
    supabase
      .from('fee_structures')
      .select('id, school_id, term_id, grade_level, boarding_status, amount')
      .eq('school_id', staff.schoolId)
      .eq('term_id', term.id)
      .order('grade_level')
      .order('boarding_status'),
    supabase
      .from('fee_invoices')
      .select('id, learner_id, term_id, billed_amount, paid_amount, balance, status, created_at')
      .eq('school_id', staff.schoolId)
      .eq('term_id', term.id)
      .order('created_at', { ascending: false })
      .range(0, 9999),
  ]);

  if (structuresResult.error || invoicesResult.error) {
    console.error('Fee ledger load failed:', {
      structures: structuresResult.error?.message,
      invoices: invoicesResult.error?.message,
    });
    return NextResponse.json({ error: 'Could not load fee structures and invoices.' }, { status: 500 });
  }

  const learnerIds = [...new Set(invoicesResult.data.map((invoice) => invoice.learner_id))];
  const learnersResult =
    learnerIds.length > 0
      ? await supabase
          .from('learners')
          .select('id, admission_number, first_name, last_name, boarding_status, stream_id, guardian_id')
          .eq('school_id', staff.schoolId)
          .in('id', learnerIds)
      : { data: [], error: null };
  if (learnersResult.error) {
    console.error('Fee learner details load failed:', learnersResult.error.message);
    return NextResponse.json({ error: 'Could not load learners for the fee ledger.' }, { status: 500 });
  }

  const guardianIds = [...new Set(learnersResult.data.flatMap((learner) => learner.guardian_id ? [learner.guardian_id] : []))];
  const guardiansResult =
    guardianIds.length > 0
      ? await supabase
          .from('guardians')
          .select('id, phone_e164')
          .eq('school_id', staff.schoolId)
          .in('id', guardianIds)
      : { data: [], error: null };
  if (guardiansResult.error) {
    console.error('Fee guardian contacts load failed:', guardiansResult.error.message);
    return NextResponse.json({ error: 'Could not load guardian contact details.' }, { status: 500 });
  }

  const streamById = new Map(streamsResult.data.map((stream) => [stream.id, stream] as const));
  const guardianById = new Map(guardiansResult.data.map((guardian) => [guardian.id, guardian] as const));
  const learnerById = new Map(
    learnersResult.data.map((learner) => [
      learner.id,
      {
        ...learner,
        stream: streamById.get(learner.stream_id) ?? null,
        guardian_phone: learner.guardian_id
          ? guardianById.get(learner.guardian_id)?.phone_e164 ?? null
          : null,
      },
    ] as const),
  );
  const invoices = invoicesResult.data.map((invoice) => ({
    ...invoice,
    learner: learnerById.get(invoice.learner_id) ?? null,
  }));
  const invoiceIds = invoices.map((invoice) => invoice.id);
  const [paymentsResult, creditRolloversResult, creditRolloversOutResult] =
    invoiceIds.length > 0
      ? await Promise.all([
          supabase
            .from('fee_payments')
            .select('id, invoice_id, trans_id, payment_channel, amount, payer_name, paid_at, voided_at, void_reason')
            .eq('school_id', staff.schoolId)
            .in('invoice_id', invoiceIds)
            .order('paid_at', { ascending: false })
            .range(0, 9999),
          supabase
            .from('fee_credit_rollovers')
            .select('id, source_invoice_id, target_invoice_id, amount, created_at')
            .eq('school_id', staff.schoolId)
            .in('target_invoice_id', invoiceIds)
            .order('created_at', { ascending: false })
            .range(0, 9999),
          supabase
            .from('fee_credit_rollovers')
            .select('id, source_invoice_id, target_invoice_id, amount, created_at')
            .eq('school_id', staff.schoolId)
            .in('source_invoice_id', invoiceIds)
            .order('created_at', { ascending: false })
            .range(0, 9999),
        ])
      : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }];

  if (paymentsResult.error || creditRolloversResult.error || creditRolloversOutResult.error) {
    console.error('Fee payment or credit rollover load failed:', {
      payments: paymentsResult.error?.message,
      creditsIn: creditRolloversResult.error?.message,
      creditsOut: creditRolloversOutResult.error?.message,
    });
    return NextResponse.json({ error: 'Could not load payment receipts.' }, { status: 500 });
  }

  return NextResponse.json({
    school: schoolResult.data,
    terms,
    term,
    streams: streamsResult.data,
    structures: structuresResult.data,
    invoices,
    payments: paymentsResult.data,
    creditRollovers: creditRolloversResult.data,
    creditRolloversOut: creditRolloversOutResult.data,
  });
}

export async function PUT(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'bursar']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const parsed = structureSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Fee structure is invalid.' },
      { status: 400 },
    );
  }

  const supabase = createSupabaseAdminClient();
  const { data: term, error: termError } = await supabase
    .from('academic_terms')
    .select('id')
    .eq('school_id', staff.schoolId)
    .eq('id', parsed.data.termId)
    .eq('is_current', true)
    .maybeSingle();

  if (termError) {
    console.error('Fee structure term validation failed:', termError.message);
    return NextResponse.json({ error: 'Could not validate the active term.' }, { status: 500 });
  }
  if (!term) {
    return NextResponse.json({ error: 'Fee structures can only be set for this school’s active term.' }, { status: 400 });
  }

  const { data: schoolStreams } = await supabase
    .from('streams')
    .select('grade_level')
    .eq('school_id', staff.schoolId);
  const matchedStream = (schoolStreams ?? []).find(
    (s) => s.grade_level.trim().toLowerCase() === parsed.data.gradeLevel.trim().toLowerCase(),
  );
  const normalizedGradeLevel = matchedStream?.grade_level ?? parsed.data.gradeLevel.trim();

  const { data, error } = await supabase
    .from('fee_structures')
    .upsert(
      {
        school_id: staff.schoolId,
        term_id: term.id,
        grade_level: normalizedGradeLevel,
        boarding_status: parsed.data.boardingStatus,
        amount: parsed.data.amount,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'school_id,term_id,grade_level,boarding_status' },
    )
    .select('id, school_id, term_id, grade_level, boarding_status, amount')
    .single();

  if (error) {
    console.error('Fee structure save failed:', error.message);
    return NextResponse.json({ error: 'Could not save this fee structure.' }, { status: 500 });
  }

  return NextResponse.json({ structure: data });
}