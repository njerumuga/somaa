import { serve } from '@hono/node-server';
import { Worker } from 'bullmq';
import { Hono } from 'hono';
import { getRedis, getSmsQueue } from './lib/runtime';
import { internalRoutes } from './routes/internal';
import { mpesaRoutes } from './routes/mpesa';
import { sendSmsLog } from './services/sms';

interface SmsJobData {
  logId: string;
}

const app = new Hono();

app.get('/health', async (context) => {
  try {
    await getRedis().ping();
    return context.json({ status: 'ok', service: 'somaa-worker' });
  } catch {
    return context.json({ status: 'unavailable', service: 'somaa-worker' }, 503);
  }
});

app.route('/webhooks/mpesa', mpesaRoutes);
app.route('/internal', internalRoutes);

async function startWorker() {
  if (!process.env.WORKER_INTERNAL_TOKEN) {
    throw new Error('WORKER_INTERNAL_TOKEN is required by the worker.');
  }
  if (!process.env.DARAJA_WEBHOOK_SECRET) {
    throw new Error('DARAJA_WEBHOOK_SECRET is required by the worker.');
  }

  const redis = getRedis();
  await redis.ping();
  const smsQueue = getSmsQueue();
  const smsWorker = new Worker<SmsJobData>(
    'sms-queue',
    (job) => sendSmsLog(job.data),
    { connection: redis, concurrency: 10 },
  );
  smsWorker.on('failed', (job, error) => {
    console.error('SMS job failed:', { jobId: job?.id, error: error.message });
  });
  smsWorker.on('error', (error) => {
    console.error('SMS worker error:', error.message);
  });

  const port = Number(process.env.PORT || 4000);
  const server = serve({ fetch: app.fetch, port });
  console.log(`Somaa worker listening on port ${port}`);

  const shutdown = async () => {
    server.close();
    await Promise.all([smsWorker.close(), smsQueue.close()]);
    await redis.quit();
  };
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

void startWorker().catch((error: unknown) => {
  console.error('Somaa worker startup failed:', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
});
