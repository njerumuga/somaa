import Redis from 'ioredis';

const globalForRedis = globalThis as typeof globalThis & {
  somaaRedisClient?: Redis;
  somaaMemoryRateBuckets?: Map<string, number[]>;
};

export function getWebRedis(): Redis {
  if (globalForRedis.somaaRedisClient) return globalForRedis.somaaRedisClient;
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) throw new Error('Redis is required for public request protection.');
  globalForRedis.somaaRedisClient = new Redis(redisUrl, { maxRetriesPerRequest: 1 });
  return globalForRedis.somaaRedisClient;
}

function enforceMemoryRateLimit(key: string, limit: number, windowSeconds: number): boolean {
  const buckets = (globalForRedis.somaaMemoryRateBuckets ??= new Map<string, number[]>());
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  for (const [entryKey, timestamps] of buckets) {
    const active = timestamps.filter((ts) => now - ts < windowMs);
    if (active.length) buckets.set(entryKey, active);
    else buckets.delete(entryKey);
  }
  const existing = buckets.get(key) ?? [];
  if (existing.length >= limit) return false;
  existing.push(now);
  buckets.set(key, existing);
  return true;
}

export async function enforceRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  if (!process.env.REDIS_URL?.trim()) {
    return enforceMemoryRateLimit(key, limit, windowSeconds);
  }
  const script = `
    local count = redis.call('INCR', KEYS[1])
    if count == 1 then
      redis.call('EXPIRE', KEYS[1], ARGV[1])
    end
    return count
  `;
  const count = await getWebRedis().eval(script, 1, key, windowSeconds);
  return Number(count) <= limit;
}
