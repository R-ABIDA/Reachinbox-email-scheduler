import { app } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { prisma } from './config/prisma';
import { closeRedisConnections } from './config/redis';
import { closeEmailQueue } from './queues/emailQueue';

const server = app.listen(env.PORT, () => {
  logger.info(`ReachInbox Backend API listening on ${env.BACKEND_URL}`, {
    port: env.PORT,
    nodeEnv: env.NODE_ENV,
  });
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`Received ${signal}; shutting down API server gracefully...`);

  server.close(async () => {
    try {
      await Promise.allSettled([
        closeEmailQueue(),
        closeRedisConnections(),
        prisma.$disconnect(),
      ]);
      logger.info('API server shutdown complete');
      process.exit(0);
    } catch (err) {
      logger.error('Error during shutdown', { err });
      process.exit(1);
    }
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

