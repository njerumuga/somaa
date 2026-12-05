import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';
import { requestWorker, workerError } from '../../../../../lib/worker-client';

export async function POST() {
  const staff = await getStaffContext(['admin', 'principal', 'bursar'], 'mpesa_reconciliation');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const { data: gateway, error } = await createSupabaseAdminClient()
    .from('school_gateways')
    .select('mpesa_business_type, mpesa_shortcode, mpesa_consumer_key, mpesa_consumer_secret, mpesa_passkey')
    .eq('school_id', staff.schoolId)
    .maybeSingle();
  if (error) {
    console.error('C2B registration settings lookup failed:', error.message);
    return NextResponse.json({ error: 'Could not load M-Pesa settings.' }, { status: 500 });
  }
  if (!gateway?.mpesa_shortcode || !gateway.mpesa_consumer_key || !gateway.mpesa_consumer_secret || !gateway.mpesa_passkey) {
    return NextResponse.json({ error: 'Save complete M-Pesa credentials before registering URLs.' }, { status: 400 });
  }
  if (gateway.mpesa_business_type !== 'paybill') {
    return NextResponse.json({ error: 'C2B URL registration is available for Paybill accounts.' }, { status: 400 });
  }

  try {
    const result = await requestWorker('/internal/mpesa/register-c2b', { schoolId: staff.schoolId });
    if (!result.ok) {
      return NextResponse.json({ error: workerError(result.body) }, { status: result.status });
    }
    return NextResponse.json({ registered: true });
  } catch (requestError: unknown) {
    console.error('C2B URL registration request failed:', requestError instanceof Error ? requestError.message : 'unknown error');
    return NextResponse.json({ error: 'Could not reach the M-Pesa service.' }, { status: 503 });
  }
}
