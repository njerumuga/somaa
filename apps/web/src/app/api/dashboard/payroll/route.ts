import { calculateKenyanPayroll, normalizeKenyanPhone } from '@somaa/shared';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';
import { isDarajaB2cConfigured, sendMpesaSalaryPayout } from '../../../../lib/mpesa-b2c';

const contractSchema = z.object({
  action: z.literal('contract'),
  staffId: z.string().uuid(),
  basicSalary: z.coerce.number().finite().min(0).max(999_999_999),
  houseAllowance: z.coerce.number().finite().min(0).max(999_999_999),
  transportAllowance: z.coerce.number().finite().min(0).max(999_999_999),
  mpesaPhone: z.string().trim().max(24).optional().default(''),
  payoutMethod: z.enum(['mpesa', 'bank']).optional().default('mpesa'),
  kraPin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((val) => val === '' || /^[A-Z][0-9]{9}[A-Z]$/.test(val), 'Enter a valid KRA PIN or leave blank for simple M-Pesa payroll.')
    .optional()
    .default(''),
  nssfNumber: z.string().trim().max(40).optional().default(''),
  shifNumber: z.string().trim().max(40).optional().default(''),
  bankName: z.string().trim().max(120).optional().default(''),
  bankAccount: z.string().trim().max(60).optional().default(''),
});

const generateSchema = z.object({
  action: z.literal('generate'),
  year: z.number().int().min(2020).max(2200),
  month: z.number().int().min(1).max(12),
  payrollMode: z.enum(['simple_mpesa', 'statutory']).default('simple_mpesa'),
});

const approveSchema = z.object({
  action: z.literal('approve'),
  runId: z.string().uuid(),
});

const disburseMpesaSchema = z.object({
  action: z.literal('disburse_mpesa'),
  runId: z.string().uuid(),
  mode: z.enum(['auto', 'record_paid']).optional().default('auto'),
});

const requestSchema = z.discriminatedUnion('action', [
  contractSchema,
  generateSchema,
  approveSchema,
  disburseMpesaSchema,
]);

interface ContractRow {
  staff_id: string;
  basic_salary: number | string;
  house_allowance: number | string;
  transport_allowance: number | string;
  mpesa_phone: string | null;
  payout_method: 'mpesa' | 'bank' | null;
  kra_pin: string | null;
  nssf_number: string | null;
  shif_number: string | null;
  bank_name: string | null;
  bank_account: string | null;
}

interface StaffRow {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role: string;
  is_active: boolean;
}

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal', 'bursar'], 'payroll');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const [schoolResult, gatewayResult, staffResult, contractsResult, runsResult] = await Promise.all([
    supabase
      .from('schools')
      .select('name')
      .eq('id', staff.schoolId)
      .single(),
    supabase
      .from('school_gateways')
      .select('mpesa_env, mpesa_shortcode, mpesa_consumer_key, mpesa_consumer_secret')
      .eq('school_id', staff.schoolId)
      .maybeSingle(),
    supabase
      .from('staff_profiles')
      .select('id, full_name, email, phone, role, is_active')
      .eq('school_id', staff.schoolId)
      .eq('is_active', true)
      .order('full_name'),
    supabase
      .from('staff_contracts')
      .select('*')
      .eq('school_id', staff.schoolId),
    supabase
      .from('payroll_runs')
      .select('*')
      .eq('school_id', staff.schoolId)
      .order('year', { ascending: false })
      .order('month', { ascending: false })
      .limit(24),
  ]);
  const firstError = schoolResult.error ?? gatewayResult.error ?? staffResult.error ?? contractsResult.error ?? runsResult.error;
  if (firstError) {
    console.error('Payroll workspace load failed:', firstError.message);
    return NextResponse.json({ error: `Could not load payroll records: ${firstError.message}` }, { status: 500 });
  }

  const staffById = new Map((staffResult.data as StaffRow[]).map((person) => [person.id, person]));
  const contracts = (contractsResult.data as ContractRow[])
    .filter((contract) => staffById.has(contract.staff_id))
    .map((contract) => {
      const person = staffById.get(contract.staff_id)!;
      return {
        ...contract,
        basic_salary: Number(contract.basic_salary),
        house_allowance: Number(contract.house_allowance),
        transport_allowance: Number(contract.transport_allowance),
        mpesa_phone: contract.mpesa_phone || person.phone,
        payout_method: contract.payout_method ?? 'mpesa',
        kra_pin: contract.kra_pin ?? '',
        staff: person,
      };
    });

  const runIds = runsResult.data.map((run) => run.id);
  const { data: itemRows, error: itemsError } = runIds.length
    ? await supabase
        .from('payroll_items')
        .select('*')
        .eq('school_id', staff.schoolId)
        .in('run_id', runIds)
        .range(0, 19_999)
    : { data: [], error: null };
  if (itemsError) {
    console.error('Payroll items load failed:', itemsError.message);
    return NextResponse.json({ error: 'Could not load payroll run details.' }, { status: 500 });
  }

  const historicalStaffIds = [...new Set((itemRows ?? []).map((item) => item.staff_id))];
  const { data: itemStaff, error: itemStaffError } = historicalStaffIds.length
    ? await supabase
        .from('staff_profiles')
        .select('id, full_name, email, phone, role, is_active')
        .eq('school_id', staff.schoolId)
        .in('id', historicalStaffIds)
    : { data: [], error: null };
  if (itemStaffError) {
    console.error('Payroll staff name lookup failed:', itemStaffError.message);
    return NextResponse.json({ error: 'Could not load payslip staff names.' }, { status: 500 });
  }
  const itemStaffById = new Map((itemStaff ?? []).map((person) => [person.id, person] as const));

  const itemsByRun = new Map<string, Array<Record<string, unknown>>>();
  for (const item of itemRows ?? []) {
    const person = itemStaffById.get(item.staff_id) ?? null;
    const items = itemsByRun.get(item.run_id) ?? [];
    items.push({
      ...item,
      gross_pay: Number(item.gross_pay),
      nssf: Number(item.nssf),
      employer_nssf: Number(item.employer_nssf),
      shif: Number(item.shif),
      housing_levy: Number(item.housing_levy),
      employer_housing_levy: Number(item.employer_housing_levy),
      paye: Number(item.paye),
      net_pay: Number(item.net_pay),
      mpesa_phone: item.mpesa_phone || person?.phone || null,
      payout_status: item.payout_status ?? 'pending',
      staff: person,
    });
    itemsByRun.set(item.run_id, items);
  }

  const b2cApiReady = isDarajaB2cConfigured({
    mpesa_env: (gatewayResult.data?.mpesa_env as 'sandbox' | 'production') ?? 'sandbox',
    mpesa_shortcode: gatewayResult.data?.mpesa_shortcode ?? null,
    mpesa_consumer_key: gatewayResult.data?.mpesa_consumer_key ?? null,
    mpesa_consumer_secret: gatewayResult.data?.mpesa_consumer_secret ?? null,
  });

  return NextResponse.json({
    schoolName: schoolResult.data.name,
    b2cApiReady,
    staff: staffResult.data,
    contracts,
    runs: runsResult.data.map((run) => ({
      ...run,
      payroll_mode: run.payroll_mode ?? 'simple_mpesa',
      items: itemsByRun.get(run.id) ?? [],
    })),
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'bursar'], 'payroll');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Payroll request is invalid.' },
      { status: 400 },
    );
  }

  const supabase = createSupabaseAdminClient();
  if (parsed.data.action === 'contract') {
    const { data: employee, error: employeeError } = await supabase
      .from('staff_profiles')
      .select('id, phone')
      .eq('school_id', staff.schoolId)
      .eq('id', parsed.data.staffId)
      .eq('is_active', true)
      .maybeSingle();
    if (employeeError) {
      console.error('Payroll staff validation failed:', employeeError.message);
      return NextResponse.json({ error: 'Could not verify this staff member.' }, { status: 500 });
    }
    if (!employee) {
      return NextResponse.json({ error: 'Choose an active staff member from this school.' }, { status: 400 });
    }

    const rawPhone = parsed.data.mpesaPhone || employee.phone || '';
    const normalizedPhone = rawPhone ? normalizeKenyanPhone(rawPhone) : null;
    if (parsed.data.payoutMethod === 'mpesa' && !normalizedPhone) {
      return NextResponse.json({ error: 'Enter a valid Kenyan M-Pesa phone number (e.g. 0712345678).' }, { status: 400 });
    }

    const { error } = await supabase.from('staff_contracts').upsert({
      school_id: staff.schoolId,
      staff_id: parsed.data.staffId,
      basic_salary: parsed.data.basicSalary,
      house_allowance: parsed.data.houseAllowance,
      transport_allowance: parsed.data.transportAllowance,
      mpesa_phone: normalizedPhone,
      payout_method: parsed.data.payoutMethod,
      kra_pin: parsed.data.kraPin || null,
      nssf_number: parsed.data.nssfNumber || null,
      shif_number: parsed.data.shifNumber || null,
      bank_name: parsed.data.bankName || null,
      bank_account: parsed.data.bankAccount || null,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'staff_id' });
    if (error) {
      console.error('Payroll contract save failed:', error.message);
      return NextResponse.json({ error: 'Could not save this staff contract.' }, { status: 500 });
    }
    return NextResponse.json({ saved: true });
  }

  if (parsed.data.action === 'generate') {
    const { data: contracts, error: contractsError } = await supabase
      .from('staff_contracts')
      .select('staff_id, basic_salary, house_allowance, transport_allowance, mpesa_phone')
      .eq('school_id', staff.schoolId);
    if (contractsError) {
      console.error('Payroll contract load failed:', contractsError.message);
      return NextResponse.json({ error: 'Could not load staff contracts.' }, { status: 500 });
    }
    const { data: employees, error: employeesError } = contracts.length
      ? await supabase
          .from('staff_profiles')
          .select('id, phone')
          .eq('school_id', staff.schoolId)
          .eq('is_active', true)
          .in('id', contracts.map((contract) => contract.staff_id))
      : { data: [], error: null };
    if (employeesError) {
      console.error('Payroll employee load failed:', employeesError.message);
      return NextResponse.json({ error: 'Could not load contracted staff.' }, { status: 500 });
    }

    const employeeById = new Map((employees ?? []).map((employee) => [employee.id, employee]));
    const isSimple = parsed.data.payrollMode === 'simple_mpesa';
    const items = contracts
      .filter((contract) => employeeById.has(contract.staff_id))
      .map((contract) => {
        const basicSalary = Number(contract.basic_salary);
        const houseAllowance = Number(contract.house_allowance);
        const transportAllowance = Number(contract.transport_allowance);
        const employee = employeeById.get(contract.staff_id)!;
        const mpesaPhone = contract.mpesa_phone || normalizeKenyanPhone(employee.phone) || null;

        if (isSimple) {
          const grossPay = Math.round((basicSalary + houseAllowance + transportAllowance) * 100) / 100;
          return {
            staff_id: contract.staff_id,
            gross_pay: grossPay,
            nssf: 0,
            employer_nssf: 0,
            shif: 0,
            housing_levy: 0,
            employer_housing_levy: 0,
            paye: 0,
            net_pay: grossPay,
            mpesa_phone: mpesaPhone,
          };
        }

        const calculation = calculateKenyanPayroll({
          basicSalary,
          houseAllowance,
          transportAllowance,
        });
        return {
          staff_id: contract.staff_id,
          gross_pay: calculation.grossPay,
          nssf: calculation.nssf,
          employer_nssf: calculation.employerNssf,
          shif: calculation.shif,
          housing_levy: calculation.housingLevy,
          employer_housing_levy: calculation.employerHousingLevy,
          paye: calculation.paye,
          net_pay: calculation.netPay,
          mpesa_phone: mpesaPhone,
        };
      });
    if (!items.length) {
      return NextResponse.json({ error: 'Add at least one active staff salary contract before generating payroll.' }, { status: 400 });
    }

    const { data: runId, error } = await supabase.rpc('create_payroll_run', {
      p_school_id: staff.schoolId,
      p_year: parsed.data.year,
      p_month: parsed.data.month,
      p_items: items,
      p_payroll_mode: parsed.data.payrollMode,
    });
    if (error) {
      console.error('Payroll run generation failed:', error.message);
      return NextResponse.json({ error: 'Could not generate payroll. A run may already exist for this month.' }, { status: 409 });
    }
    return NextResponse.json({ runId }, { status: 201 });
  }

  if (parsed.data.action === 'approve') {
    const { data: approved, error } = await supabase.rpc('approve_payroll_run', {
      p_school_id: staff.schoolId,
      p_run_id: parsed.data.runId,
      p_approved_by: staff.userId,
    });
    if (error) {
      console.error('Payroll approval failed:', error.message);
      return NextResponse.json({ error: 'Could not approve this payroll run.' }, { status: 500 });
    }
    if (!approved) {
      return NextResponse.json({ error: 'This payroll run is not an approvable draft.' }, { status: 409 });
    }
    return NextResponse.json({ approved: true });
  }

  // action === 'disburse_mpesa'
  const [{ data: school, error: schoolError }, { data: gateway }, { data: run, error: runError }] = await Promise.all([
    supabase
      .from('schools')
      .select('name')
      .eq('id', staff.schoolId)
      .single(),
    supabase
      .from('school_gateways')
      .select('mpesa_env, mpesa_shortcode, mpesa_consumer_key, mpesa_consumer_secret')
      .eq('school_id', staff.schoolId)
      .maybeSingle(),
    supabase
      .from('payroll_runs')
      .select('id, month, year, status')
      .eq('school_id', staff.schoolId)
      .eq('id', parsed.data.runId)
      .single(),
  ]);
  if (schoolError || runError || !run) {
    return NextResponse.json({ error: 'Payroll run could not be loaded.' }, { status: 404 });
  }
  if (run.status !== 'approved') {
    return NextResponse.json({ error: 'Approve the payroll run before disbursing via M-Pesa.' }, { status: 409 });
  }

  const { data: items, error: itemsError } = await supabase
    .from('payroll_items')
    .select('id, staff_id, net_pay, mpesa_phone, payout_status')
    .eq('school_id', staff.schoolId)
    .eq('run_id', run.id);
  if (itemsError || !items?.length) {
    return NextResponse.json({ error: 'No payroll items found for this run.' }, { status: 400 });
  }

  const b2cConfig = {
    mpesa_env: (gateway?.mpesa_env as 'sandbox' | 'production') ?? 'sandbox',
    mpesa_shortcode: gateway?.mpesa_shortcode ?? null,
    mpesa_consumer_key: gateway?.mpesa_consumer_key ?? null,
    mpesa_consumer_secret: gateway?.mpesa_consumer_secret ?? null,
  };
  const useDarajaApi = parsed.data.mode === 'auto' && isDarajaB2cConfigured(b2cConfig);
  const paidAt = new Date().toISOString();
  let processedCount = 0;

  for (const item of items) {
    if (item.payout_status === 'paid') {
      processedCount += 1;
      continue;
    }
    const netPay = Number(item.net_pay);
    if (netPay <= 0) continue;

    if (useDarajaApi) {
      if (!item.mpesa_phone) {
        return NextResponse.json({ error: 'Every staff member must have a valid M-Pesa phone number before B2C disbursement.' }, { status: 400 });
      }
      const payout = await sendMpesaSalaryPayout(b2cConfig, {
        phoneE164: item.mpesa_phone,
        amount: netPay,
        remarks: `${school.name} Salary ${run.month}/${run.year}`,
        occasion: `Payroll ${run.month}-${run.year}`,
      });
      await supabase
        .from('payroll_items')
        .update({
          payout_status: 'processing',
          mpesa_receipt: payout.reference,
        })
        .eq('id', item.id)
        .eq('school_id', staff.schoolId);
      processedCount += 1;
    } else {
      const manualRef = `MPESA-BULK-${run.year}${String(run.month).padStart(2, '0')}-${item.id.slice(0, 6).toUpperCase()}`;
      await supabase
        .from('payroll_items')
        .update({
          payout_status: 'paid',
          mpesa_receipt: manualRef,
          paid_at: paidAt,
        })
        .eq('id', item.id)
        .eq('school_id', staff.schoolId);
      processedCount += 1;
    }
  }

  if (!useDarajaApi) {
    await supabase
      .from('payroll_runs')
      .update({ status: 'paid' })
      .eq('id', run.id)
      .eq('school_id', staff.schoolId);
  }

  return NextResponse.json({
    disbursed: true,
    channel: useDarajaApi ? 'daraja_b2c' : 'bulk_recorded',
    processedCount,
  });
}
