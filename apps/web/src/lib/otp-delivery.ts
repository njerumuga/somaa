import { requestWorker, workerError } from './worker-client';

export interface OtpDeliveryInput {
  schoolId: string;
  phone: string; // E.164 e.g. +254794300160
  purpose: 'transport_access' | 'gate_pickup';
  dedupeKey: string;
  message: string;
  otp: string;
}

export interface OtpDeliveryResult {
  delivered: boolean;
  channel: 'whatsapp' | 'sms' | 'preview';
}

async function tryWhatsAppCloudOtp(input: OtpDeliveryInput): Promise<boolean> {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!accessToken || !phoneNumberId) return false;

  const templateName = process.env.WHATSAPP_OTP_TEMPLATE_NAME?.trim() || 'somaa_otp';
  const languageCode = process.env.WHATSAPP_OTP_TEMPLATE_LANG?.trim() || 'en';
  const toDigits = input.phone.replace(/^\+/, '');

  const payload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: toDigits,
    type: 'template',
    template: {
      name: templateName,
      language: { code: languageCode },
      components: [
        {
          type: 'body',
          parameters: [{ type: 'text', text: input.otp }],
        },
        {
          type: 'button',
          sub_type: 'url',
          index: '0',
          parameters: [{ type: 'text', text: input.otp }],
        },
      ],
    },
  };

  try {
    const response = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      },
    );
    const data = await response.json().catch(() => null);
    if (response.ok && Array.isArray(data?.messages) && data.messages[0]?.id) {
      return true;
    }
    console.warn(
      `[OTP WhatsApp fallback] ${data?.error?.message ?? `HTTP ${response.status}`}`,
    );
  } catch (err: unknown) {
    console.warn(
      `[OTP WhatsApp fallback] ${err instanceof Error ? err.message : 'WhatsApp request failed'}`,
    );
  }
  return false;
}

async function tryAfricasTalkingDirectSms(input: OtpDeliveryInput): Promise<boolean> {
  const atApiKey = process.env.AT_API_KEY?.trim();
  const atUsername = process.env.AT_USERNAME?.trim();
  const atSenderId = process.env.AT_SENDER_ID?.trim();
  if (!atApiKey || !atUsername) return false;

  const endpoint =
    atUsername === 'sandbox'
      ? 'https://api.sandbox.africastalking.com/version1/messaging'
      : 'https://api.africastalking.com/version1/messaging';

  const params = new URLSearchParams({
    username: atUsername,
    to: input.phone,
    message: input.message,
  });
  if (atSenderId) params.set('from', atSenderId);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        apiKey: atApiKey,
      },
      body: params.toString(),
      signal: AbortSignal.timeout(15000),
    });

    const data = await response.json().catch(() => null);
    const recipientStatus = data?.SMSMessageData?.Recipients?.[0]?.status;
    if (response.ok && (!recipientStatus || ['Success', 'Sent', 'Queued'].includes(recipientStatus))) {
      return true;
    }
    console.warn(
      `[OTP AT SMS fallback] ${data?.SMSMessageData?.Message ?? recipientStatus ?? `HTTP ${response.status}`}`,
    );
  } catch (err: unknown) {
    console.warn(
      `[OTP AT SMS fallback] ${err instanceof Error ? err.message : 'AT request failed'}`,
    );
  }
  return false;
}

export async function deliverOneTimeCode(input: OtpDeliveryInput): Promise<OtpDeliveryResult> {
  if (await tryWhatsAppCloudOtp(input)) {
    return { delivered: true, channel: 'whatsapp' };
  }

  if (await tryAfricasTalkingDirectSms(input)) {
    return { delivered: true, channel: 'sms' };
  }

  const hasWorker = Boolean(
    process.env.WORKER_INTERNAL_URL?.trim() && process.env.WORKER_INTERNAL_TOKEN?.trim(),
  );
  if (hasWorker) {
    try {
      const result = await requestWorker('/internal/sms/one-time', {
        schoolId: input.schoolId,
        recipientPhone: input.phone,
        purpose: input.purpose,
        dedupeKey: input.dedupeKey,
        message: input.message,
      });
      if (result.ok) return { delivered: true, channel: 'sms' };
      console.warn(`[OTP worker fallback] ${workerError(result.body)}`);
    } catch (err: unknown) {
      console.warn(`[OTP worker fallback] ${err instanceof Error ? err.message : 'worker unreachable'}`);
    }
  }

  console.info(`[OTP preview fallback] ${input.purpose} for ${input.phone}: ${input.otp}`);
  return { delivered: false, channel: 'preview' };
}
