import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const TEST_REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

// Use real Redis for this integration test suite (with mocked Prisma for RateLimitEvent)
vi.mock('../../src/config/prisma', () => ({
  prisma: {
    rateLimitEvent: { create: vi.fn() },
  },
}));

import { buildEmailJobId, EMAIL_QUEUE_NAME } from '../../src/queues/emailQueue';
import { getUtcHourWindowKey, rateLimiterService } from '../../src/services/rateLimiterService';

async function isRedisReachable(): Promise<boolean> {
  const client = new Redis(TEST_REDIS_URL, {
    lazyConnect: true,
    connectTimeout: 1500,
    maxRetriesPerRequest: 1,
  });
  try {
    await client.connect();
    const res = await client.ping();
    return res === 'PONG';
  } catch {
    return false;
  } finally {
    client.disconnect();
  }
}

describe('Redis & BullMQ Live Integration', () => {
  let redisAvailable = false;
  let cleanupClient: Redis | null = null;
  const testUserId = `inttest_${Date.now()}`;

  beforeAll(async () => {
    redisAvailable = await isRedisReachable();
    if (redisAvailable) {
      cleanupClient = new Redis(TEST_REDIS_URL);
    }
  });

  afterAll(async () => {
    if (cleanupClient) {
      const windowKey = getUtcHourWindowKey();
      await cleanupClient.del(
        `reachinbox:rl:hour:${testUserId}:${windowKey}`,
        `reachinbox:rl:last:${testUserId}`,
        `reachinbox:rl:res:${testUserId}_e1:1`,
        `reachinbox:rl:res:${testUserId}_e2:1`,
        `reachinbox:rl:res:${testUserId}_c0:1`,
        `reachinbox:rl:res:${testUserId}_c1:1`,
        `reachinbox:rl:res:${testUserId}_c2:1`,
        `reachinbox:rl:res:${testUserId}_c3:1`,
        `reachinbox:rl:res:${testUserId}_c4:1`
      );
      await cleanupClient.quit();
    }
  });

  it('executes atomic Lua rate-limiter script in real Redis across concurrent requests', async (ctx) => {
    if (!redisAvailable) {
      ctx.skip();
      return;
    }

    const now = new Date();
    const results = await Promise.all(
      [0, 1, 2, 3, 4].map((idx) =>
        rateLimiterService.reserveSendingSlot({
          userId: testUserId,
          emailId: `${testUserId}_c${idx}`,
          attemptNumber: 1,
          hourlyLimit: 3,
          delaySeconds: 0,
          now,
        })
      )
    );

    const allowed = results.filter((r) => r.allowed);
    const rejected = results.filter((r) => !r.allowed);
    expect(allowed).toHaveLength(3);
    expect(rejected).toHaveLength(2);
    expect(rejected.every((r) => r.reason === 'HOURLY_LIMIT')).toBe(true);
  });

  it('enforces duplicate reservation guard and min-delay in real Redis', async (ctx) => {
    if (!redisAvailable) {
      ctx.skip();
      return;
    }

    const isolatedUser = `${testUserId}_delay`;
    const t0 = new Date();
    const first = await rateLimiterService.reserveSendingSlot({
      userId: isolatedUser,
      emailId: `${testUserId}_e1`,
      attemptNumber: 1,
      hourlyLimit: 10,
      delaySeconds: 10,
      now: t0,
    });
    expect(first.allowed).toBe(true);

    const dup = await rateLimiterService.reserveSendingSlot({
      userId: isolatedUser,
      emailId: `${testUserId}_e1`,
      attemptNumber: 1,
      hourlyLimit: 10,
      delaySeconds: 10,
      now: new Date(t0.getTime() + 15_000),
    });
    expect(dup.allowed).toBe(false);
    expect(dup.reason).toBe('DUPLICATE_RESERVATION');

    const minDelayBlocked = await rateLimiterService.reserveSendingSlot({
      userId: isolatedUser,
      emailId: `${testUserId}_e2`,
      attemptNumber: 1,
      hourlyLimit: 10,
      delaySeconds: 10,
      now: new Date(t0.getTime() + 3000),
    });
    expect(minDelayBlocked.allowed).toBe(false);
    expect(minDelayBlocked.reason).toBe('MIN_DELAY');

    if (cleanupClient) {
      const windowKey = getUtcHourWindowKey(t0);
      await cleanupClient.del(
        `reachinbox:rl:hour:${isolatedUser}:${windowKey}`,
        `reachinbox:rl:last:${isolatedUser}`,
        `reachinbox:rl:res:${testUserId}_e1:1`
      );
    }
  });

  it('enqueues deterministic delayed BullMQ jobs in real Redis without duplicates', async (ctx) => {
    if (!redisAvailable) {
      ctx.skip();
      return;
    }

    const conn = new Redis(TEST_REDIS_URL, { maxRetriesPerRequest: null });
    const queue = new Queue(EMAIL_QUEUE_NAME, { connection: conn });
    const emailId = `inttest_job_${Date.now()}`;
    const jobId = buildEmailJobId(emailId);

    try {
      const job = await queue.add(
        'send-email',
        {
          emailId,
          campaignId: 'camp-int',
          userId: testUserId,
          recipientEmail: 'int@example.com',
          sequenceNumber: 0,
          hourlyLimit: 10,
          delaySeconds: 1,
          idempotencyKey: `idem_${emailId}`,
        },
        { jobId, delay: 60_000 }
      );

      expect(job.id).toBe(jobId);
      const fetched = await queue.getJob(jobId);
      expect(fetched).toBeTruthy();
      expect(await fetched!.getState()).toBe('delayed');

      await fetched!.remove();
    } finally {
      await queue.close();
      await conn.quit();
    }
  });
});

