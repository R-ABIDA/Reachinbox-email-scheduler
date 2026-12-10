import { DelayedError, Job } from 'bullmq';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { redisKv, mockRedisClient, mockPrisma, mockSendMail, mockSlackAlert } = vi.hoisted(() => {
  const redisKv = new Map<string, string>();

  const mockRedisClient = {
    eval: vi.fn(
      async (
        _script: string,
        _numKeys: number,
        hourKey: string,
        lastKey: string,
        resKey: string,
        hourlyLimitStr: string,
        minDelayMsStr: string,
        nowMsStr: string,
        nextHourDelayMsStr: string
      ) => {
        const hourlyLimit = Number(hourlyLimitStr);
        const minDelayMs = Number(minDelayMsStr);
        const nowMs = Number(nowMsStr);
        const nextHourDelayMs = Number(nextHourDelayMsStr);

        if (redisKv.has(resKey)) {
          const cnt = Number(redisKv.get(hourKey) ?? '0');
          return [0, 'DUPLICATE_RESERVATION', cnt, 5000];
        }
        redisKv.set(resKey, String(nowMs));

        const currentCount = Number(redisKv.get(hourKey) ?? '0');
        if (currentCount >= hourlyLimit) {
          redisKv.delete(resKey);
          return [0, 'HOURLY_LIMIT', currentCount, nextHourDelayMs];
        }

        const lastMs = Number(redisKv.get(lastKey) ?? '0');
        if (lastMs > 0 && nowMs - lastMs < minDelayMs) {
          redisKv.delete(resKey);
          return [0, 'MIN_DELAY', currentCount, minDelayMs - (nowMs - lastMs)];
        }

        const newCount = currentCount + 1;
        redisKv.set(hourKey, String(newCount));
        redisKv.set(lastKey, String(nowMs));
        return [1, 'ALLOWED', newCount, 0];
      }
    ),
    del: vi.fn(async (key: string) => {
      redisKv.delete(key);
      return 1;
    }),
  };

  const mockPrisma = {
    email: {
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      groupBy: vi.fn(),
    },
    emailCampaign: {
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    emailDeliveryAttempt: {
      create: vi.fn(),
      update: vi.fn(),
    },
    rateLimitEvent: {
      create: vi.fn(),
    },
    $transaction: vi.fn(async (ops: Array<Promise<unknown>>) => Promise.all(ops)),
  };

  const mockSendMail = vi.fn();
  const mockSlackAlert = vi.fn(async () => true);

  return { redisKv, mockRedisClient, mockPrisma, mockSendMail, mockSlackAlert };
});

vi.mock('../../src/config/redis', () => ({
  getRedisClient: () => mockRedisClient,
  createRedisConnection: vi.fn(),
  closeRedisConnections: vi.fn(),
}));

vi.mock('../../src/config/prisma', () => ({
  prisma: mockPrisma,
}));

vi.mock('../../src/integrations/smtpTransport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/integrations/smtpTransport')>();
  return {
    ...actual,
    sendMailViaSmtp: (...args: unknown[]) => mockSendMail(...args),
  };
});

vi.mock('../../src/integrations/slackService', () => ({
  slackService: {
    sendRateLimitAlert: (...args: unknown[]) => mockSlackAlert(...args),
  },
}));

vi.mock('../../src/integrations/elasticsearchService', () => ({
  elasticsearchService: {
    enqueueIndexSync: vi.fn(async () => undefined),
  },
}));

import { rateLimiterService } from '../../src/services/rateLimiterService';
import { processEmailJob } from '../../src/workers/emailWorker';
import type { EmailJobPayload } from '../../src/types';

describe('Distributed Rate Limiter & BullMQ Worker Processing', () => {
  beforeEach(() => {
    redisKv.clear();
    vi.clearAllMocks();
  });

  it('enforces hourly limit, minimum delay, duplicate reservation, and retry accounting', async () => {
    const t0 = new Date('2026-12-15T10:15:00.000Z');

    // Attempt 1 allowed
    const r1 = await rateLimiterService.reserveSendingSlot({
      userId: 'u1',
      emailId: 'e1',
      attemptNumber: 1,
      hourlyLimit: 2,
      delaySeconds: 5,
      now: t0,
    });
    expect(r1.allowed).toBe(true);
    expect(r1.currentCount).toBe(1);

    // Duplicate reservation for same emailId + attemptNumber blocked
    const dup = await rateLimiterService.reserveSendingSlot({
      userId: 'u1',
      emailId: 'e1',
      attemptNumber: 1,
      hourlyLimit: 2,
      delaySeconds: 5,
      now: new Date(t0.getTime() + 10_000),
    });
    expect(dup.allowed).toBe(false);
    expect(dup.reason).toBe('DUPLICATE_RESERVATION');

    // Minimum delay enforced for e2 within 5 seconds
    const tooSoon = await rateLimiterService.reserveSendingSlot({
      userId: 'u1',
      emailId: 'e2',
      attemptNumber: 1,
      hourlyLimit: 2,
      delaySeconds: 5,
      now: new Date(t0.getTime() + 2000),
    });
    expect(tooSoon.allowed).toBe(false);
    expect(tooSoon.reason).toBe('MIN_DELAY');
    expect(tooSoon.retryDelayMs).toBe(3000);

    // Retry of e1 (attemptNumber 2) after delay succeeds and consumes 2nd hourly slot
    const retryAllowed = await rateLimiterService.reserveSendingSlot({
      userId: 'u1',
      emailId: 'e1',
      attemptNumber: 2,
      hourlyLimit: 2,
      delaySeconds: 5,
      now: new Date(t0.getTime() + 6000),
    });
    expect(retryAllowed.allowed).toBe(true);
    expect(retryAllowed.currentCount).toBe(2);

    // 3rd email exceeds hourlyLimit=2
    const overLimit = await rateLimiterService.reserveSendingSlot({
      userId: 'u1',
      emailId: 'e3',
      attemptNumber: 1,
      hourlyLimit: 2,
      delaySeconds: 5,
      now: new Date(t0.getTime() + 12000),
    });
    expect(overLimit.allowed).toBe(false);
    expect(overLimit.reason).toBe('HOURLY_LIMIT');
  });

  it('prevents concurrent workers from exceeding hourly limit', async () => {
    const t0 = new Date('2026-12-15T10:20:00.000Z');
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        rateLimiterService.reserveSendingSlot({
          userId: 'u-concurrent',
          emailId: `email-${idx}`,
          attemptNumber: 1,
          hourlyLimit: 3,
          delaySeconds: 0,
          now: t0,
        })
      )
    );

    const allowedCount = results.filter((r) => r.allowed).length;
    expect(allowedCount).toBe(3);
  });

  it('processes SMTP delivery successfully and updates status + attempt history', async () => {
    mockPrisma.email.findUnique.mockResolvedValue({
      id: 'email-1',
      campaignId: 'camp-1',
      userId: 'user-1',
      recipientEmail: 'lead@example.com',
      subject: 'Test',
      body: 'Hello',
      status: 'SCHEDULED',
      attemptCount: 0,
      maxAttempts: 3,
      idempotencyKey: 'idem-1',
      campaign: { id: 'camp-1', name: 'C1', status: 'SCHEDULED', hourlyLimit: 100, delaySeconds: 1 },
    });
    mockPrisma.email.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.emailDeliveryAttempt.create.mockResolvedValue({ id: 'att-1' });
    mockPrisma.emailDeliveryAttempt.update.mockResolvedValue({});
    mockPrisma.email.update.mockResolvedValue({});
    mockPrisma.email.groupBy.mockResolvedValue([{ status: 'SENT', _count: { status: 1 } }]);
    mockPrisma.emailCampaign.update.mockResolvedValue({});

    mockSendMail.mockResolvedValue({
      messageId: '<msg-123@ethereal.email>',
      accepted: ['lead@example.com'],
      rejected: [],
      etherealPreviewUrl: 'https://ethereal.email/message/abc',
    });

    const job = {
      id: 'email_email-1',
      data: {
        emailId: 'email-1',
        campaignId: 'camp-1',
        userId: 'user-1',
        recipientEmail: 'lead@example.com',
        sequenceNumber: 0,
        hourlyLimit: 100,
        delaySeconds: 1,
        idempotencyKey: 'idem-1',
      },
      moveToDelayed: vi.fn(),
    } as unknown as Job<EmailJobPayload>;

    const result = await processEmailJob(job, 'token');
    expect(result.status).toBe('SENT');
    expect(result.messageId).toBe('<msg-123@ethereal.email>');
    expect(mockPrisma.email.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'email-1' },
        data: expect.objectContaining({
          status: 'SENT',
          providerMessageId: '<msg-123@ethereal.email>',
          etherealPreviewUrl: 'https://ethereal.email/message/abc',
        }),
      })
    );
  });

  it('defers job and triggers Slack alert when hourly limit is reached', async () => {
    const tWindow = new Date();
    const hourKey = `reachinbox:rl:hour:user-rl:${tWindow.getUTCFullYear()}${String(
      tWindow.getUTCMonth() + 1
    ).padStart(2, '0')}${String(tWindow.getUTCDate()).padStart(2, '0')}${String(
      tWindow.getUTCHours()
    ).padStart(2, '0')}`;
    redisKv.set(hourKey, '5'); // already at limit 5

    mockPrisma.email.findUnique.mockResolvedValue({
      id: 'email-rl',
      campaignId: 'camp-rl',
      userId: 'user-rl',
      recipientEmail: 'lead@example.com',
      subject: 'Test',
      body: 'Hello',
      status: 'SCHEDULED',
      attemptCount: 0,
      maxAttempts: 3,
      idempotencyKey: 'idem-rl',
      campaign: { id: 'camp-rl', name: 'Limit Camp', status: 'SCHEDULED', hourlyLimit: 5, delaySeconds: 1 },
    });

    const moveToDelayed = vi.fn(async () => undefined);
    const job = {
      id: 'email_email-rl',
      data: {
        emailId: 'email-rl',
        campaignId: 'camp-rl',
        userId: 'user-rl',
        recipientEmail: 'lead@example.com',
        sequenceNumber: 5,
        hourlyLimit: 5,
        delaySeconds: 1,
        idempotencyKey: 'idem-rl',
      },
      moveToDelayed,
    } as unknown as Job<EmailJobPayload>;

    await expect(processEmailJob(job, 'tok-1')).rejects.toBeInstanceOf(DelayedError);
    expect(moveToDelayed).toHaveBeenCalled();
    expect(mockSlackAlert).toHaveBeenCalledTimes(1);
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  it('records permanent 5xx SMTP failure without retrying', async () => {
    mockPrisma.email.findUnique.mockResolvedValue({
      id: 'email-perm',
      campaignId: 'camp-perm',
      userId: 'user-perm',
      recipientEmail: 'bad@invalid.test',
      subject: 'Test',
      body: 'Hello',
      status: 'SCHEDULED',
      attemptCount: 0,
      maxAttempts: 3,
      idempotencyKey: 'idem-perm',
      campaign: { id: 'camp-perm', name: 'C', status: 'SCHEDULED', hourlyLimit: 50, delaySeconds: 1 },
    });
    mockPrisma.email.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.emailDeliveryAttempt.create.mockResolvedValue({ id: 'att-perm' });
    mockPrisma.emailDeliveryAttempt.update.mockResolvedValue({});
    mockPrisma.email.update.mockResolvedValue({});
    mockPrisma.email.groupBy.mockResolvedValue([{ status: 'FAILED', _count: { status: 1 } }]);
    mockPrisma.emailCampaign.update.mockResolvedValue({});

    const err550 = Object.assign(new Error('550 Mailbox does not exist'), { responseCode: 550 });
    mockSendMail.mockRejectedValue(err550);

    const job = {
      id: 'email_email-perm',
      data: {
        emailId: 'email-perm',
        campaignId: 'camp-perm',
        userId: 'user-perm',
        recipientEmail: 'bad@invalid.test',
        sequenceNumber: 0,
        hourlyLimit: 50,
        delaySeconds: 1,
        idempotencyKey: 'idem-perm',
      },
    } as unknown as Job<EmailJobPayload>;

    const result = await processEmailJob(job);
    expect(result.status).toBe('FAILED');
    expect(mockPrisma.email.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'FAILED' }),
      })
    );
  });

  it('rethrows temporary SMTP failure for BullMQ retry', async () => {
    mockPrisma.email.findUnique.mockResolvedValue({
      id: 'email-tmp',
      campaignId: 'camp-tmp',
      userId: 'user-tmp',
      recipientEmail: 'temp@example.com',
      subject: 'Test',
      body: 'Hello',
      status: 'SCHEDULED',
      attemptCount: 0,
      maxAttempts: 3,
      idempotencyKey: 'idem-tmp',
      campaign: { id: 'camp-tmp', name: 'C', status: 'SCHEDULED', hourlyLimit: 50, delaySeconds: 1 },
    });
    mockPrisma.email.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.emailDeliveryAttempt.create.mockResolvedValue({ id: 'att-tmp' });
    mockPrisma.emailDeliveryAttempt.update.mockResolvedValue({});
    mockPrisma.email.update.mockResolvedValue({});

    const errTemp = Object.assign(new Error('ETIMEDOUT'), { code: 'ETIMEDOUT' });
    mockSendMail.mockRejectedValue(errTemp);

    const job = {
      id: 'email_email-tmp',
      data: {
        emailId: 'email-tmp',
        campaignId: 'camp-tmp',
        userId: 'user-tmp',
        recipientEmail: 'temp@example.com',
        sequenceNumber: 0,
        hourlyLimit: 50,
        delaySeconds: 1,
        idempotencyKey: 'idem-tmp',
      },
    } as unknown as Job<EmailJobPayload>;

    await expect(processEmailJob(job)).rejects.toThrow('ETIMEDOUT');
    expect(mockPrisma.emailDeliveryAttempt.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'RETRYABLE_ERROR' }),
      })
    );
  });
});

