import { env } from '../config/env';
import { getElasticsearchClient } from '../config/elasticsearch';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { ServiceUnavailableError } from '../utils/errors';

export interface IndexedEmailDocument {
  emailId: string;
  userId: string;
  campaignId: string;
  campaignName: string;
  recipientEmail: string;
  subject: string;
  status: string;
  scheduledFor: string;
  sentAt: string | null;
  failedAt: string | null;
  attemptCount: number;
  createdAt: string;
  updatedAt: string;
}

let indexInitialized = false;

export class ElasticsearchService {
  async ensureIndex(): Promise<void> {
    if (indexInitialized) return;
    const client = getElasticsearchClient();
    if (!client) {
      throw new ServiceUnavailableError('Elasticsearch is not configured.', 'ELASTICSEARCH_UNAVAILABLE');
    }

    const exists = await client.indices.exists({ index: env.ELASTICSEARCH_INDEX });
    if (!exists) {
      await client.indices.create({
        index: env.ELASTICSEARCH_INDEX,
        mappings: {
          properties: {
            emailId: { type: 'keyword' },
            userId: { type: 'keyword' },
            campaignId: { type: 'keyword' },
            campaignName: {
              type: 'text',
              fields: { keyword: { type: 'keyword', ignore_above: 256 } },
            },
            recipientEmail: {
              type: 'text',
              fields: { keyword: { type: 'keyword', ignore_above: 256 } },
            },
            subject: {
              type: 'text',
              fields: { keyword: { type: 'keyword', ignore_above: 256 } },
            },
            status: { type: 'keyword' },
            scheduledFor: { type: 'date' },
            sentAt: { type: 'date' },
            failedAt: { type: 'date' },
            attemptCount: { type: 'integer' },
            createdAt: { type: 'date' },
            updatedAt: { type: 'date' },
          },
        },
      });
      logger.info('Created Elasticsearch index', { index: env.ELASTICSEARCH_INDEX });
    }
    indexInitialized = true;
  }

  async indexEmailById(emailId: string): Promise<void> {
    const client = getElasticsearchClient();
    if (!client) {
      throw new Error('Elasticsearch client not configured');
    }

    await this.ensureIndex();

    const email = await prisma.email.findUnique({
      where: { id: emailId },
      include: {
        campaign: {
          select: { name: true },
        },
      },
    });

    if (!email) {
      return;
    }

    const doc: IndexedEmailDocument = {
      emailId: email.id,
      userId: email.userId,
      campaignId: email.campaignId,
      campaignName: email.campaign.name,
      recipientEmail: email.recipientEmail,
      subject: email.subject,
      status: email.status,
      scheduledFor: email.scheduledFor.toISOString(),
      sentAt: email.sentAt ? email.sentAt.toISOString() : null,
      failedAt: email.failedAt ? email.failedAt.toISOString() : null,
      attemptCount: email.attemptCount,
      createdAt: email.createdAt.toISOString(),
      updatedAt: email.updatedAt.toISOString(),
    };

    // Idempotent document upsert using deterministic emailId as ES _id
    await client.index({
      index: env.ELASTICSEARCH_INDEX,
      id: email.id,
      document: doc,
      refresh: 'wait_for',
    });
  }

  async enqueueIndexSync(emailId: string, eventType = 'INDEX_EMAIL'): Promise<void> {
    const idempotencyKey = `es_${eventType}_${emailId}_${Date.now()}`;
    await prisma.outboxEvent.create({
      data: {
        aggregateType: 'ELASTICSEARCH_INDEX',
        aggregateId: emailId,
        eventType,
        payload: { emailId, eventType },
        status: 'PENDING',
        idempotencyKey,
        nextRetryAt: new Date(),
      },
    });
  }

  async searchEmails(params: {
    userId: string;
    q?: string;
    status?: string;
    campaignId?: string;
    page: number;
    limit: number;
    sortBy?: 'scheduledFor' | 'createdAt' | 'sentAt';
    sortOrder?: 'asc' | 'desc';
  }): Promise<{
    hits: IndexedEmailDocument[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const client = getElasticsearchClient();
    if (!client) {
      throw new ServiceUnavailableError('Elasticsearch is not configured.', 'ELASTICSEARCH_UNAVAILABLE');
    }

    try {
      await this.ensureIndex();
    } catch (err) {
      throw new ServiceUnavailableError(
        `Elasticsearch is currently unavailable: ${err instanceof Error ? err.message : 'connection failed'}`,
        'ELASTICSEARCH_UNAVAILABLE'
      );
    }

    const must: Array<Record<string, unknown>> = [];
    const filter: Array<Record<string, unknown>> = [{ term: { userId: params.userId } }];

    if (params.status) {
      filter.push({ term: { status: params.status } });
    }
    if (params.campaignId) {
      filter.push({ term: { campaignId: params.campaignId } });
    }
    if (params.q && params.q.trim()) {
      must.push({
        multi_match: {
          query: params.q.trim(),
          fields: ['recipientEmail^3', 'subject^2', 'campaignName'],
          type: 'best_fields',
          fuzziness: 'AUTO',
        },
      });
    }

    const sortField = params.sortBy ?? 'scheduledFor';
    const sortOrder = params.sortOrder ?? 'desc';
    const from = (params.page - 1) * params.limit;

    try {
      const response = await client.search<IndexedEmailDocument>({
        index: env.ELASTICSEARCH_INDEX,
        from,
        size: params.limit,
        query: {
          bool: {
            must: must.length > 0 ? must : [{ match_all: {} }],
            filter,
          },
        },
        sort: [{ [sortField]: { order: sortOrder, unmapped_type: 'date' } }],
      });

      const totalObj = response.hits.total;
      const total = typeof totalObj === 'number' ? totalObj : totalObj?.value ?? 0;

      const hits = response.hits.hits
        .map((h) => h._source)
        .filter((src): src is IndexedEmailDocument => Boolean(src));

      return {
        hits,
        total,
        page: params.page,
        limit: params.limit,
        totalPages: Math.max(1, Math.ceil(total / params.limit)),
      };
    } catch (err) {
      throw new ServiceUnavailableError(
        `Elasticsearch search failed: ${err instanceof Error ? err.message : 'unavailable'}`,
        'ELASTICSEARCH_UNAVAILABLE'
      );
    }
  }
}

export const elasticsearchService = new ElasticsearchService();

export function resetElasticsearchIndexState(): void {
  indexInitialized = false;
}

