import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ServiceUnavailableError } from '../../src/utils/errors';

const {
  mockEnqueue,
  mockGetJob,
  mockEsClient,
  esState,
  mockPrisma,
  mockRedisSet,
  mockSlackPostMessage,
} = vi.hoisted(() => {
  const mockEnqueue = vi.fn(async (payload: { emailId: string }) => ({
    enqueued: true,
    jobId: `email_${payload.emailId}`,
  }));
  const mockGetJob = vi.fn();

  const mockEsClient = {
    cluster: { health: vi.fn() },
    indices: { exists: vi.fn(), create: vi.fn() },
    index: vi.fn(),
    search: vi.fn(),
  };

  const esState = { configured: true };

  const mockPrisma = {
    outboxEvent: {
      updateMany: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
    },
    email: {
      updateMany: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    emailDeliveryAttempt: {
      updateMany: vi.fn(),
    },
    slackIntegration: {
      upsert: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    rateLimitEvent: {
      create: vi.fn(),
    },
  };

  const mockRedisSet = vi.fn(async () => 'OK');
  const mockSlackPostMessage = vi.fn(async () => ({ ok: true }));

  return {
    mockEnqueue,
    mockGetJob,
    mockEsClient,
    esState,
    mockPrisma,
    mockRedisSet,
    mockSlackPostMessage,
  };
});

vi.mock('../../src/queues/emailQueue', () => ({
  buildEmailJobId: (id: string) => `email_${id}`,
  enqueueEmailJob: (...args: unknown[]) => mockEnqueue(args[0] as { emailId: string }),
  getEmailQueue: () => ({
    getJob: (...args: unknown[]) => mockGetJob(...args),
  }),
}));

vi.mock('../../src/config/elasticsearch', () => ({
  getElasticsearchClient: () => (esState.configured ? mockEsClient : null),
  checkElasticsearchHealth: vi.fn(async () => ({ ok: esState.configured })),
}));

vi.mock('../../src/config/prisma', () => ({
  prisma: mockPrisma,
}));

vi.mock('../../src/config/redis', () => ({
  getRedisClient: () => ({
    set: (...args: unknown[]) => mockRedisSet(...args),
    del: vi.fn(),
  }),
}));

vi.mock('@slack/web-api', () => ({
  WebClient: vi.fn().mockImplementation(() => ({
    chat: { postMessage: mockSlackPostMessage },
  })),
}));

import {
  elasticsearchService,
  resetElasticsearchIndexState,
} from '../../src/integrations/elasticsearchService';
import { slackService } from '../../src/integrations/slackService';
import { outboxService } from '../../src/services/outboxService';
import { encryptAes256Gcm } from '../../src/utils/crypto';

describe('Outbox Recovery, Slack Integration & Elasticsearch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    esState.configured = true;
    resetElasticsearchIndexState();
  });

  it('publishes pending outbox events and retries with backoff when Redis enqueue fails', async () => {
    mockPrisma.outboxEvent.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.outboxEvent.findMany.mockResolvedValue([
      {
        id: 'evt-1',
        aggregateType: 'EMAIL_SCHEDULE',
        aggregateId: 'email-1',
        retryCount: 0,
        maxRetries: 5,
        payload: {
          emailId: 'email-1',
          campaignId: 'camp-1',
          userId: 'user-1',
          recipientEmail: 'a@b.com',
          sequenceNumber: 0,
          hourlyLimit: 100,
          delaySeconds: 2,
          idempotencyKey: 'k1',
          scheduledFor: new Date().toISOString(),
        },
      },
    ]);

    mockEnqueue.mockRejectedValueOnce(new Error('Redis connection refused'));
    const stats = await outboxService.processPendingEvents(10);

    expect(stats.retried).toBe(1);
    expect(mockPrisma.outboxEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'evt-1' },
        data: expect.objectContaining({
          status: 'PENDING',
          retryCount: 1,
          lastError: 'Redis connection refused',
        }),
      })
    );
  });

  it('reconciles missing BullMQ jobs and stale PROCESSING emails after crash', async () => {
    mockPrisma.email.findMany.mockResolvedValue([
      {
        id: 'email-missing',
        campaignId: 'camp-1',
        userId: 'user-1',
        recipientEmail: 'recover@example.com',
        sequenceNumber: 0,
        status: 'SCHEDULED',
        bullmqJobId: 'email_email-missing',
        scheduledFor: new Date(),
        idempotencyKey: 'k-miss',
        attemptCount: 0,
        maxAttempts: 3,
        updatedAt: new Date(),
        campaign: { id: 'camp-1', hourlyLimit: 50, delaySeconds: 2 },
      },
      {
        id: 'email-stale',
        campaignId: 'camp-1',
        userId: 'user-1',
        recipientEmail: 'stale@example.com',
        sequenceNumber: 1,
        status: 'PROCESSING',
        bullmqJobId: 'email_email-stale',
        scheduledFor: new Date(),
        idempotencyKey: 'k-stale',
        attemptCount: 1,
        maxAttempts: 3,
        updatedAt: new Date(Date.now() - 300_000),
        campaign: { id: 'camp-1', hourlyLimit: 50, delaySeconds: 2 },
      },
    ]);

    mockGetJob.mockResolvedValue(null); // missing in Redis
    mockPrisma.emailDeliveryAttempt.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.email.update.mockResolvedValue({});

    const stats = await outboxService.reconcileMissingAndStaleJobs();

    expect(stats.checkedEmails).toBe(2);
    expect(stats.recoveredStaleLocks).toBe(1);
    expect(stats.requeuedMissingJobs).toBe(2);
    expect(mockEnqueue).toHaveBeenCalledTimes(2);
  });

  it('rejects storing a Slack team ID as channel ID and handles Slack API failure gracefully', async () => {
    await expect(
      slackService.saveSlackConnection('user-1', {
        accessToken: 'xoxb-test',
        teamId: 'T123456',
        teamName: 'Acme',
        botUserId: 'U123',
        channelId: 'T123456',
        channelName: '#general',
      })
    ).rejects.toThrow(/team ID as channel ID/i);

    const enc = encryptAes256Gcm('xoxb-valid-token', process.env.SLACK_TOKEN_ENCRYPTION_KEY!);
    mockPrisma.slackIntegration.findUnique.mockResolvedValue({
      id: 'slk-1',
      userId: 'user-1',
      teamId: 'T123456',
      channelId: 'C987654',
      encryptedBotToken: enc.ciphertext,
      tokenIv: enc.iv,
      tokenAuthTag: enc.authTag,
      isActive: true,
    });

    mockSlackPostMessage.mockRejectedValueOnce(new Error('channel_not_found'));
    const sent = await slackService.sendRateLimitAlert({
      userId: 'user-1',
      campaignId: 'camp-1',
      campaignName: 'Test Camp',
      windowKey: '2026121510',
      hourlyLimit: 10,
      currentCount: 10,
      deferredUntil: new Date(),
    });

    // Must not crash caller when Slack API fails
    expect(sent).toBe(false);
    expect(mockPrisma.rateLimitEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: 'SLACK_ALERT_FAILED' }),
      })
    );
  });

  it('creates Elasticsearch index, indexes idempotently, searches with user filter, and returns 503 if unavailable', async () => {
    mockEsClient.indices.exists.mockResolvedValue(false);
    mockEsClient.indices.create.mockResolvedValue({ acknowledged: true });
    mockPrisma.email.findUnique.mockResolvedValue({
      id: 'email-es-1',
      userId: 'user-1',
      campaignId: 'camp-1',
      recipientEmail: 'target@acme.com',
      subject: 'Hello ES',
      status: 'SENT',
      scheduledFor: new Date(),
      sentAt: new Date(),
      failedAt: null,
      attemptCount: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      campaign: { name: 'ES Campaign' },
    });

    await elasticsearchService.indexEmailById('email-es-1');
    expect(mockEsClient.indices.create).toHaveBeenCalledTimes(1);
    expect(mockEsClient.index).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'email-es-1',
        document: expect.objectContaining({ recipientEmail: 'target@acme.com' }),
      })
    );

    mockEsClient.search.mockResolvedValue({
      hits: {
        total: { value: 1 },
        hits: [{ _source: { emailId: 'email-es-1', recipientEmail: 'target@acme.com' } }],
      },
    });

    const searchResult = await elasticsearchService.searchEmails({
      userId: 'user-1',
      q: 'target',
      status: 'SENT',
      page: 1,
      limit: 10,
    });
    expect(searchResult.total).toBe(1);
    expect(searchResult.hits[0].emailId).toBe('email-es-1');

    // Throws ServiceUnavailableError when ES is disabled/unreachable
    esState.configured = false;
    await expect(
      elasticsearchService.searchEmails({ userId: 'user-1', page: 1, limit: 10 })
    ).rejects.toBeInstanceOf(ServiceUnavailableError);
  });
});

