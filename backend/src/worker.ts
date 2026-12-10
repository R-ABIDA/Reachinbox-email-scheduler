import { env } from './config/env';
import { logger } from './config/logger';
import { prisma } from './config/prisma';
import { closeRedisConnections } from './config/redis';
import { closeEmailQueue } from './queues/emailQueue';
import { outboxService } from './services/outboxService';
import { createEmailWorker } from './workers/emailWorker';

async function startWorker(): Promise<void> {
  logger.info('Starting ReachInbox BullMQ Email Worker...', {
    concurrency: env.WORKER_CONCURRENCY,
    outboxPollMs: env.OUTBOX_POLL_INTERVAL_MS,
    reconcileMs: env.RECONCILE_INTERVAL_MS,
  });

  // Initial startup recovery: flush pending outbox events & reconcile missing/stale jobs
  try {
    const outboxResult = await outboxService.processPendingEvents(100);
    const reconcileResult = await outboxService.reconcileMissingAndStaleJobs();
    logger.info('Startup recovery completed', { outboxResult, reconcileResult });
  } catch (err) {
    logger.warn('Startup recovery encountered an error (will retry on interval)', {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  const worker = createEmailWorker();

  const outboxTimer = setInterval(() => {
    void outboxService.processPendingEvents(50).catch((err) => {
      logger.warn('Outbox poll error', {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }, env.OUTBOX_POLL_INTERVAL_MS);

  const reconcileTimer = setInterval(() => {
    void outboxService.reconcileMissingAndStaleJobs().catch((err) => {
      logger.warn('Reconciliation interval error', {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }, env.RECONCILE_INTERVAL_MS);

  let shuttingDown = false;
  async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Received ${signal}; stopping worker gracefully...`);
    clearInterval(outboxTimer);
    clearInterval(reconcileTimer);

    await Promise.allSettled([
      worker.close(),
      closeEmailQueue(),
      closeRedisConnections(),
      prisma.$disconnect(),
    ]);
    logger.info('Worker shutdown complete');
    process.exit(0);
  }

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void startWorker();

