import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  initiateSchoolStkPush,
  initiateSomaaSubscriptionStkPush,
  registerSchoolC2bUrls,
} from '../services/stk';
import { queueSmsMessage, sendOneTimeSms } from '../services/sms';

const stkRequestSchema = z.object({
  schoolId: z.string().uuid(),
  invoiceId: z.string().uuid(),
  phone: z.string().trim().min(8).max(20),
  amount: z.number().int().min(1).max(250000).optional(),
  requestIp: z.string().min(1).max(128),
});

const schoolSchema = z.object({ schoolId: z.string().uuid() });

const subscriptionStkSchema = z.object({
  schoolId: z.string().uuid(),
  invoiceId: z.string().uuid(),
  phone: z.string().trim().min(8).max(24),
});

const bulkSmsSchema = z.object({
  messages: z.array(
    z.object({
      schoolId: z.string().uuid(),
      recipientPhone: z.string().trim().min(8).max(20),
      message: z.string().trim().min(1).max(1600),
      purpose: z.string().trim().min(1).max(64),
      dedupeKey: z.string().trim().min(1).max(200),
    }),
  ).min(1).max(2000),
});

const oneTimeSmsSchema = z.object({
  schoolId: z.string().uuid(),
  recipientPhone: z.string().trim().min(8).max(20),
  message: z.string().trim().min(1).max(1600),
  purpose: z.enum(['transport_access', 'gate_pickup']),
  dedupeKey: z.string().trim().min(1).max(200),
});

function isAuthorized(authorization: string | undefined): boolean {
  const expected = process.env.WORKER_INTERNAL_TOKEN;
  const supplied = authorization?.replace(/^Bearer\s+/i, '');
  if (!expected || !supplied) return false;
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The worker request failed.';
}

async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export const internalRoutes = new Hono();

internalRoutes.use('*', async (context, next) => {
  if (!isAuthorized(context.req.header('authorization'))) {
    return context.json({ error: 'Unauthorized.' }, 401);
  }
  await next();
});

internalRoutes.post('/payments/stk-push', async (context) => {
  const parsed = stkRequestSchema.safeParse(await readJsonBody(context.req.raw));
  if (!parsed.success) {
    return context.json({ error: 'Invalid M-Pesa request.' }, 400);
  }

  try {
    const result = await initiateSchoolStkPush(parsed.data);
    return context.json(result, 202);
  } catch (error: unknown) {
    const message = errorMessage(error);
    console.error('STK request failed:', message);
    return context.json(
      { error: message },
      message.startsWith('Too many payment prompts') ? 429 : 400,
    );
  }
});

internalRoutes.post('/subscriptions/stk-push', async (context) => {
  const parsed = subscriptionStkSchema.safeParse(await readJsonBody(context.req.raw));
  if (!parsed.success) return context.json({ error: 'Invalid subscription payment request.' }, 400);
  try {
    const result = await initiateSomaaSubscriptionStkPush(parsed.data);
    return context.json(result, 202);
  } catch (error: unknown) {
    console.error('Somaa subscription STK request failed:', errorMessage(error));
    return context.json({ error: errorMessage(error) }, 400);
  }
});

internalRoutes.post('/mpesa/register-c2b', async (context) => {
  const parsed = schoolSchema.safeParse(await readJsonBody(context.req.raw));
  if (!parsed.success) return context.json({ error: 'Invalid school.' }, 400);

  try {
    await registerSchoolC2bUrls(parsed.data.schoolId);
    return context.json({ registered: true });
  } catch (error: unknown) {
    console.error('C2B URL registration failed:', errorMessage(error));
    return context.json({ error: errorMessage(error) }, 400);
  }
});

internalRoutes.post('/sms/bulk', async (context) => {
  const parsed = bulkSmsSchema.safeParse(await readJsonBody(context.req.raw));
  if (!parsed.success) {
    return context.json({ error: parsed.error.issues[0]?.message ?? 'Invalid SMS batch.' }, 400);
  }

  let queued = 0;
  try {
    for (let offset = 0; offset < parsed.data.messages.length; offset += 50) {
      const batch = parsed.data.messages.slice(offset, offset + 50);
      const results = await Promise.all(batch.map((message) => queueSmsMessage(message)));
      queued += results.length;
    }
    return context.json({ queued }, 202);
  } catch (error: unknown) {
    console.error('Bulk SMS enqueue failed:', errorMessage(error));
    return context.json({ error: 'Some reminders could not be queued. Retry this batch safely.' }, 503);
  }
});

internalRoutes.post('/sms/one-time', async (context) => {
  const parsed = oneTimeSmsSchema.safeParse(await readJsonBody(context.req.raw));
  if (!parsed.success) {
    return context.json({ error: parsed.error.issues[0]?.message ?? 'Invalid one-time SMS.' }, 400);
  }
  try {
    const logId = await sendOneTimeSms(parsed.data);
    return context.json({ accepted: true, logId }, 202);
  } catch (error: unknown) {
    console.error('One-time SMS send failed:', errorMessage(error));
    return context.json({ error: errorMessage(error) }, 503);
  }
});
