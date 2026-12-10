import { Client } from '@elastic/elasticsearch';
import { env } from './env';
import { logger } from './logger';

let esClient: Client | null = null;

export function getElasticsearchClient(): Client | null {
  if (!env.isElasticsearchConfigured) {
    return null;
  }
  if (!esClient) {
    esClient = new Client({
      node: env.ELASTICSEARCH_URL,
      ...(env.ELASTICSEARCH_API_KEY
        ? { auth: { apiKey: env.ELASTICSEARCH_API_KEY } }
        : {}),
      requestTimeout: 5000,
      maxRetries: 2,
    });
  }
  return esClient;
}

export async function checkElasticsearchHealth(): Promise<{
  ok: boolean;
  status?: string;
  error?: string;
}> {
  const client = getElasticsearchClient();
  if (!client) {
    return { ok: false, error: 'Elasticsearch URL not configured' };
  }
  try {
    const health = await client.cluster.health({ timeout: '3s' });
    return {
      ok: health.status === 'green' || health.status === 'yellow',
      status: health.status,
    };
  } catch (err) {
    logger.warn('Elasticsearch health check failed', {
      error: err instanceof Error ? err.message : String(err),
    });
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Elasticsearch unreachable',
    };
  }
}

