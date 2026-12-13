import { createHash, randomUUID } from 'node:crypto';
import {
  canAccessFeature,
  getEffectiveSubscriptionStatus,
  normalizeKenyanPhone,
} from '@somaa/shared';
import { getRedis, getSupabaseAdmin } from '../lib/runtime';
import {
  initiateDarajaStkPush,
  registerDarajaC2bUrls,
  type SchoolGateway,
} from './daraja';

export async function initiateSchoolStkPush(input: {
  schoolId: string;
  invoiceId: string;
  phone: string;
  amount?: number;
  requestIp: string;
}) {
  const phoneE164 = normalizeKenyanPhone(input.phone);
  if (!phoneE164) throw new Error('Enter a valid Kenyan mobile number.');

  const redis = getRedis();
  const rateKey = `stk:public:${input.requestIp}:${input.schoolId}`;
  const attempts = await redis.incr(rateKey);
  if (attempts === 1) await redis.expire(rateKey, 900);
  if (attempts > 5) throw new Error('Too many payment prompts. Please wait and try again.');

  const supabase = getSupabaseAdmin();
  const { data: invoice, error: invoiceError } = await supabase
    .from('fee_invoices')
    .select('id, school_id, learner_id, balance')
    .eq('school_id', input.schoolId)
    .eq('id', input.invoiceId)
    .maybeSingle();
  if (invoiceError) throw new Error(`Could not validate invoice: ${invoiceError.message}`);
  if (!invoice) throw new Error('The selected invoice is unavailable.');

  const { data: school, error: schoolError } = await supabase
    .from('schools')
    .select('is_active, subscription_tier, subscription_status, trial_ends_at')
    .eq('id', input.schoolId)
    .maybeSingle();
  if (schoolError) throw new Error(`Could not verify the school subscription: ${schoolError.message}`);
  if (
    !school?.is_active
    || !canAccessFeature(
      school.subscription_tier,
      getEffectiveSubscriptionStatus(school.subscription_status, school.trial_ends_at),
      'mpesa_reconciliation',
    )
  ) {
    throw new Error('M-Pesa fee payment prompts require an active Growth or Enterprise subscription.');
  }

  const balance = Math.floor(Number(invoice.balance));
  const amount = input.amount !== undefined ? Math.floor(Number(input.amount)) : balance;
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 250000) {
    throw new Error('Enter a whole-KES amount of at least Ksh 1.');
  }

  const [learnerResult, gatewayResult] = await Promise.all([
    supabase
      .from('learners')
      .select('id, admission_number')
      .eq('school_id', input.schoolId)
      .eq('id', invoice.learner_id)
      .eq('status', 'active')
      .maybeSingle(),
    supabase
      .from('school_gateways')
      .select('school_id, mpesa_collection_mode, mpesa_env, mpesa_business_type, mpesa_shortcode, mpesa_store_number, mpesa_passkey, mpesa_consumer_key, mpesa_consumer_secret')
      .eq('school_id', input.schoolId)
      .maybeSingle(),
  ]);
  if (learnerResult.error || gatewayResult.error) {
    throw new Error('Could not load learner or M-Pesa gateway settings.');
  }
  if (!learnerResult.data) throw new Error('The learner for this invoice is unavailable.');
  if (gatewayResult.data?.mpesa_collection_mode === 'bank_instructions') {
    throw new Error('This school collects fees via bank Paybill/deposit instructions rather than STK push.');
  }
  const hasCustomGateway = Boolean(
    gatewayResult.data?.mpesa_shortcode &&
    gatewayResult.data?.mpesa_passkey &&
    gatewayResult.data?.mpesa_consumer_key &&
    gatewayResult.data?.mpesa_consumer_secret
  );
  const useManagedMaster = !hasCustomGateway && (!gatewayResult.data || gatewayResult.data.mpesa_collection_mode === 'managed');
  if (!hasCustomGateway && !useManagedMaster) {
    throw new Error('Configure M-Pesa gateway credentials before sending a payment prompt.');
  }
  const masterEnv = process.env.DARAJA_ENV === 'production' ? 'production' : 'sandbox';
  const hasMasterTill = Boolean(process.env.DARAJA_TILL_NUMBER?.trim()) || process.env.DARAJA_BUSINESS_TYPE === 'till' || process.env.DARAJA_TRANSACTION_TYPE === 'CustomerBuyGoodsOnline';
  const masterBizType = hasMasterTill ? 'till' : 'paybill';
  const masterTillOrPaybill = (process.env.DARAJA_TILL_NUMBER?.trim() || process.env.DARAJA_SHORTCODE?.trim()) ?? null;
  const masterStore = process.env.DARAJA_STORE_NUMBER?.trim() || (process.env.DARAJA_TILL_NUMBER?.trim() ? process.env.DARAJA_SHORTCODE?.trim() : null) || null;
  const gateway: SchoolGateway = hasCustomGateway && gatewayResult.data
    ? {
        ...gatewayResult.data,
        mpesa_env: gatewayResult.data.mpesa_env === 'production' ? 'production' : 'sandbox',
        mpesa_business_type: gatewayResult.data.mpesa_business_type === 'till' ? 'till' : 'paybill',
      }
    : {
        school_id: input.schoolId,
        mpesa_env: masterEnv,
        mpesa_business_type: masterBizType,
        mpesa_shortcode: masterTillOrPaybill,
        mpesa_store_number: masterStore,
        mpesa_passkey: process.env.DARAJA_PASSKEY ?? null,
        mpesa_consumer_key: process.env.DARAJA_CONSUMER_KEY ?? null,
        mpesa_consumer_secret: process.env.DARAJA_CONSUMER_SECRET ?? null,
      };
  const phoneHash = createHash('sha256').update(phoneE164).digest('hex');
  const cooldownKey = `stk:cooldown:${input.schoolId}:${invoice.id}:${phoneHash}`;
  const cooldownToken = randomUUID();
  const cooldown = await redis.set(cooldownKey, cooldownToken, 'EX', 60, 'NX');
  if (cooldown !== 'OK') {
    throw new Error('A payment prompt was just sent to this number. Please wait before retrying.');
  }

  let requestId: string | null = null;
  let darajaAccepted = false;
  let keepCooldown = false;
  try {
    const { data: request, error: insertError } = await supabase
      .from('stk_requests')
      .insert({
        school_id: input.schoolId,
        learner_id: learnerResult.data.id,
        invoice_id: invoice.id,
        phone_e164: phoneE164,
        amount,
        status: 'initiating',
      })
      .select('id')
      .single();
    if (insertError || !request) {
      throw new Error(`Could not create M-Pesa request: ${insertError?.message ?? 'unknown error'}`);
    }
    requestId = request.id;

    const darajaResponse = await initiateDarajaStkPush(gateway, redis, {
      admissionNumber: learnerResult.data.admission_number,
      phoneE164,
      amount,
    });
    darajaAccepted = true;
    const { error: updateError } = await supabase
      .from('stk_requests')
      .update({
        checkout_request_id: darajaResponse.CheckoutRequestID,
        merchant_request_id: darajaResponse.MerchantRequestID,
        status: 'pending',
        result_desc: darajaResponse.ResponseDescription,
        updated_at: new Date().toISOString(),
      })
      .eq('id', request.id)
      .eq('status', 'initiating');
    if (updateError) {
      throw new Error(`M-Pesa accepted the prompt but request state could not be saved: ${updateError.message}`);
    }

    keepCooldown = true;
    return {
      requestId,
      checkoutRequestId: darajaResponse.CheckoutRequestID,
      amount,
      status: 'pending',
      message: darajaResponse.CustomerMessage ?? darajaResponse.ResponseDescription,
    };
  } catch (error: unknown) {
    if (requestId && !darajaAccepted) {
      const description = error instanceof Error ? error.message.slice(0, 400) : 'M-Pesa request failed.';
      const { error: updateError } = await supabase
        .from('stk_requests')
        .update({
          status: 'failed',
          result_desc: description,
          updated_at: new Date().toISOString(),
        })
        .eq('id', requestId)
        .eq('status', 'initiating');
      if (updateError) {
        throw new AggregateError(
          [error, new Error(updateError.message)],
          'M-Pesa request failed and its status could not be updated.',
        );
      }
    }
    if (darajaAccepted) keepCooldown = true;
    throw error;
  } finally {
    if (!keepCooldown) {
      const releaseScript = `
        if redis.call("get", KEYS[1]) == ARGV[1] then
          return redis.call("del", KEYS[1])
        end
        return 0
      `;
      await redis.eval(releaseScript, 1, cooldownKey, cooldownToken);
    }
  }
}

export async function initiateSomaaSubscriptionStkPush(input: {
  schoolId: string;
  invoiceId: string;
  phone: string;
}) {
  const phoneE164 = normalizeKenyanPhone(input.phone);
  if (!phoneE164) throw new Error('Enter a valid Kenyan mobile number.');

  const redis = getRedis();
  const lockKey = `saas:stk:${input.schoolId}`;
  const lockToken = randomUUID();
  const lock = await redis.set(lockKey, lockToken, 'EX', 90, 'NX');
  if (lock !== 'OK') throw new Error('A subscription payment prompt is already being sent.');

  try {
    const supabase = getSupabaseAdmin();
    const { data: pendingInvoice, error: pendingInvoiceError } = await supabase
      .from('saas_invoices')
      .select('invoice_number')
      .eq('school_id', input.schoolId)
      .eq('status', 'unpaid')
      .not('checkout_request_id', 'is', null)
      .limit(1)
      .maybeSingle();
    if (pendingInvoiceError) {
      throw new Error(`Could not check for pending Somaa payment: ${pendingInvoiceError.message}`);
    }
    if (pendingInvoice) throw new Error('A subscription payment prompt is already awaiting confirmation.');

    const { data: invoice, error: invoiceError } = await supabase
      .from('saas_invoices')
      .select('id, school_id, invoice_number, amount_kes, status, checkout_request_id')
      .eq('school_id', input.schoolId)
      .eq('id', input.invoiceId)
      .maybeSingle();
    if (invoiceError) throw new Error(`Could not load Somaa invoice: ${invoiceError.message}`);
    if (!invoice || invoice.status !== 'unpaid') throw new Error('This subscription invoice is not payable.');
    if (invoice.checkout_request_id) {
      throw new Error('A payment prompt is already pending for this invoice.');
    }

    const environment = process.env.DARAJA_ENV;
    if (environment !== 'sandbox' && environment !== 'production') {
      throw new Error('DARAJA_ENV must be set to sandbox or production.');
    }
    const txType = process.env.DARAJA_TRANSACTION_TYPE?.trim();
    const tillNumber = process.env.DARAJA_TILL_NUMBER?.trim() || null;
    const rawBusinessType =
      process.env.DARAJA_BUSINESS_TYPE?.trim() ||
      (txType === 'CustomerBuyGoodsOnline' || tillNumber ? 'till' : 'paybill');
    if (rawBusinessType !== 'paybill' && rawBusinessType !== 'till') {
      throw new Error('DARAJA_BUSINESS_TYPE must be paybill or till.');
    }
    const storeOrShortcode = process.env.DARAJA_SHORTCODE?.trim() ?? null;
    const masterGateway: SchoolGateway = {
      school_id: 'somaa-platform',
      mpesa_env: environment,
      mpesa_business_type: rawBusinessType,
      mpesa_shortcode: rawBusinessType === 'till' && tillNumber ? tillNumber : storeOrShortcode,
      mpesa_store_number: rawBusinessType === 'till' && tillNumber ? storeOrShortcode : null,
      mpesa_passkey: process.env.DARAJA_PASSKEY ?? null,
      mpesa_consumer_key: process.env.DARAJA_CONSUMER_KEY ?? null,
      mpesa_consumer_secret: process.env.DARAJA_CONSUMER_SECRET ?? null,
    };
    const amount = Number(invoice.amount_kes);
    if (!Number.isSafeInteger(amount) || amount < 1) {
      throw new Error('The subscription invoice must have a positive whole-KES amount.');
    }

    const darajaResponse = await initiateDarajaStkPush(masterGateway, redis, {
      accountReference: `S${invoice.id.replace(/-/g, '').slice(0, 11)}`,
      transactionDescription: 'Somaa sub',
      phoneE164,
      amount,
    });
    const { data: updated, error: updateError } = await supabase
      .from('saas_invoices')
      .update({ checkout_request_id: darajaResponse.CheckoutRequestID })
      .eq('school_id', input.schoolId)
      .eq('id', invoice.id)
      .eq('status', 'unpaid')
      .is('checkout_request_id', null)
      .select('id')
      .maybeSingle();
    if (updateError || !updated) {
      throw new Error(`Daraja accepted the prompt but the invoice state could not be saved: ${updateError?.message ?? 'invoice changed'}`);
    }

    return {
      checkoutRequestId: darajaResponse.CheckoutRequestID,
      amount,
      message: darajaResponse.CustomerMessage ?? darajaResponse.ResponseDescription,
    };
  } finally {
    await redis.eval(
      'if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) else return 0 end',
      1,
      lockKey,
      lockToken,
    );
  }
}

export async function registerSchoolC2bUrls(schoolId: string): Promise<void> {
  const supabase = getSupabaseAdmin();
  const { data: gateway, error } = await supabase
    .from('school_gateways')
    .select('school_id, mpesa_env, mpesa_business_type, mpesa_shortcode, mpesa_store_number, mpesa_passkey, mpesa_consumer_key, mpesa_consumer_secret')
    .eq('school_id', schoolId)
    .maybeSingle();
  if (error) throw new Error(`Could not load gateway settings: ${error.message}`);
  if (!gateway) throw new Error('Configure M-Pesa credentials before registering callback URLs.');

  const typedGateway: SchoolGateway = {
    ...gateway,
    mpesa_env: gateway.mpesa_env === 'production' ? 'production' : 'sandbox',
    mpesa_business_type: gateway.mpesa_business_type === 'till' ? 'till' : 'paybill',
  };
  await registerDarajaC2bUrls(typedGateway, getRedis());
}
