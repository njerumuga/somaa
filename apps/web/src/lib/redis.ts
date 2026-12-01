import Redis from 'ioredis';

const globalForRedis = globalThis as typeof globalThis & { somaaRedisClient?: Redis };

export function getWebRedis(): Redis {
  if (globalForRedis.somaaRedisClient) return globalForRedis.somaaRedisClient;
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) throw new Error('Redis is required for public request protection.');
  globalForRedis.somaaRedisClient = new Redis(redisUrl, { maxRetriesPerRequest: 1 });
  return globalForRedis.somaaRedisClient;
}

export async function enforceRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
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
