import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockSessions, mockPrisma, USER_A, USER_B } = vi.hoisted(() => {
  const mockSessions = new Map<string, string>();
  const USER_A = {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    email: 'usera@example.com',
    name: 'User A',
    avatarUrl: null,
  };
  const USER_B = {
    id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    email: 'userb@example.com',
    name: 'User B',
    avatarUrl: null,
  };
  const mockPrisma = {
    user: { findUnique: vi.fn() },
    senderAccount: { findFirst: vi.fn() },
    lead: {
      findMany: vi.fn(),
      createMany: vi.fn(),
      count: vi.fn(),
    },
    emailCampaign: {
      create: vi.fn(),
      findFirst: vi.fn(),
      updateMany: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
    },
    email: {
      createMany: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
    },
    outboxEvent: {
      createMany: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  };
  return { mockSessions, mockPrisma, USER_A, USER_B };
});

vi.mock('../../src/config/redis', () => ({
  getRedisClient: () => ({
    set: vi.fn(async (k: string, v: string) => {
      mockSessions.set(k, v);
      return 'OK';
    }),
    get: vi.fn(async (k: string) => mockSessions.get(k) ?? null),
    del: vi.fn(async (k: string) => {
      mockSessions.delete(k);
      return 1;
    }),
    ping: vi.fn(async () => 'PONG'),
  }),
  createRedisConnection: vi.fn(),
  closeRedisConnections: vi.fn(),
  checkRedisHealth: vi.fn(async () => ({ ok: true })),
}));

vi.mock('../../src/config/prisma', () => ({
  prisma: mockPrisma,
  checkDatabaseHealth: vi.fn(async () => ({ ok: true })),
}));

vi.mock('../../src/services/outboxService', () => ({
  outboxService: {
    processPendingEvents: vi.fn(async () => ({
      claimed: 2,
      published: 2,
      retried: 0,
      permanentlyFailed: 0,
    })),
    reconcileMissingAndStaleJobs: vi.fn(),
  },
}));

import { app } from '../../src/app';
import { sessionService } from '../../src/services/sessionService';

describe('Campaigns, Leads Upload & Ownership Enforcement', () => {
  let cookieA = '';

  beforeEach(async () => {
    mockSessions.clear();
    vi.clearAllMocks();
    vi.mocked(mockPrisma.user.findUnique).mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === USER_A.id) return USER_A as never;
      if (where.id === USER_B.id) return USER_B as never;
      return null;
    });
    const session = await sessionService.createSession(USER_A);
    cookieA = `reachinbox_sid=${session.sessionId}`;
  });

  it('rejects campaign creation with no recipients', async () => {
    const res = await request(app)
      .post('/api/emails/campaigns')
      .set('Cookie', cookieA)
      .send({
        name: 'Empty Campaign',
        subject: 'Hello',
        body: 'World',
        startTime: new Date(Date.now() + 60_000).toISOString(),
        delaySeconds: 5,
        hourlyLimit: 50,
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('EMPTY_RECIPIENTS');
  });

  it('creates campaign with staggered scheduledFor timestamps and deduplicated recipients', async () => {
    const start = new Date('2026-12-15T10:00:00.000Z');
    let capturedEmailRows: Array<{ recipientEmail: string; scheduledFor: Date; sequenceNumber: number }> = [];

    mockPrisma.senderAccount.findFirst.mockResolvedValue({ id: 'sender-1' });
    mockPrisma.$transaction.mockImplementation(async (cb: (tx: typeof mockPrisma) => Promise<unknown>) => {
      return cb({
        ...mockPrisma,
        emailCampaign: {
          ...mockPrisma.emailCampaign,
          create: vi.fn(async ({ data }) => ({ ...data, status: 'DRAFT', createdAt: new Date(), updatedAt: new Date() })),
        },
        email: {
          ...mockPrisma.email,
          createMany: vi.fn(async ({ data }) => {
            capturedEmailRows = data;
            return { count: data.length };
          }),
        },
      } as never);
    });

    mockPrisma.emailCampaign.findFirst.mockResolvedValue({
      id: 'camp-1',
      userId: USER_A.id,
      name: 'Launch',
      subject: 'Welcome',
      body: 'Hi there',
      status: 'DRAFT',
      startTime: start,
      delaySeconds: 10,
      hourlyLimit: 100,
      totalRecipients: 2,
    });
    mockPrisma.email.findMany.mockResolvedValue([]);
    mockPrisma.email.count.mockResolvedValue(2);
    mockPrisma.email.groupBy.mockResolvedValue([{ status: 'PENDING', _count: { status: 2 } }]);

    const res = await request(app)
      .post('/api/emails/campaigns')
      .set('Cookie', cookieA)
      .send({
        name: 'Launch',
        subject: 'Welcome',
        body: 'Hi there',
        recipientEmails: ['alice@example.com', 'ALICE@example.com', 'bob@example.com'],
        startTime: start.toISOString(),
        delaySeconds: 10,
        hourlyLimit: 100,
      });

    expect(res.status).toBe(201);
    expect(capturedEmailRows).toHaveLength(2);
    expect(capturedEmailRows[0].recipientEmail).toBe('alice@example.com');
    expect(capturedEmailRows[0].scheduledFor.toISOString()).toBe('2026-12-15T10:00:00.000Z');
    expect(capturedEmailRows[1].recipientEmail).toBe('bob@example.com');
    expect(capturedEmailRows[1].scheduledFor.toISOString()).toBe('2026-12-15T10:00:10.000Z');
  });

  it('prevents scheduling an already-scheduled campaign (409 Conflict)', async () => {
    const campaignId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
    mockPrisma.emailCampaign.findFirst.mockResolvedValue({
      id: campaignId,
      userId: USER_A.id,
      status: 'SCHEDULED',
      emails: [{ id: 'email-1' }],
    });

    const res = await request(app)
      .post(`/api/emails/campaigns/${campaignId}/schedule`)
      .set('Cookie', cookieA);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CAMPAIGN_ALREADY_SCHEDULED');
  });

  it('enforces campaign ownership (returns 404 when accessing another user campaign)', async () => {
    const otherCampaignId = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
    mockPrisma.emailCampaign.findFirst.mockResolvedValue(null);

    const res = await request(app)
      .get(`/api/emails/campaigns/${otherCampaignId}`)
      .set('Cookie', cookieA);

    expect(res.status).toBe(404);
  });

  it('uploads CSV leads and reports newly saved vs previously existing leads', async () => {
    mockPrisma.lead.findMany.mockResolvedValue([{ email: 'existing@example.com' }]);
    mockPrisma.lead.createMany.mockResolvedValue({ count: 1 });

    const csvContent = 'email,first_name\nexisting@example.com,Old\nnewlead@example.com,New\nbad-email,X\n';

    const res = await request(app)
      .post('/api/leads/upload')
      .set('Cookie', cookieA)
      .attach('file', Buffer.from(csvContent, 'utf8'), {
        filename: 'leads.csv',
        contentType: 'text/csv',
      });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      totalRecords: 3,
      validAddresses: 2,
      invalidAddresses: 1,
      duplicateAddresses: 0,
      newlySavedLeads: 1,
      previouslyExistingLeads: 1,
    });
  });

  it('rejects uploading disallowed file types (.pdf)', async () => {
    const res = await request(app)
      .post('/api/leads/upload')
      .set('Cookie', cookieA)
      .attach('file', Buffer.from('%PDF-1.4'), {
        filename: 'doc.pdf',
        contentType: 'application/pdf',
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_FILE_TYPE');
  });
});

