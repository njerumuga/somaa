export interface SchoolB2cConfig {
  mpesa_env: 'sandbox' | 'production';
  mpesa_shortcode: string | null;
  mpesa_consumer_key: string | null;
  mpesa_consumer_secret: string | null;
}

export interface B2cPayoutResult {
  mode: 'daraja_b2c' | 'manual_recorded';
  accepted: boolean;
  conversationId?: string;
  reference: string;
}

function darajaHost(env: 'sandbox' | 'production'): string {
  return env === 'production'
    ? 'https://api.safaricom.co.ke'
    : 'https://sandbox.safaricom.co.ke';
}

function resolveB2cCallbackUrl(): string | null {
  if (process.env.MPESA_B2C_RESULT_URL?.trim()) {
    return process.env.MPESA_B2C_RESULT_URL.trim();
  }
  const appBase =
    process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, '') ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim()}`
      : '');
  if (!appBase.startsWith('https://')) return null;

  const url = new URL('/api/webhooks/mpesa-b2c', appBase);
  const secret = (
    process.env.MPESA_B2C_WEBHOOK_SECRET ||
    process.env.DARAJA_WEBHOOK_SECRET ||
    ''
  ).trim();
  if (secret) {
    url.searchParams.set('token', secret);
  }
  return url.toString();
}

export function isDarajaB2cConfigured(config: SchoolB2cConfig): boolean {
  return Boolean(
    config.mpesa_shortcode?.trim() &&
      config.mpesa_consumer_key?.trim() &&
      config.mpesa_consumer_secret?.trim() &&
      process.env.MPESA_B2C_INITIATOR_NAME?.trim() &&
      process.env.MPESA_B2C_SECURITY_CREDENTIAL?.trim() &&
      resolveB2cCallbackUrl(),
  );
}

export async function sendMpesaSalaryPayout(
  config: SchoolB2cConfig,
  input: {
    phoneE164: string;
    amount: number;
    remarks: string;
    occasion: string;
  },
): Promise<B2cPayoutResult> {
  const wholeAmount = Math.round(input.amount);
  const fallbackRef = `MPESA-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const resultUrl = resolveB2cCallbackUrl();

  if (!isDarajaB2cConfigured(config) || !resultUrl) {
    return {
      mode: 'manual_recorded',
      accepted: true,
      reference: fallbackRef,
    };
  }

  const consumerKey = config.mpesa_consumer_key!.trim();
  const consumerSecret = config.mpesa_consumer_secret!.trim();
  const shortcode = config.mpesa_shortcode!.trim();
  const initiatorName = process.env.MPESA_B2C_INITIATOR_NAME!.trim();
  const securityCredential = process.env.MPESA_B2C_SECURITY_CREDENTIAL!.trim();
  const timeoutUrl = (process.env.MPESA_B2C_TIMEOUT_URL || resultUrl).trim();
  const host = darajaHost(config.mpesa_env);

  const authHeader = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');
  const tokenRes = await fetch(`${host}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${authHeader}` },
    signal: AbortSignal.timeout(15000),
  });
  const tokenData = (await tokenRes.json().catch(() => ({}))) as { access_token?: string };
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(`Daraja B2C OAuth failed (${tokenRes.status}).`);
  }

  const partyB = input.phoneE164.replace(/^\+/, '');
  const b2cRes = await fetch(`${host}/mpesa/b2c/v1/paymentrequest`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      InitiatorName: initiatorName,
      SecurityCredential: securityCredential,
      CommandID: 'SalaryPayment',
      Amount: wholeAmount,
      PartyA: shortcode,
      PartyB: partyB,
      Remarks: input.remarks.slice(0, 100),
      QueueTimeOutURL: timeoutUrl,
      ResultURL: resultUrl,
      Occasion: input.occasion.slice(0, 100),
    }),
    signal: AbortSignal.timeout(20000),
  });

  const b2cData = (await b2cRes.json().catch(() => ({}))) as {
    ResponseCode?: string;
    ConversationID?: string;
    OriginatorConversationID?: string;
    errorMessage?: string;
    ResponseDescription?: string;
  };

  if (!b2cRes.ok || String(b2cData.ResponseCode) !== '0') {
    throw new Error(
      b2cData.errorMessage ||
        b2cData.ResponseDescription ||
        `Daraja B2C payout failed (${b2cRes.status}).`,
    );
  }

  return {
    mode: 'daraja_b2c',
    accepted: true,
    conversationId: b2cData.ConversationID,
    reference: b2cData.ConversationID || b2cData.OriginatorConversationID || fallbackRef,
  };
}
