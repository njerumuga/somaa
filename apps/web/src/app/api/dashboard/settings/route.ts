import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';

const gatewaySchema = z.object({
  mpesaEnv: z.enum(['sandbox', 'production']),
  mpesaBusinessType: z.enum(['paybill', 'till']),
  mpesaShortcode: z.string().trim().regex(/^[0-9]{5,8}$/),
  mpesaPasskey: z.string().trim().min(1).max(512),
  mpesaConsumerKey: z.string().trim().min(1).max(512),
  mpesaConsumerSecret: z.string().trim().min(1).max(512),
  atUsername: z.string().trim().max(120).optional().default(''),
  atApiKey: z.string().trim().max(1024).optional().default(''),
  atSenderId: z.string().trim().max(20).optional().default(''),
}).superRefine((gateway, context) => {
  if (Boolean(gateway.atUsername) !== Boolean(gateway.atApiKey)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Enter both the Africa’s Talking username and API key, or leave both blank.',
    });
  }
  if (gateway.atSenderId && !gateway.atApiKey) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Configure Africa’s Talking credentials before adding a sender ID.',
    });
  }
});

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal', 'bursar'], 'mpesa_reconciliation');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const { data, error } = await createSupabaseAdminClient()
    .from('school_gateways')
    .select('mpesa_env, mpesa_business_type, mpesa_shortcode, mpesa_passkey, mpesa_consumer_key, mpesa_consumer_secret, at_username, at_api_key, at_sender_id')
    .eq('school_id', staff.schoolId)
    .maybeSingle();
  if (error) {
    console.error('Gateway settings load failed:', error.message);
    return NextResponse.json({ error: 'Could not load gateway settings.' }, { status: 500 });
  }

  return NextResponse.json({
    settings: data ?? {
      mpesa_env: 'sandbox',
      mpesa_business_type: 'paybill',
      mpesa_shortcode: '',
      mpesa_passkey: '',
      mpesa_consumer_key: '',
      mpesa_consumer_secret: '',
      at_username: '',
      at_api_key: '',
      at_sender_id: '',
    },
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function PUT(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'bursar'], 'mpesa_reconciliation');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = gatewaySchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Gateway settings are invalid.' },
      { status: 400 },
    );
  }

  const { error } = await createSupabaseAdminClient()
    .from('school_gateways')
    .upsert(
      {
        school_id: staff.schoolId,
        mpesa_env: parsed.data.mpesaEnv,
        mpesa_business_type: parsed.data.mpesaBusinessType,
        mpesa_shortcode: parsed.data.mpesaShortcode,
        mpesa_passkey: parsed.data.mpesaPasskey,
        mpesa_consumer_key: parsed.data.mpesaConsumerKey,
        mpesa_consumer_secret: parsed.data.mpesaConsumerSecret,
        at_username: parsed.data.atUsername || null,
        at_api_key: parsed.data.atApiKey || null,
        at_sender_id: parsed.data.atSenderId || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'school_id' },
    );
  if (error) {
    console.error('Gateway settings save failed:', error.message);
    return NextResponse.json(
      { error: 'Could not save credentials. Check that the M-Pesa shortcode is not configured for another school.' },
      { status: 409 },
    );
  }

  return NextResponse.json({ saved: true });
}
