import { randomUUID } from 'node:crypto';
import { getRedis, getSmsQueue, getSupabaseAdmin } from '../lib/runtime';
import { normalizeKenyanPhone } from '@somaa/shared';

export interface SmsMessage {
  schoolId: string;
  recipientPhone: string;
  message: string;
  purpose: string;
  dedupeKey: string;
}

interface SmsJobData {
  logId: string;
}

function requireAtValue(value: string | null, field: string): string {
  if (!value?.trim()) throw new Error(`Configure the school's Africa's Talking ${field}.`);
  return value.trim();
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 400) : 'SMS delivery failed.';
}

async function sendToProvider(input: {
  schoolId: string;
  phone: string;
  message: string;
}): Promise<string | null> {
  const supabase = getSupabaseAdmin();
  const { data: gateway, error: gatewayError } = await supabase
    .from('school_gateways')
    .select('at_username, at_api_key, at_sender_id')
    .eq('school_id', input.schoolId)
    .maybeSingle();
  if (gatewayError) throw new Error(`Could not load SMS gateway: ${gatewayError.message}`);
  if (!gateway) throw new Error('Configure Africa’s Talking credentials in Gateway Settings.');

  const username = requireAtValue(gateway.at_username, 'username');
  const apiKey = requireAtValue(gateway.at_api_key, 'API key');
  const recipient = normalizeKenyanPhone(input.phone);
  if (!recipient) throw new Error('The saved SMS recipient phone number is invalid.');

  const body = new URLSearchParams({
    username,
    to: recipient,
    message: input.message,
  });
  if (gateway.at_sender_id?.trim()) body.set('from', gateway.at_sender_id.trim());

  const response = await fetch('https://api.africastalking.com/version1/messaging', {
    method: 'POST',
    headers: {
      apiKey,
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`Africa’s Talking returned HTTP ${response.status}.`);

  const result: unknown = await response.json();
  if (typeof result !== 'object' || result === null || Array.isArray(result)) {
    throw new Error('Africa’s Talking returned an invalid response.');
  }
  const smsData = (result as Record<string, unknown>).SMSMessageData;
  if (typeof smsData !== 'object' || smsData === null || Array.isArray(smsData)) {
    throw new Error('Africa’s Talking response did not contain delivery details.');
  }
  const recipients = (smsData as Record<string, unknown>).Recipients;
  if (!Array.isArray(recipients) || recipients.length === 0) {
    throw new Error('Africa’s Talking did not accept the SMS recipient.');
  }
  const firstRecipient = recipients[0];
  if (typeof firstRecipient !== 'object' || firstRecipient === null || Array.isArray(firstRecipient)) {
    throw new Error('Africa’s Talking returned invalid recipient details.');
  }
  const recipientResult = firstRecipient as Record<string, unknown>;
  if (recipientResult.status !== 'Success') {
    throw new Error('Africa’s Talking did not accept the SMS recipient.');
  }
  return typeof recipientResult.messageId === 'string' ? recipientResult.messageId : null;
}

export async function sendOneTimeSms(input: SmsMessage): Promise<string> {
  const phone = normalizeKenyanPhone(input.recipientPhone);
  if (!phone) throw new Error('SMS recipient must be a valid Kenyan mobile number.');
  if (!input.message.trim() || input.message.length > 1600) {
    throw new Error('SMS messages must contain between 1 and 1600 characters.');
  }
  if (!input.dedupeKey.trim()) throw new Error('An SMS idempotency key is required.');

  const redis = getRedis();
  const lockKey = `sms:one-time:${input.dedupeKey}`;
  const lockToken = randomUUID();
  const acquired = await redis.set(lockKey, lockToken, 'EX', 45, 'NX');
  if (!acquired) {
    const { data: existing, error } = await getSupabaseAdmin()
      .from('sms_logs')
      .select('id')
      .eq('school_id', input.schoolId)
      .eq('dedupe_key', input.dedupeKey)
      .maybeSingle();
    if (error) throw new Error(`Could not check one-time SMS status: ${error.message}`);
    if (!existing) throw new Error('A matching one-time SMS request is already being processed.');
    return existing.id;
  }

  const supabase = getSupabaseAdmin();
  let logId: string | null = null;
  try {
    const { data: inserted, error: insertError } = await supabase
      .from('sms_logs')
      .upsert({
        school_id: input.schoolId,
        recipient_phone: phone,
        message_body: '[REDACTED ONE-TIME SMS]',
        purpose: input.purpose,
        dedupe_key: input.dedupeKey,
        status: 'queued',
        updated_at: new Date().toISOString(),
      }, { onConflict: 'dedupe_key', ignoreDuplicates: true })
      .select('id, status')
      .maybeSingle();
    if (insertError) throw new Error(`Could not create one-time SMS log: ${insertError.message}`);
    const logResult = inserted
      ? { data: inserted, error: null }
      : await supabase
          .from('sms_logs')
          .select('id, status')
          .eq('school_id', input.schoolId)
          .eq('dedupe_key', input.dedupeKey)
          .maybeSingle();
    if (logResult.error || !logResult.data) {
      throw new Error(`Could not load one-time SMS log: ${logResult.error?.message ?? 'not found'}`);
    }
    const currentLogId = logResult.data.id;
    logId = currentLogId;
    if (logResult.data.status === 'sent') return currentLogId;

    const providerMessageId = await sendToProvider({
      schoolId: input.schoolId,
      phone,
      message: input.message,
    });
    const { error: updateError } = await supabase
      .from('sms_logs')
      .update({
        status: 'sent',
        provider_message_id: providerMessageId,
        error_message: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', currentLogId);
    if (updateError) throw new Error(`SMS was sent but its delivery log could not be updated: ${updateError.message}`);
    return currentLogId;
  } catch (error: unknown) {
    if (logId) {
      const { error: updateError } = await supabase
        .from('sms_logs')
        .update({
          status: 'failed',
          error_message: errorText(error),
          updated_at: new Date().toISOString(),
        })
        .eq('id', logId);
      if (updateError) {
        throw new AggregateError(
          [error, new Error(updateError.message)],
          'One-time SMS delivery failed and its status could not be saved.',
        );
      }
    }
    throw error;
  } finally {
    await redis.eval(
      "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
      1,
      lockKey,
      lockToken,
    );
  }
}

async function markOverdueLoanNotified(schoolId: string, purpose: string, dedupeKey: string | null) {
  if (purpose !== 'library_overdue_reminder' || !dedupeKey?.startsWith('library-overdue:')) return;
  const { error } = await getSupabaseAdmin()
    .from('library_loans')
    .update({ overdue_sms_sent: true })
    .eq('school_id', schoolId)
    .eq('id', dedupeKey.slice('library-overdue:'.length))
    .eq('overdue_sms_sent', false);
  if (error) throw new Error(`SMS was sent but overdue loan status could not be updated: ${error.message}`);
}

export async function queueSmsMessage(input: SmsMessage): Promise<string> {
  const phone = normalizeKenyanPhone(input.recipientPhone);
  if (!phone) throw new Error('SMS recipient must be a valid Kenyan mobile number.');
  if (!input.message.trim() || input.message.length > 1600) {
    throw new Error('SMS messages must contain between 1 and 1600 characters.');
  }
  if (!input.dedupeKey.trim()) throw new Error('An SMS idempotency key is required.');

  const supabase = getSupabaseAdmin();
  const { data: inserted, error: insertError } = await supabase
    .from('sms_logs')
    .upsert(
      {
        school_id: input.schoolId,
        recipient_phone: phone,
        message_body: input.message,
        purpose: input.purpose,
        dedupe_key: input.dedupeKey,
        status: 'queued',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'dedupe_key', ignoreDuplicates: true },
    )
    .select('id, status')
    .maybeSingle();

  if (insertError) throw new Error(`Could not create SMS delivery log: ${insertError.message}`);

  const logResult = inserted
    ? { data: inserted, error: null }
    : await supabase
        .from('sms_logs')
        .select('id, status')
        .eq('school_id', input.schoolId)
        .eq('dedupe_key', input.dedupeKey)
        .maybeSingle();
  if (logResult.error) throw new Error(`Could not load SMS delivery log: ${logResult.error.message}`);
  if (!logResult.data) throw new Error('SMS delivery log was not created.');
  if (logResult.data.status === 'sent') {
    await markOverdueLoanNotified(input.schoolId, input.purpose, input.dedupeKey);
    return logResult.data.id;
  }

  const queue = getSmsQueue();
  const jobId = `sms-${logResult.data.id}`;
  const existingJob = await queue.getJob(jobId);
  if (existingJob) {
    if ((await existingJob.getState()) === 'failed') {
      await existingJob.retry('failed');
    }
    return logResult.data.id;
  }

  try {
    await queue.add('send-sms', { logId: logResult.data.id } satisfies SmsJobData, { jobId });
  } catch (error: unknown) {
    const { error: updateError } = await supabase
      .from('sms_logs')
      .update({ status: 'failed', error_message: errorText(error), updated_at: new Date().toISOString() })
      .eq('id', logResult.data.id);
    if (updateError) {
      throw new AggregateError(
        [error, new Error(updateError.message)],
        'Could not enqueue SMS or update its delivery log.',
      );
    }
    throw error;
  }

  return logResult.data.id;
}

export async function sendSmsLog(job: SmsJobData): Promise<void> {
  const supabase = getSupabaseAdmin();
  const { data: log, error: logError } = await supabase
    .from('sms_logs')
    .select('id, school_id, recipient_phone, message_body, purpose, dedupe_key, status')
    .eq('id', job.logId)
    .single();
  if (logError || !log) {
    throw new Error(`Could not load SMS log ${job.logId}: ${logError?.message ?? 'not found'}`);
  }
  if (log.status === 'sent') {
    await markOverdueLoanNotified(log.school_id, log.purpose, log.dedupe_key);
    return;
  }

  let deliveryLogged = false;
  try {
    const providerMessageId = await sendToProvider({
      schoolId: log.school_id,
      phone: log.recipient_phone,
      message: log.message_body,
    });

    const { error: updateError } = await supabase
      .from('sms_logs')
      .update({
        status: 'sent',
        provider_message_id: providerMessageId,
        error_message: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', log.id);
    if (updateError) throw new Error(`SMS was sent but its delivery log could not be updated: ${updateError.message}`);
    deliveryLogged = true;
    await markOverdueLoanNotified(log.school_id, log.purpose, log.dedupe_key);
  } catch (error: unknown) {
    if (deliveryLogged) throw error;
    const { error: updateError } = await supabase
      .from('sms_logs')
      .update({
        status: 'failed',
        error_message: errorText(error),
        updated_at: new Date().toISOString(),
      })
      .eq('id', log.id);
    if (updateError) {
      throw new AggregateError(
        [error, new Error(updateError.message)],
        'SMS delivery failed and its delivery log could not be updated.',
      );
    }
    throw error;
  }
}
