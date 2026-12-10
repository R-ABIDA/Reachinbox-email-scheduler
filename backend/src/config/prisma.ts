import { PrismaClient } from '@prisma/client';
import { env } from './env';
import { logger } from './logger';

declare global {
  // eslint-disable-next-line no-var
  var __reachinboxPrisma: PrismaClient | undefined;
}

export const prisma: PrismaClient =
  globalThis.__reachinboxPrisma ??
  new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (!env.isProduction) {
  globalThis.__reachinboxPrisma = prisma;
}

export async function checkDatabaseHealth(): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
  const start = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, latencyMs: Date.now() - start };
  } catch (err) {
    logger.error('PostgreSQL health check failed', { err });
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Database connection error',
    };
  }
}

