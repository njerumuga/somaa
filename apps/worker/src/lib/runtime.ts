import { Queue } from 'bullmq';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import Redis from 'ioredis';

let supabaseClient: SupabaseClient | undefined;
let redisClient: Redis | undefined;
let smsQueue: Queue | undefined;
let whatsAppQueue: Queue | undefined;
let libraryQueue: Queue | undefined;

export function getSupabaseAdmin(): SupabaseClient {
  if (supabaseClient) return supabaseClient;

  const supabaseUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Worker Supabase service configuration is incomplete.');
  }

  supabaseClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  return supabaseClient;
}

export function getRedis(): Redis {
  if (redisClient) return redisClient;
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) throw new Error('REDIS_URL is required by the worker.');
  redisClient = new Redis(redisUrl, { maxRetriesPerRequest: null });
  return redisClient;
}

export function getSmsQueue(): Queue {
  if (smsQueue) return smsQueue;
  smsQueue = new Queue('sms-queue', {
    connection: getRedis(),
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: { age: 86400, count: 10000 },
      removeOnFail: { age: 604800, count: 10000 },
    },
  });
  return smsQueue;
}

export function getWhatsAppQueue(): Queue {
  if (whatsAppQueue) return whatsAppQueue;
  whatsAppQueue = new Queue('whatsapp-queue', {
    connection: getRedis(),
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 1500 },
      removeOnComplete: { age: 86400, count: 10000 },
      removeOnFail: { age: 604800, count: 10000 },
    },
  });
  return whatsAppQueue;
}

export function getLibraryQueue(): Queue {
  if (libraryQueue) return libraryQueue;
  libraryQueue = new Queue('library-reminders', {
    connection: getRedis(),
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: { age: 86400, count: 1000 },
      removeOnFail: { age: 604800, count: 1000 },
    },
  });
  return libraryQueue;
}
