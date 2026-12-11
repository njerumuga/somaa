import { createHash } from 'node:crypto';
import type Redis from 'ioredis';

export interface SchoolGateway {
  school_id: string;
  mpesa_env: 'sandbox' | 'production';
  mpesa_business_type: 'paybill' | 'till';
  mpesa_shortcode: string | null;
  mpesa_store_number?: string | null;
  mpesa_passkey: string | null;
  mpesa_consumer_key: string | null;
  mpesa_consumer_secret: string | null;
}

interface DarajaTokenResponse {
  access_token: string;
  expires_in?: string;
}

interface DarajaStkResponse {
  ResponseCode: string;
  ResponseDescription: string;
  CustomerMessage?: string;
  CheckoutRequestID: string;
  MerchantRequestID: string;
}

function darajaHost(environment: SchoolGateway['mpesa_env']): string {
  return environment === 'production'
    ? 'https://api.safaricom.co.ke'
    : 'https://sandbox.safaricom.co.ke';
}

function requireGatewayValue(value: string | null, field: string): string {
  if (!value?.trim()) throw new Error(`Configure the school's ${field} in Gateway Settings.`);
  return value.trim();
}

function parseJsonRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Daraja returned an invalid response.');
  }
  return value as Record<string, unknown>;
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const raw = await response.text();
  if (!raw.trim()) {
    throw new Error(`Daraja returned an empty response (HTTP ${response.status}).`);
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    const snippet = raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
    throw new Error(`Daraja returned HTTP ${response.status}: ${snippet || "non-JSON response"}`);
  }
  return parseJsonRecord(body);
}

export async function getDarajaAccessToken(
  gateway: SchoolGateway,
  redis: Redis,
): Promise<string> {
  const consumerKey = requireGatewayValue(gateway.mpesa_consumer_key, 'M-Pesa consumer key');
  const consumerSecret = requireGatewayValue(gateway.mpesa_consumer_secret, 'M-Pesa consumer secret');
  const keyFingerprint = createHash('sha256').update(consumerKey).digest('hex').slice(0, 16);
  const cacheKey = `daraja:oauth:${gateway.school_id}:${gateway.mpesa_env}:${keyFingerprint}`;
  const cachedToken = await redis.get(cacheKey);
  if (cachedToken) return cachedToken;

  const credentials = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');
  const response = await fetch(
    `${darajaHost(gateway.mpesa_env)}/oauth/v1/generate?grant_type=client_credentials`,
    {
      headers: { Authorization: `Basic ${credentials}` },
      signal: AbortSignal.timeout(15000),
    },
  );
  const result = await readJson(response);
  if (!response.ok || typeof result.access_token !== 'string' || !result.access_token) {
    throw new Error(`Daraja OAuth request failed with status ${response.status}.`);
  }

  await redis.setex(cacheKey, 3500, result.access_token);
  return result.access_token;
}

export async function initiateDarajaStkPush(
  gateway: SchoolGateway,
  redis: Redis,
  input: {
    admissionNumber?: string;
    accountReference?: string;
    transactionDescription?: string;
    phoneE164: string;
    amount: number;
  },
): Promise<DarajaStkResponse> {
  const shortcode = requireGatewayValue(gateway.mpesa_shortcode, 'M-Pesa shortcode');
  const headOfficeShortcode = gateway.mpesa_business_type === 'till' && gateway.mpesa_store_number?.trim() ? gateway.mpesa_store_number.trim() : shortcode;
  const passkey = requireGatewayValue(gateway.mpesa_passkey, 'M-Pesa passkey');
  const callbackBaseUrl = process.env.WORKER_PUBLIC_URL?.replace(/\/+$/, '');
  const webhookSecret = process.env.DARAJA_WEBHOOK_SECRET;
  if (!callbackBaseUrl || !callbackBaseUrl.startsWith('https://') || !webhookSecret) {
    throw new Error('Configure an HTTPS WORKER_PUBLIC_URL and DARAJA_WEBHOOK_SECRET before sending STK prompts.');
  }
  if (!Number.isSafeInteger(input.amount) || input.amount < 1) {
    throw new Error('M-Pesa Express requires a whole-number KES amount.');
  }
  const phoneNumber = input.phoneE164.replace(/^\+/, '');
  if (!/^254[17]\d{8}$/.test(phoneNumber)) {
    throw new Error('Use a valid Kenyan mobile number.');
  }
  const accountReference = input.accountReference ?? input.admissionNumber;
  if (!accountReference || accountReference.length > 12) {
    throw new Error('M-Pesa AccountReference must contain between 1 and 12 characters.');
  }
  const transactionDescription = input.transactionDescription ?? 'School fee';
  if (transactionDescription.length > 13) {
    throw new Error('M-Pesa TransactionDesc must contain no more than 13 characters.');
  }

  const timestamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const password = Buffer.from(`${headOfficeShortcode}${passkey}${timestamp}`).toString('base64');
  const accessToken = await getDarajaAccessToken(gateway, redis);
  const callbackUrl = new URL('/webhooks/mpesa/stk-callback', callbackBaseUrl);
  callbackUrl.searchParams.set('token', webhookSecret);
  const response = await fetch(
    `${darajaHost(gateway.mpesa_env)}/mpesa/stkpush/v1/processrequest`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        BusinessShortCode: headOfficeShortcode,
        Password: password,
        Timestamp: timestamp,
        TransactionType:
          gateway.mpesa_business_type === 'till'
            ? 'CustomerBuyGoodsOnline'
            : 'CustomerPayBillOnline',
        Amount: input.amount,
        PartyA: phoneNumber,
        PartyB: shortcode,
        PhoneNumber: phoneNumber,
        CallBackURL: callbackUrl.toString(),
        AccountReference: accountReference,
        TransactionDesc: transactionDescription,
      }),
      signal: AbortSignal.timeout(20000),
    },
  );
  const result = await readJson(response);
  if (
    !response.ok ||
    String(result.ResponseCode) !== '0' ||
    typeof result.CheckoutRequestID !== 'string' ||
    typeof result.MerchantRequestID !== 'string'
  ) {
    const message =
      typeof result.errorMessage === 'string'
        ? result.errorMessage
        : typeof result.ResponseDescription === 'string'
          ? result.ResponseDescription
          : `Daraja STK request failed with status ${response.status}.`;
    throw new Error(message);
  }

  return {
    ResponseCode: String(result.ResponseCode),
    ResponseDescription:
      typeof result.ResponseDescription === 'string' ? result.ResponseDescription : 'Accepted',
    CustomerMessage:
      typeof result.CustomerMessage === 'string' ? result.CustomerMessage : undefined,
    CheckoutRequestID: result.CheckoutRequestID,
    MerchantRequestID: result.MerchantRequestID,
  };
}

export async function registerDarajaC2bUrls(
  gateway: SchoolGateway,
  redis: Redis,
): Promise<void> {
  const shortcode = requireGatewayValue(gateway.mpesa_shortcode, 'M-Pesa shortcode');
  if (gateway.mpesa_business_type !== 'paybill') {
    throw new Error('C2B validation URL registration is available for Paybill accounts.');
  }
  const baseUrl = process.env.WORKER_PUBLIC_URL?.replace(/\/+$/, '');
  const webhookSecret = process.env.DARAJA_WEBHOOK_SECRET;
  if (!baseUrl || !baseUrl.startsWith('https://') || !webhookSecret) {
    throw new Error('Configure an HTTPS WORKER_PUBLIC_URL and DARAJA_WEBHOOK_SECRET before registering URLs.');
  }

  const validationUrl = new URL('/webhooks/mpesa/validation', baseUrl);
  const confirmationUrl = new URL('/webhooks/mpesa/confirmation', baseUrl);
  validationUrl.searchParams.set('token', webhookSecret);
  confirmationUrl.searchParams.set('token', webhookSecret);

  const accessToken = await getDarajaAccessToken(gateway, redis);
  const response = await fetch(
    `${darajaHost(gateway.mpesa_env)}/mpesa/c2b/v1/registerurl`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ShortCode: shortcode,
        ResponseType: 'Completed',
        ConfirmationURL: confirmationUrl.toString(),
        ValidationURL: validationUrl.toString(),
      }),
      signal: AbortSignal.timeout(20000),
    },
  );
  const result = await readJson(response);
  if (!response.ok || String(result.ResponseCode) !== '0') {
    throw new Error(`Daraja URL registration failed with status ${response.status}.`);
  }
}
