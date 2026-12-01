import { createHash, randomUUID } from 'node:crypto';
import { normalizeKenyanPhone } from '@somaa/shared';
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

  const amount = Number(invoice.balance);
  if (!Number.isSafeInteger(amount) || amount < 1) {
    throw new Error('This invoice has no whole-KES balance available for M-Pesa Express.');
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
      .select('school_id, mpesa_env, mpesa_business_type, mpesa_shortcode, mpesa_passkey, mpesa_consumer_key, mpesa_consumer_secret')
      .eq('school_id', input.schoolId)
      .maybeSingle(),
  ]);
  if (learnerResult.error || gatewayResult.error) {
    throw new Error('Could not load learner or M-Pesa gateway settings.');
  }
  if (!learnerResult.data) throw new Error('The learner for this invoice is unavailable.');
  if (!gatewayResult.data) throw new Error('Configure M-Pesa gateway credentials before sending a payment prompt.');

  const gateway: SchoolGateway = {
    ...gatewayResult.data,
    mpesa_env: gatewayResult.data.mpesa_env === 'production' ? 'production' : 'sandbox',
    mpesa_business_type: gatewayResult.data.mpesa_business_type === 'till' ? 'till' : 'paybill',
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

export async function registerSchoolC2bUrls(schoolId: string): Promise<void> {
  const supabase = getSupabaseAdmin();
  const { data: gateway, error } = await supabase
    .from('school_gateways')
    .select('school_id, mpesa_env, mpesa_business_type, mpesa_shortcode, mpesa_passkey, mpesa_consumer_key, mpesa_consumer_secret')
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
