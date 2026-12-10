import type { Request, Response } from 'express';
import { checkElasticsearchHealth } from '../config/elasticsearch';
import { env } from '../config/env';
import { checkDatabaseHealth } from '../config/prisma';
import { checkRedisHealth } from '../config/redis';
import { sendMailViaSmtp, verifySmtpConnection } from '../integrations/smtpTransport';
import type { AuthenticatedRequest } from '../middleware/auth';
import { getQueueStats } from '../queues/emailQueue';
import { outboxService } from '../services/outboxService';

export async function getSystemHealth(_req: Request, res: Response): Promise<void> {
  const [database, redis, elasticsearch, smtp] = await Promise.all([
    checkDatabaseHealth(),
    checkRedisHealth(),
    checkElasticsearchHealth(),
    verifySmtpConnection(),
  ]);

  const coreHealthy = database.ok && redis.ok;
  res.status(coreHealthy ? 200 : 503).json({
    success: coreHealthy,
    data: {
      status: coreHealthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      services: {
        database,
        redis,
        elasticsearch,
        smtp,
      },
      configuration: {
        googleOAuthConfigured: env.isGoogleOAuthConfigured,
        slackConfigured: env.isSlackConfigured,
        smtpConfigured: env.isSmtpConfigured,
        elasticsearchConfigured: env.isElasticsearchConfigured,
      },
    },
  });
}

export async function verifyEmailTransport(_req: Request, res: Response): Promise<void> {
  const result = await verifySmtpConnection();
  res.status(result.ok ? 200 : 503).json({
    success: result.ok,
    data: result,
  });
}

export async function sendTestEmail(req: AuthenticatedRequest, res: Response): Promise<void> {
  const recipient = (req.body?.to as string | undefined) || req.user!.email;
  const result = await sendMailViaSmtp({
    to: recipient,
    subject: 'ReachInbox Scheduler - SMTP Verification Test',
    body: `This is a live SMTP verification email sent at ${new Date().toISOString()} from ReachInbox Email Scheduler.`,
  });

  res.json({
    success: true,
    data: result,
  });
}

export async function getQueueMetrics(_req: AuthenticatedRequest, res: Response): Promise<void> {
  const stats = await getQueueStats();
  res.json({
    success: true,
    data: stats,
  });
}

export async function triggerOutboxReconciliation(
  _req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const [outbox, reconcile] = await Promise.all([
    outboxService.processPendingEvents(100),
    outboxService.reconcileMissingAndStaleJobs(),
  ]);

  res.json({
    success: true,
    data: {
      outbox,
      reconcile,
    },
  });
}

