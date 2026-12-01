import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { normalizeKenyanPhone } from '@somaa/shared';
import { getWhatsAppQueue } from '../lib/runtime';

const textMessageSchema = z.object({
  id: z.string().min(1).max(256),
  from: z.string().min(8).max(24),
  type: z.string(),
  text: z.object({ body: z.string().max(4096) }).optional(),
});

const webhookValueSchema = z.object({
  metadata: z.object({ phone_number_id: z.string().min(1).max(64) }),
  messages: z.array(textMessageSchema).optional(),
});

const webhookSchema = z.object({
  entry: z.array(z.object({
    changes: z.array(z.object({
      value: webhookValueSchema,
    })),
  })),
});

type ParentCommand = 'FEE' | 'BALANCE' | 'RESULTS' | 'REPORT' | 'ATTENDANCE' | 'HELP';

function parseCommand(text: string): ParentCommand {
  const command = text.trim().split(/\s+/, 1)[0]?.toUpperCase();
  switch (command) {
    case 'FEE':
    case 'BALANCE':
    case 'RESULTS':
    case 'REPORT':
    case 'ATTENDANCE':
    case 'HELP':
      return command;
    default:
      return 'HELP';
  }
}

function constantTimeMatch(expected: string | undefined, supplied: string | undefined): boolean {
  if (!expected || !supplied) return false;
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

function isValidMetaSignature(body: string, signature: string | undefined): boolean {
  const appSecret = process.env.WHATSAPP_APP_SECRET;
  if (!appSecret || !signature?.startsWith('sha256=')) return false;
  const expected = `sha256=${createHmac('sha256', appSecret).update(body).digest('hex')}`;
  return constantTimeMatch(expected, signature);
}

export const whatsAppRoutes = new Hono();

whatsAppRoutes.get('/whatsapp', (context) => {
  const mode = context.req.query('hub.mode');
  const verifyToken = context.req.query('hub.verify_token');
  const challenge = context.req.query('hub.challenge');
  if (
    mode === 'subscribe' &&
    challenge &&
    constantTimeMatch(process.env.WHATSAPP_VERIFY_TOKEN, verifyToken)
  ) {
    return context.text(challenge, 200);
  }
  return context.text('Forbidden', 403);
});

whatsAppRoutes.post('/whatsapp', async (context) => {
  if (
    !process.env.WHATSAPP_APP_SECRET ||
    !process.env.WHATSAPP_VERIFY_TOKEN ||
    !process.env.WHATSAPP_PHONE_NUMBER_ID ||
    !process.env.WHATSAPP_TOKEN
  ) {
    return context.json({ error: 'WhatsApp Cloud API is not configured.' }, 503);
  }
  const rawBody = await context.req.raw.text();
  if (!isValidMetaSignature(rawBody, context.req.header('x-hub-signature-256'))) {
    return context.json({ error: 'Invalid Meta webhook signature.' }, 401);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return context.json({ error: 'Webhook payload must be valid JSON.' }, 400);
  }
  const parsed = webhookSchema.safeParse(payload);
  if (!parsed.success) {
    return context.json({ error: 'Webhook payload is invalid.' }, 400);
  }

  const configuredPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const messages = parsed.data.entry.flatMap((entry) =>
    entry.changes.flatMap((change) => {
      const { phone_number_id: phoneNumberId } = change.value.metadata;
      if (configuredPhoneId && phoneNumberId !== configuredPhoneId) return [];
      return (change.value.messages ?? []).flatMap((message) => {
        if (message.type !== 'text' || !message.text?.body) return [];
        const senderPhone = normalizeKenyanPhone(message.from);
        if (!senderPhone) return [];
        const command = parseCommand(message.text.body);
        return [{ messageId: message.id, senderPhone, phoneNumberId, command }];
      });
    }),
  );

  try {
    const queue = getWhatsAppQueue();
    for (const message of messages) {
      const jobId = `whatsapp-${createHash('sha256').update(message.messageId).digest('hex')}`;
      await queue.add('process-message', message, { jobId });
    }
    return context.json({ status: 'received' });
  } catch (error: unknown) {
    console.error('WhatsApp webhook enqueue failed:', error instanceof Error ? error.message : 'unknown error');
    return context.json({ error: 'Message processing is temporarily unavailable.' }, 503);
  }
});
