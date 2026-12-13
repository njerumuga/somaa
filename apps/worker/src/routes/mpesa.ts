import { randomUUID, timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { normalizeKenyanPhone } from '@somaa/shared';
import { getRedis, getSupabaseAdmin } from '../lib/runtime';
import { queueSmsMessage } from '../services/sms';

const c2bSchema = z.object({
  TransID: z.string().trim().min(1).max(64),
  TransAmount: z.coerce.number().positive().finite(),
  BusinessShortCode: z.union([z.string(), z.number()]).transform(String),
  BillRefNumber: z.string().trim().min(1).max(120),
  TransTime: z.union([z.string(), z.number()]).optional(),
  MSISDN: z.union([z.string(), z.number()]).optional(),
  FirstName: z.string().optional(),
  MiddleName: z.string().optional(),
  LastName: z.string().optional(),
});

const stkItemSchema = z.object({
  Name: z.string(),
  Value: z.union([z.string(), z.number()]).optional(),
});

const stkCallbackSchema = z.object({
  Body: z.object({
    stkCallback: z.object({
      MerchantRequestID: z.string(),
      CheckoutRequestID: z.string(),
      ResultCode: z.union([z.string(), z.number()]),
      ResultDesc: z.string(),
      CallbackMetadata: z.object({ Item: z.array(stkItemSchema) }).optional(),
    }),
  }),
});

const releaseLockScript = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0
`;

function isValidWebhookToken(token: string | undefined): boolean {
  const expected = process.env.DARAJA_WEBHOOK_SECRET;
  if (!expected || !token) return false;
  const expectedBytes = Buffer.from(expected);
  const tokenBytes = Buffer.from(token);
  return expectedBytes.length === tokenBytes.length && timingSafeEqual(expectedBytes, tokenBytes);
}

function formatAmount(amount: number): string {
  return new Intl.NumberFormat('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function parseDarajaTime(value: string | number | undefined): string | null {
  if (value === undefined) return null;
  const digits = String(value);
  if (!/^\d{14}$/.test(digits)) return null;
  const date = new Date(
    Date.UTC(
      Number(digits.slice(0, 4)),
      Number(digits.slice(4, 6)) - 1,
      Number(digits.slice(6, 8)),
      Number(digits.slice(8, 10)),
      Number(digits.slice(10, 12)),
      Number(digits.slice(12, 14)),
    ),
  );
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function loadGateway(shortcode: string) {
  const supabase = getSupabaseAdmin();
  const { data: gateway, error } = await supabase
    .from('school_gateways')
    .select('school_id, mpesa_shortcode')
    .eq('mpesa_shortcode', shortcode)
    .maybeSingle();
  if (error) throw new Error(`Could not resolve M-Pesa shortcode: ${error.message}`);
  if (!gateway) return null;

  const { data: school, error: schoolError } = await supabase
    .from('schools')
    .select('id, slug, name')
    .eq('id', gateway.school_id)
    .eq('is_active', true)
    .maybeSingle();
  if (schoolError) throw new Error(`Could not load M-Pesa school: ${schoolError.message}`);
  return school ? { ...gateway, school } : null;
}

function admissionReference(reference: string, slug: string, shortcode: string): string | null {
  const parts = reference.split('#');
  if (parts.length === 1) return parts[0].trim() || null;
  if (parts.length !== 2) return null;
  const [prefix, admissionNumber] = parts.map((part) => part.trim());
  if (
    prefix.toLowerCase() !== slug.toLowerCase() &&
    prefix !== shortcode
  ) {
    return null;
  }
  return admissionNumber || null;
}

async function waitForStkRequest(
  checkoutRequestId: string,
  supabase: ReturnType<typeof getSupabaseAdmin>,
): Promise<boolean> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const { data: request, error } = await supabase
      .from('stk_requests')
      .select('id')
      .eq('checkout_request_id', checkoutRequestId)
      .maybeSingle();
    if (error) throw new Error(`Could not find STK request: ${error.message}`);
    if (request) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function waitForCheckoutTarget(
  checkoutRequestId: string,
  supabase: ReturnType<typeof getSupabaseAdmin>,
): Promise<'saas' | 'school' | null> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const [saasResult, schoolResult] = await Promise.all([
      supabase
        .from('saas_invoices')
        .select('id')
        .eq('checkout_request_id', checkoutRequestId)
        .maybeSingle(),
      supabase
        .from('stk_requests')
        .select('id')
        .eq('checkout_request_id', checkoutRequestId)
        .maybeSingle(),
    ]);
    if (saasResult.error || schoolResult.error) {
      throw new Error(`Could not resolve STK callback: ${saasResult.error?.message ?? schoolResult.error?.message}`);
    }
    if (saasResult.data && schoolResult.data) {
      throw new Error('Checkout request ID matches multiple payment records.');
    }
    if (saasResult.data) return 'saas';
    if (schoolResult.data) return 'school';
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return null;
}

async function queueReceipt(input: {
  schoolId: string;
  learnerId: string | null;
  payerPhone: string | null;
  transactionId: string;
  amount: number;
  balance: number | null;
}) {
  if (!input.learnerId) return;
  const supabase = getSupabaseAdmin();
  let recipientPhone = input.payerPhone ? normalizeKenyanPhone(input.payerPhone) : null;
  if (!recipientPhone) {
    const { data: learner, error: learnerError } = await supabase
      .from('learners')
      .select('guardian_id')
      .eq('school_id', input.schoolId)
      .eq('id', input.learnerId)
      .maybeSingle();
    if (learnerError) throw new Error(`Could not load receipt contact: ${learnerError.message}`);
    if (learner?.guardian_id) {
      const { data: guardian, error: guardianError } = await supabase
        .from('guardians')
        .select('phone_e164')
        .eq('school_id', input.schoolId)
        .eq('id', learner.guardian_id)
        .maybeSingle();
      if (guardianError) throw new Error(`Could not load guardian contact: ${guardianError.message}`);
      recipientPhone = guardian?.phone_e164 ?? null;
    }
  }
  if (!recipientPhone) return;

  const { data: school, error: schoolError } = await supabase
    .from('schools')
    .select('name')
    .eq('id', input.schoolId)
    .maybeSingle();
  if (schoolError) throw new Error(`Could not load school name for receipt: ${schoolError.message}`);

  const balanceText =
    input.balance === null
      ? 'Payment is pending bursar reconciliation.'
      : `Outstanding balance: KES ${formatAmount(input.balance)}.`;
  await queueSmsMessage({
    schoolId: input.schoolId,
    recipientPhone,
    purpose: 'fee_receipt',
    dedupeKey: `mpesa-receipt:${input.transactionId}`,
    message: `${school?.name ?? 'School'}: KES ${formatAmount(input.amount)} received. Ref ${input.transactionId}. ${balanceText}`,
  });
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export const mpesaRoutes = new Hono();

mpesaRoutes.post('/validation', async (context) => {
  if (!isValidWebhookToken(context.req.query('token'))) {
    return context.json({ ResultCode: 'C2B00012', ResultDesc: 'Invalid Account Number' }, 401);
  }
  const parsed = c2bSchema.safeParse(await readJson(context.req.raw));
  if (!parsed.success) {
    return context.json({ ResultCode: 'C2B00012', ResultDesc: 'Invalid Account Number' });
  }

  try {
    const resolved = await loadGateway(parsed.data.BusinessShortCode);
    if (!resolved) {
      return context.json({ ResultCode: 'C2B00012', ResultDesc: 'Invalid Account Number' });
    }
    const admissionNumber = admissionReference(
      parsed.data.BillRefNumber,
      resolved.school.slug,
      parsed.data.BusinessShortCode,
    );
    if (!admissionNumber) {
      return context.json({ ResultCode: 'C2B00012', ResultDesc: 'Invalid Account Number' });
    }

    const { data: learner, error } = await getSupabaseAdmin()
      .from('learners')
      .select('id')
      .eq('school_id', resolved.school_id)
      .eq('admission_number', admissionNumber)
      .eq('status', 'active')
      .maybeSingle();
    if (error) throw new Error(`Could not validate admission number: ${error.message}`);
    if (!learner) {
      return context.json({ ResultCode: 'C2B00012', ResultDesc: 'Invalid Account Number' });
    }
    return context.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  } catch (error: unknown) {
    console.error('M-Pesa validation could not complete:', error instanceof Error ? error.message : 'unknown error');
    return context.json({ ResultCode: 1, ResultDesc: 'Validation temporarily unavailable' }, 503);
  }
});

mpesaRoutes.post('/confirmation', async (context) => {
  if (!isValidWebhookToken(context.req.query('token'))) {
    return context.json({ ResultCode: 1, ResultDesc: 'Unauthorized' }, 401);
  }
  const parsed = c2bSchema.safeParse(await readJson(context.req.raw));
  if (!parsed.success) {
    console.warn('Rejected malformed M-Pesa confirmation payload.');
    return context.json({ ResultCode: 1, ResultDesc: 'Invalid confirmation payload' }, 400);
  }

  const transaction = parsed.data;
  const lockToken = randomUUID();
  const lockKey = `mpesa:c2b:${transaction.TransID}`;
  let lockAcquired = false;
  try {
    const lockResult = await getRedis().set(lockKey, lockToken, 'EX', 86400, 'NX');
    if (lockResult !== 'OK') {
      return context.json({ ResultCode: 0, ResultDesc: 'Duplicate confirmation received' });
    }
    lockAcquired = true;

    const resolved = await loadGateway(transaction.BusinessShortCode);
    if (!resolved) {
      throw new Error('No active school is configured for the M-Pesa shortcode.');
    }
    const accountReference = admissionReference(
      transaction.BillRefNumber,
      resolved.school.slug,
      transaction.BusinessShortCode,
    ) ?? transaction.BillRefNumber;
    const payerPhone = transaction.MSISDN
      ? normalizeKenyanPhone(String(transaction.MSISDN))
      : null;
    const payerName = [
      transaction.FirstName,
      transaction.MiddleName,
      transaction.LastName,
    ].filter(Boolean).join(' ').slice(0, 120);
    const { data, error } = await getSupabaseAdmin().rpc('process_mpesa_c2b_payment', {
      p_school_id: resolved.school_id,
      p_trans_id: transaction.TransID,
      p_account_reference: accountReference,
      p_amount: transaction.TransAmount,
      p_payer_phone: payerPhone,
      p_payer_name: payerName || null,
      p_paid_at: parseDarajaTime(transaction.TransTime),
    });
    if (error) throw new Error(`Could not process M-Pesa confirmation: ${error.message}`);
    const result = Array.isArray(data) ? data[0] : null;
    if (result?.reconciled && result.invoice_id) {
      await queueReceipt({
        schoolId: resolved.school_id,
        learnerId: result.learner_id,
        payerPhone,
        transactionId: transaction.TransID,
        amount: transaction.TransAmount,
        balance: result.invoice_balance === null ? null : Number(result.invoice_balance),
      });
    }
    return context.json({ ResultCode: 0, ResultDesc: 'Confirmation accepted' });
  } catch (error: unknown) {
    console.error('M-Pesa confirmation failed:', error instanceof Error ? error.message : 'unknown error');
    return context.json({ ResultCode: 1, ResultDesc: 'Retry confirmation' }, 503);
  } finally {
    if (lockAcquired) {
      await getRedis().eval(releaseLockScript, 1, lockKey, lockToken).catch((error: unknown) => {
        console.error('M-Pesa idempotency lock release failed:', error instanceof Error ? error.message : 'unknown error');
      });
    }
  }
});

mpesaRoutes.post('/stk-callback', async (context) => {
  if (!isValidWebhookToken(context.req.query('token'))) {
    return context.json({ ResultCode: 1, ResultDesc: 'Unauthorized' }, 401);
  }
  const parsed = stkCallbackSchema.safeParse(await readJson(context.req.raw));
  if (!parsed.success) {
    return context.json({ ResultCode: 0, ResultDesc: 'Callback received' });
  }

  const callback = parsed.data.Body.stkCallback;
  const checkoutRequestId = callback.CheckoutRequestID;
  const resultCode = Number(callback.ResultCode);
  const supabase = getSupabaseAdmin();
  let checkoutTarget: 'saas' | 'school' | null;
  try {
    checkoutTarget = await waitForCheckoutTarget(checkoutRequestId, supabase);
  } catch (error: unknown) {
    console.error('STK callback target lookup failed:', error instanceof Error ? error.message : 'unknown error');
    return context.json({ ResultCode: 1, ResultDesc: 'Retry callback' }, 503);
  }
  if (!checkoutTarget) {
    return context.json({ ResultCode: 1, ResultDesc: 'STK request is not yet available' }, 503);
  }

  if (resultCode !== 0) {
    console.warn('Daraja STK callback non-zero result:', { checkoutTarget, checkoutRequestId, resultCode, resultDesc: callback.ResultDesc });
    if (checkoutTarget === 'saas') {
      const { error } = await supabase
        .from('saas_invoices')
        .update({ status: 'void' })
        .eq('checkout_request_id', checkoutRequestId)
        .eq('status', 'unpaid');
      if (error) {
        console.error('Could not mark failed SaaS invoice void:', error.message);
        return context.json({ ResultCode: 1, ResultDesc: 'Retry callback' }, 503);
      }
      return context.json({ ResultCode: 0, ResultDesc: 'Subscription payment was not completed' });
    }
    const { error } = await supabase
      .from('stk_requests')
      .update({
        status: 'failed',
        result_desc: callback.ResultDesc.slice(0, 400),
        updated_at: new Date().toISOString(),
      })
      .eq('checkout_request_id', checkoutRequestId)
      .in('status', ['initiating', 'pending']);
    if (error) {
      console.error('Could not update failed STK request:', error.message);
      return context.json({ ResultCode: 1, ResultDesc: 'Retry callback' }, 503);
    }
    return context.json({ ResultCode: 0, ResultDesc: 'Callback accepted' });
  }

  const itemValue = (name: string): string | null => {
    const item = callback.CallbackMetadata?.Item.find((entry) => entry.Name === name);
    return item?.Value === undefined ? null : String(item.Value);
  };
  const receiptNumber = itemValue('MpesaReceiptNumber');
  const amount = Number(itemValue('Amount'));
  if (!receiptNumber || !Number.isFinite(amount) || amount <= 0) {
    return context.json({ ResultCode: 1, ResultDesc: 'Invalid payment details' }, 400);
  }
  const payerPhone = itemValue('PhoneNumber');
  const normalizedPhone = payerPhone ? normalizeKenyanPhone(payerPhone) : null;
  const paidAt = parseDarajaTime(itemValue('TransactionDate') ?? undefined);

  try {
    if (checkoutTarget === 'saas') {
      const { data, error } = await supabase.rpc('process_saas_stk_payment', {
        p_checkout_request_id: checkoutRequestId,
        p_mpesa_receipt: receiptNumber,
        p_amount_kes: amount,
        p_paid_at: paidAt,
      });
      if (error) throw new Error(`Could not process SaaS subscription payment: ${error.message}`);
      const result = Array.isArray(data) ? data[0] : data;
      if (result !== 'paid' && result !== 'already_paid') {
        throw new Error(`SaaS subscription callback requires review (${String(result)}).`);
      }
      return context.json({ ResultCode: 0, ResultDesc: 'Subscription payment accepted' });
    }

    if (!(await waitForStkRequest(checkoutRequestId, supabase))) {
      return context.json({ ResultCode: 1, ResultDesc: 'STK request is not yet available' }, 503);
    }

    const { data, error } = await supabase.rpc('process_mpesa_stk_payment', {
      p_checkout_request_id: checkoutRequestId,
      p_trans_id: receiptNumber,
      p_amount: amount,
      p_payer_phone: normalizedPhone,
      p_paid_at: paidAt,
      p_result_desc: callback.ResultDesc,
    });
    if (error) throw new Error(`Could not process STK callback: ${error.message}`);
    const result = Array.isArray(data) ? data[0] : null;
    if (result?.school_id && result.learner_id && result.invoice_id) {
      const { data: invoice, error: invoiceError } = await supabase
        .from('fee_invoices')
        .select('balance')
        .eq('school_id', result.school_id)
        .eq('id', result.invoice_id)
        .maybeSingle();
      if (invoiceError) throw new Error(`Could not load paid invoice: ${invoiceError.message}`);
      await queueReceipt({
        schoolId: result.school_id,
        learnerId: result.learner_id,
        payerPhone: normalizedPhone,
        transactionId: receiptNumber,
        amount,
        balance: invoice ? Number(invoice.balance) : null,
      });
    }
    return context.json({ ResultCode: 0, ResultDesc: 'Callback accepted' });
  } catch (error: unknown) {
    console.error('STK callback failed:', error instanceof Error ? error.message : 'unknown error');
    return context.json({ ResultCode: 1, ResultDesc: 'Retry callback' }, 503);
  }
});
