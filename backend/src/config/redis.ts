import Redis from 'ioredis';
import { env } from './env';
import { logger } from './logger';

let sharedRedis: Redis | null = null;

export function createRedisConnection(name = 'default'): Redis {
  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null, // Required by BullMQ
    enableReadyCheck: true,
    retryStrategy(times) {
      const delay = Math.min(times * 250, 5000);
      return delay;
    },
  });

  client.on('error', (err) => {
    logger.warn(`Redis [${name}] error`, { error: err.message });
  });

  client.on('connect', () => {
    logger.debug(`Redis [${name}] connected`);
  });

  return client;
}

export function getRedisClient(): Redis {
  if (!sharedRedis) {
    sharedRedis = createRedisConnection('shared');
  }
  return sharedRedis;
}

export async function closeRedisConnections(): Promise<void> {
  if (sharedRedis) {
    await sharedRedis.quit();
    sharedRedis = null;
  }
}

export async function checkRedisHealth(): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
  const start = Date.now();
  try {
    const client = getRedisClient();
    const pong = await client.ping();
    return { ok: pong === 'PONG', latencyMs: Date.now() - start };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Redis connection error',
    };
  }
}

