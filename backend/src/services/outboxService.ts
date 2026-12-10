import { env } from '../config/env';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { elasticsearchService } from '../integrations/elasticsearchService';
import { buildEmailJobId, enqueueEmailJob, getEmailQueue } from '../queues/emailQueue';
import type { EmailJobPayload } from '../types';

export interface OutboxProcessStats {
  claimed: number;
  published: number;
  retried: number;
  permanentlyFailed: number;
}

export interface ReconciliationStats {
  checkedEmails: number;
  requeuedMissingJobs: number;
  recoveredStaleLocks: number;
  recoveryErrors: Array<{ emailId: string; error: string }>;
}

export class OutboxService {
  async processPendingEvents(batchSize = 50): Promise<OutboxProcessStats> {
    const now = new Date();
    const stats: OutboxProcessStats = {
      claimed: 0,
      published: 0,
      retried: 0,
      permanentlyFailed: 0,
    };

    // Recover any stale PROCESSING locks older than 60 seconds
    await prisma.outboxEvent.updateMany({
      where: {
        status: 'PROCESSING',
        lockedAt: { lt: new Date(now.getTime() - 60_000) },
      },
      data: {
        status: 'PENDING',
        lockedAt: null,
        lastError: 'Recovered from stale outbox lock',
      },
    });

    const candidates = await prisma.outboxEvent.findMany({
      where: {
        status: 'PENDING',
        nextRetryAt: { lte: now },
      },
      orderBy: { createdAt: 'asc' },
      take: batchSize,
    });

    for (const event of candidates) {
      const claim = await prisma.outboxEvent.updateMany({
        where: { id: event.id, status: 'PENDING' },
        data: { status: 'PROCESSING', lockedAt: new Date() },
      });

      if (claim.count === 0) continue;
      stats.claimed += 1;

      try {
        if (event.aggregateType === 'EMAIL_SCHEDULE') {
          const payload = event.payload as unknown as EmailJobPayload & { scheduledFor: string };
          const scheduledFor = new Date(payload.scheduledFor);
          const result = await enqueueEmailJob(
            {
              emailId: payload.emailId,
              campaignId: payload.campaignId,
              userId: payload.userId,
              recipientEmail: payload.recipientEmail,
              sequenceNumber: payload.sequenceNumber,
              hourlyLimit: payload.hourlyLimit,
              delaySeconds: payload.delaySeconds,
              idempotencyKey: payload.idempotencyKey,
            },
            scheduledFor
          );

          await prisma.email.updateMany({
            where: {
              id: payload.emailId,
              status: 'PENDING',
            },
            data: {
              status: 'SCHEDULED',
              bullmqJobId: result.jobId,
            },
          });
        } else if (event.aggregateType === 'ELASTICSEARCH_INDEX') {
          if (env.isElasticsearchConfigured) {
            await elasticsearchService.indexEmailById(event.aggregateId);
          }
        }

        await prisma.outboxEvent.update({
          where: { id: event.id },
          data: {
            status: 'PUBLISHED',
            publishedAt: new Date(),
            lockedAt: null,
            lastError: null,
          },
        });
        stats.published += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const nextRetryCount = event.retryCount + 1;
        const exhausted = nextRetryCount >= event.maxRetries;
        const backoffMs = Math.min(300_000, Math.pow(2, nextRetryCount) * 1000);

        await prisma.outboxEvent.update({
          where: { id: event.id },
          data: {
            status: exhausted ? 'FAILED' : 'PENDING',
            retryCount: nextRetryCount,
            nextRetryAt: new Date(Date.now() + backoffMs),
            lockedAt: null,
            lastError: message.slice(0, 1000),
          },
        });

        if (exhausted) {
          stats.permanentlyFailed += 1;
          logger.error('Outbox event permanently failed', {
            outboxEventId: event.id,
            aggregateType: event.aggregateType,
            aggregateId: event.aggregateId,
            error: message,
          });
        } else {
          stats.retried += 1;
          logger.warn('Outbox event failed; scheduled retry', {
            outboxEventId: event.id,
            retryCount: nextRetryCount,
            error: message,
          });
        }
      }
    }

    return stats;
  }

  /**
   * Reconciles PostgreSQL email & campaign state against actual BullMQ jobs in Redis.
   * Detects missing BullMQ jobs (e.g. after Redis flush/restart) and stale PROCESSING
   * records left by crashed workers, and re-enqueues them safely using stable job IDs.
   */
  async reconcileMissingAndStaleJobs(): Promise<ReconciliationStats> {
    const now = new Date();
    const staleThreshold = new Date(now.getTime() - 120_000);
    const stats: ReconciliationStats = {
      checkedEmails: 0,
      requeuedMissingJobs: 0,
      recoveredStaleLocks: 0,
      recoveryErrors: [],
    };

    const queue = getEmailQueue();

    const activeEmails = await prisma.email.findMany({
      where: {
        status: { in: ['PENDING', 'SCHEDULED', 'PROCESSING'] },
        campaign: {
          status: { in: ['SCHEDULED', 'PROCESSING'] },
        },
      },
      include: {
        campaign: {
          select: {
            id: true,
            hourlyLimit: true,
            delaySeconds: true,
          },
        },
      },
      take: 250,
      orderBy: { scheduledFor: 'asc' },
    });

    stats.checkedEmails = activeEmails.length;

    for (const email of activeEmails) {
      try {
        // Recover emails stuck in PROCESSING beyond staleThreshold (worker crash)
        if (email.status === 'PROCESSING') {
          if (email.updatedAt > staleThreshold) {
            continue;
          }

          await prisma.emailDeliveryAttempt.updateMany({
            where: {
              emailId: email.id,
              status: 'STARTED',
            },
            data: {
              status: 'AMBIGUOUS_CRASH',
              finishedAt: new Date(),
              errorCode: 'WORKER_CRASH_RECOVERY',
              errorMessage:
                'Worker stalled or crashed during SMTP attempt; delivery outcome ambiguous.',
            },
          });

          if (email.attemptCount >= email.maxAttempts) {
            await prisma.email.update({
              where: { id: email.id },
              data: {
                status: 'FAILED',
                failedAt: new Date(),
                errorMessage:
                  'Max attempts reached after worker crash recovery (ambiguous SMTP outcome).',
              },
            });
            continue;
          }

          await prisma.email.update({
            where: { id: email.id },
            data: {
              status: 'SCHEDULED',
              errorMessage: 'Recovered from stale PROCESSING state after worker interruption.',
            },
          });
          stats.recoveredStaleLocks += 1;
        }

        const jobId = email.bullmqJobId || buildEmailJobId(email.id);
        const existingJob = await queue.getJob(jobId);

        let needsEnqueue = false;
        if (!existingJob) {
          needsEnqueue = true;
        } else {
          const state = await existingJob.getState();
          if (state === 'failed' || state === 'unknown') {
            needsEnqueue = true;
          }
        }

        if (needsEnqueue) {
          const result = await enqueueEmailJob(
            {
              emailId: email.id,
              campaignId: email.campaignId,
              userId: email.userId,
              recipientEmail: email.recipientEmail,
              sequenceNumber: email.sequenceNumber,
              hourlyLimit: email.campaign.hourlyLimit,
              delaySeconds: email.campaign.delaySeconds,
              idempotencyKey: email.idempotencyKey,
            },
            email.scheduledFor
          );

          await prisma.email.update({
            where: { id: email.id },
            data: {
              status: 'SCHEDULED',
              bullmqJobId: result.jobId,
            },
          });
          stats.requeuedMissingJobs += 1;
        }
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        logger.error('Reconciliation error for email', {
          emailId: email.id,
          error: errorMsg,
        });
        stats.recoveryErrors.push({ emailId: email.id, error: errorMsg });
        await prisma.email.update({
          where: { id: email.id },
          data: {
            errorMessage: `Recovery error: ${errorMsg.slice(0, 500)}`,
          },
        }).catch(() => undefined);
      }
    }

    return stats;
  }
}

export const outboxService = new OutboxService();

