import { serve } from '@hono/node-server';
import { Hono } from 'hono';

const app = new Hono();

app.get('/health', (c) => c.json({ status: 'ok', service: 'somaa-worker' }));

// Safaricom Daraja C2B Validation & Confirmation Endpoints
app.post('/webhooks/mpesa/validation', async (c) => {
  const payload = await c.req.json();
  // TODO (LLD Section 4.1): Verify Admission Number & School Shortcode
  return c.json({ ResultCode: 0, ResultDesc: 'Accepted' });
});

app.post('/webhooks/mpesa/confirmation', async (c) => {
  const payload = await c.req.json();
  // TODO (LLD Section 4.1): Acquire Redis idempotency lock on payload.TransID,
  // credit fee_invoices atomically, and enqueue SMS/WhatsApp receipt job.
  return c.json({ ResultCode: 0, ResultDesc: 'Success' });
});

// Meta WhatsApp Cloud API Webhook
app.post('/webhooks/whatsapp', async (c) => {
  const payload = await c.req.json();
  // TODO (LLD Section 4.3): Parse FEE / RESULTS commands for verified guardian phone
  return c.json({ status: 'received' });
});

const port = Number(process.env.PORT || 4000);
console.log(`Somaa Worker running on port ${port}`);
serve({ fetch: app.fetch, port });
