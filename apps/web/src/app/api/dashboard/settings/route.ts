import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';

const gatewaySchema = z.object({
  mpesaCollectionMode: z.enum(['managed', 'bank_instructions', 'custom_daraja']).default('managed'),
  mpesaEnv: z.enum(['sandbox', 'production']).default('sandbox'),
  mpesaBusinessType: z.enum(['paybill', 'till']).default('paybill'),
  mpesaShortcode: z.string().trim().regex(/^$|^[0-9]{5,8}$/, 'M-Pesa shortcode must be 5 to 8 digits.').optional().default(''),
  mpesaStoreNumber: z.string().trim().regex(/^$|^[0-9]{5,8}$/, 'Store / Head Office number must be 5 to 8 digits.').optional().default(''),
  mpesaPasskey: z.string().trim().max(512).optional().default(''),
  mpesaConsumerKey: z.string().trim().max(512).optional().default(''),
  mpesaConsumerSecret: z.string().trim().max(512).optional().default(''),
  bankName: z.string().trim().max(120).optional().default(''),
  bankBranch: z.string().trim().max(120).optional().default(''),
  bankPaybill: z.string().trim().regex(/^$|^[0-9]{5,8}$/, 'Bank Paybill must be 5 to 8 digits.').optional().default(''),
  bankAccountNumber: z.string().trim().max(64).optional().default(''),
  bankAccountName: z.string().trim().max(160).optional().default(''),
  atUsername: z.string().trim().max(120).optional().default(''),
  atApiKey: z.string().trim().max(1024).optional().default(''),
  atSenderId: z.string().trim().max(20).optional().default(''),
}).superRefine((gateway, context) => {
  const mpesaFields = [
    gateway.mpesaShortcode,
    gateway.mpesaPasskey,
    gateway.mpesaConsumerKey,
    gateway.mpesaConsumerSecret,
  ];
  const hasAnyMpesa = mpesaFields.some(Boolean);
  const hasAllMpesa = mpesaFields.every(Boolean);
  if (gateway.mpesaCollectionMode === 'custom_daraja' && !hasAllMpesa) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Complete all Safaricom Daraja fields (shortcode, passkey, consumer key, and secret) for Custom Daraja mode.',
    });
  } else if (hasAnyMpesa && !hasAllMpesa) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Complete all Safaricom Daraja fields (shortcode, passkey, consumer key, and secret), or leave them all blank.',
    });
  }

  const hasAnyBank = Boolean(
    gateway.bankName || gateway.bankBranch || gateway.bankPaybill || gateway.bankAccountNumber || gateway.bankAccountName,
  );
  if (hasAnyBank && (!gateway.bankName || !gateway.bankAccountNumber)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Enter both the school bank name and bank account number.',
    });
  }

  if (gateway.mpesaCollectionMode === 'managed' && (!gateway.bankName || !gateway.bankAccountNumber)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Enter the school bank name and account number where Somaa should settle collected fees.',
    });
  }

  if (gateway.mpesaCollectionMode === 'bank_instructions' && (!gateway.bankName || !gateway.bankAccountNumber)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Enter the school bank name and account number to display payment instructions to parents.',
    });
  }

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
    .select('mpesa_collection_mode, mpesa_env, mpesa_business_type, mpesa_shortcode, mpesa_store_number, mpesa_passkey, mpesa_consumer_key, mpesa_consumer_secret, bank_name, bank_branch, bank_paybill, bank_account_number, bank_account_name, at_username, at_api_key, at_sender_id')
    .eq('school_id', staff.schoolId)
    .maybeSingle();
  if (error) {
    console.error('Gateway settings load failed:', error.message);
    return NextResponse.json({ error: 'Could not load gateway settings.' }, { status: 500 });
  }

  const inferredMode = data?.mpesa_collection_mode
    ?? (data?.mpesa_shortcode && data?.mpesa_consumer_key ? 'custom_daraja' : 'managed');

  return NextResponse.json({
    settings: {
      mpesa_collection_mode: inferredMode,
      mpesa_env: data?.mpesa_env ?? 'sandbox',
      mpesa_business_type: data?.mpesa_business_type ?? 'paybill',
      mpesa_shortcode: data?.mpesa_shortcode ?? '',
      mpesa_store_number: data?.mpesa_store_number ?? '',
      mpesa_passkey: data?.mpesa_passkey ?? '',
      mpesa_consumer_key: data?.mpesa_consumer_key ?? '',
      mpesa_consumer_secret: data?.mpesa_consumer_secret ?? '',
      bank_name: data?.bank_name ?? '',
      bank_branch: data?.bank_branch ?? '',
      bank_paybill: data?.bank_paybill ?? '',
      bank_account_number: data?.bank_account_number ?? '',
      bank_account_name: data?.bank_account_name ?? '',
      at_username: data?.at_username ?? '',
      at_api_key: data?.at_api_key ?? '',
      at_sender_id: data?.at_sender_id ?? '',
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
        mpesa_collection_mode: parsed.data.mpesaCollectionMode,
        mpesa_env: parsed.data.mpesaEnv,
        mpesa_business_type: parsed.data.mpesaBusinessType,
        mpesa_shortcode: parsed.data.mpesaShortcode || null,
        mpesa_store_number: parsed.data.mpesaStoreNumber || null,
        mpesa_passkey: parsed.data.mpesaPasskey || null,
        mpesa_consumer_key: parsed.data.mpesaConsumerKey || null,
        mpesa_consumer_secret: parsed.data.mpesaConsumerSecret || null,
        bank_name: parsed.data.bankName || null,
        bank_branch: parsed.data.bankBranch || null,
        bank_paybill: parsed.data.bankPaybill || null,
        bank_account_number: parsed.data.bankAccountNumber || null,
        bank_account_name: parsed.data.bankAccountName || null,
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
      { error: 'Could not save gateway settings. Check that the M-Pesa shortcode is not configured for another school.' },
      { status: 409 },
    );
  }

  return NextResponse.json({ saved: true });
}
