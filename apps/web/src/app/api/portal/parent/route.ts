import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getPortalUser } from '../../../../lib/portal-auth';

const uuidSchema = z.string().uuid();

export async function GET(request: Request) {
  const portal = await getPortalUser('parent');
  if (!portal.authorized) {
    return NextResponse.json({ error: portal.message }, { status: portal.status });
  }

  const requestedChild = new URL(request.url).searchParams.get('childId');
  if (requestedChild && !uuidSchema.safeParse(requestedChild).success) {
    return NextResponse.json({ error: 'Choose a valid child.' }, { status: 400 });
  }

  const supabase = createSupabaseAdminClient();
  const { data: childRows, error: childrenError } = await supabase
    .from('learners')
    .select('id, school_id, admission_number, first_name, last_name, stream_id, status')
    .eq('guardian_user_id', portal.userId)
    .eq('status', 'active')
    .order('first_name')
    .range(0, 99);
  if (childrenError) {
    console.error('Parent portal children load failed:', childrenError.message);
    return NextResponse.json({ error: 'Could not load linked children.' }, { status: 500 });
  }
  if (!childRows.length) return NextResponse.json({ children: [], selectedChild: null });

  const { data: schools, error: schoolsError } = await supabase
    .from('schools')
    .select('id, name')
    .in('id', [...new Set(childRows.map((child) => child.school_id))]);
  if (schoolsError) {
    console.error('Parent portal school names load failed:', schoolsError.message);
    return NextResponse.json({ error: 'Could not load school details.' }, { status: 500 });
  }
  const schoolById = new Map((schools ?? []).map((school) => [school.id, school] as const));
  const children = childRows.map((child) => ({
    id: child.id,
    schoolId: child.school_id,
    admissionNumber: child.admission_number,
    name: `${child.first_name} ${child.last_name}`,
    schoolName: schoolById.get(child.school_id)?.name ?? 'School',
  }));
  const selected = childRows.find((child) => child.id === requestedChild) ?? (
    requestedChild ? null : childRows[0]
  );
  if (!selected) return NextResponse.json({ error: 'This child is not linked to your account.' }, { status: 404 });

  const [streamResult, termResult] = await Promise.all([
    selected.stream_id
      ? supabase
          .from('streams')
          .select('grade_level, stream_name, class_teacher_id')
          .eq('school_id', selected.school_id)
          .eq('id', selected.stream_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from('academic_terms')
      .select('id, academic_year, term_number')
      .eq('school_id', selected.school_id)
      .eq('is_current', true)
      .maybeSingle(),
  ]);
  if (streamResult.error || termResult.error) {
    console.error('Parent portal class or term load failed:', streamResult.error?.message ?? termResult.error?.message);
    return NextResponse.json({ error: 'Could not load current school details.' }, { status: 500 });
  }

  const [invoiceResult, assessmentsResult, attendanceResult, schoolResult, gatewayResult, classTeacherResult] = await Promise.all([
    termResult.data
      ? supabase
          .from('fee_invoices')
          .select('id, billed_amount, paid_amount, balance, status')
          .eq('school_id', selected.school_id)
          .eq('learner_id', selected.id)
          .eq('term_id', termResult.data.id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from('assessments')
      .select('subject_name, raw_score, cbc_level, teacher_remarks, updated_at')
      .eq('school_id', selected.school_id)
      .eq('learner_id', selected.id)
      .order('updated_at', { ascending: false })
      .limit(30),
    supabase
      .from('attendance_logs')
      .select('date, status')
      .eq('school_id', selected.school_id)
      .eq('learner_id', selected.id)
      .order('date', { ascending: false })
      .limit(30),
    supabase
      .from('schools')
      .select('name, phone, email, subscription_tier')
      .eq('id', selected.school_id)
      .single(),
    supabase
      .from('school_gateways')
      .select('mpesa_collection_mode, mpesa_business_type, mpesa_shortcode, bank_name, bank_branch, bank_paybill, bank_account_number, bank_account_name')
      .eq('school_id', selected.school_id)
      .maybeSingle(),
    streamResult.data?.class_teacher_id
      ? supabase
          .from('staff_profiles')
          .select('full_name, phone')
          .eq('school_id', selected.school_id)
          .eq('id', streamResult.data.class_teacher_id)
          .eq('is_active', true)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const failed = invoiceResult.error ?? assessmentsResult.error ?? attendanceResult.error ?? schoolResult.error ?? gatewayResult.error;
  if (failed) {
    console.error('Parent portal records load failed:', failed.message);
    return NextResponse.json({ error: 'Could not load your child’s school records.' }, { status: 500 });
  }

  const paymentsResult = invoiceResult.data
    ? await supabase
        .from('fee_payments')
        .select('trans_id, payment_channel, amount, paid_at')
        .eq('school_id', selected.school_id)
        .eq('invoice_id', invoiceResult.data.id)
        .order('paid_at', { ascending: false })
        .limit(10)
    : { data: [], error: null };
  if (paymentsResult.error) {
    console.error('Parent portal payments load failed:', paymentsResult.error.message);
    return NextResponse.json({ error: 'Could not load payment history.' }, { status: 500 });
  }

  return NextResponse.json({
    children,
    selectedChild: {
      id: selected.id,
      schoolId: selected.school_id,
      name: `${selected.first_name} ${selected.last_name}`,
      admissionNumber: selected.admission_number,
      grade: streamResult.data ? `${streamResult.data.grade_level} · ${streamResult.data.stream_name}` : '—',
      classTeacher: classTeacherResult.data
        ? { fullName: classTeacherResult.data.full_name, phone: classTeacherResult.data.phone }
        : null,
      school: schoolResult.data,
      term: termResult.data ? `Term ${termResult.data.term_number}, ${termResult.data.academic_year}` : null,
      invoice: invoiceResult.data,
      payments: paymentsResult.data,
      assessments: assessmentsResult.data,
      attendance: attendanceResult.data,
      mpesa: gatewayResult.data,
      enterprise: schoolResult.data.subscription_tier === 'enterprise',
    },
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}
