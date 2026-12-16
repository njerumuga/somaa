import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';

const termRolloverSchema = z.object({
  academicYear: z.number().int().min(2020).max(2100),
  termNumber: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  autoGenerateInvoices: z.boolean().default(true),
});

export async function POST(request: Request) {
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

  const parsed = termRolloverSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Please check the term dates and year.' },
      { status: 400 },
    );
  }

  if (parsed.data.endDate < parsed.data.startDate) {
    return NextResponse.json({ error: 'End date must be on or after the start date.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();

  await supabase
    .from('academic_terms')
    .update({ is_current: false })
    .eq('school_id', staff.schoolId)
    .eq('is_current', true);

  const { data: term, error: upsertErr } = await supabase
    .from('academic_terms')
    .upsert(
      {
        school_id: staff.schoolId,
        academic_year: parsed.data.academicYear,
        term_number: parsed.data.termNumber,
        start_date: parsed.data.startDate,
        end_date: parsed.data.endDate,
        is_current: true,
      },
      { onConflict: 'school_id,academic_year,term_number' },
    )
    .select('id, academic_year, term_number, start_date, end_date, is_current')
    .single();

  if (upsertErr || !term) {
    console.error('Academic term rollover failed:', upsertErr?.message);
    return NextResponse.json({ error: 'Could not create or activate this academic term.' }, { status: 500 });
  }

  let invoicesCreated = 0;
  let creditApplied = 0;
  if (parsed.data.autoGenerateInvoices) {
    const { data: rpcData } = await supabase.rpc('generate_fee_invoices_with_rollover', {
      p_school_id: staff.schoolId,
      p_term_id: term.id,
    });
    invoicesCreated = Number(rpcData?.created ?? 0);
    creditApplied = Number(rpcData?.credit_applied ?? 0);
  }

  return NextResponse.json({
    term,
    invoicesCreated,
    creditApplied,
  });
}
