import { DelayedError, Job, Worker } from 'bullmq';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { createRedisConnection } from '../config/redis';
import { elasticsearchService } from '../integrations/elasticsearchService';
import { slackService } from '../integrations/slackService';
import { classifySmtpError, sendMailViaSmtp } from '../integrations/smtpTransport';
import { EMAIL_QUEUE_NAME } from '../queues/emailQueue';
import { rateLimiterService } from '../services/rateLimiterService';
import type { EmailJobPayload } from '../types';

const WORKER_ID = `worker_${process.pid}`;

export async function refreshCampaignStatus(campaignId: string): Promise<void> {
  const grouped = await prisma.email.groupBy({
    by: ['status'],
    where: { campaignId },
    _count: { status: true },
  });

  const counts: Record<string, number> = {};
  let total = 0;
  for (const row of grouped) {
    counts[row.status] = row._count.status;
    total += row._count.status;
  }

  const sent = counts.SENT ?? 0;
  const failed = counts.FAILED ?? 0;
  const remaining = (counts.PENDING ?? 0) + (counts.SCHEDULED ?? 0) + (counts.PROCESSING ?? 0);

  if (total === 0) return;

  if (remaining > 0) {
    await prisma.emailCampaign.updateMany({
      where: { id: campaignId, status: { in: ['SCHEDULED', 'PROCESSING'] } },
      data: { status: 'PROCESSING' },
    });
    return;
  }

  let finalStatus: 'COMPLETED' | 'PARTIAL_FAILURE' | 'FAILED' = 'COMPLETED';
  if (failed > 0 && sent > 0) {
    finalStatus = 'PARTIAL_FAILURE';
  } else if (failed === total) {
    finalStatus = 'FAILED';
  }

  await prisma.emailCampaign.update({
    where: { id: campaignId },
    data: {
      status: finalStatus,
      completedAt: new Date(),
    },
  });
}

export async function processEmailJob(
  job: Job<EmailJobPayload>,
  token?: string
): Promise<{ status: string; messageId?: string }> {
  const { emailId, campaignId, userId, hourlyLimit, delaySeconds } = job.data;

  const email = await prisma.email.findUnique({
    where: { id: emailId },
    include: {
      senderAccount: {
        select: {
          id: true,
          email: true,
          name: true,
        },
      },
      campaign: {
        select: {
          id: true,
          name: true,
          status: true,
          hourlyLimit: true,
          delaySeconds: true,
        },
      },
    },
  });

  if (!email) {
    logger.warn('Email record not found for job; skipping', { emailId, jobId: job.id });
    return { status: 'SKIPPED_NOT_FOUND' };
  }

  if (email.status === 'SENT') {
    logger.info('Email already marked SENT; skipping duplicate delivery', { emailId });
    return { status: 'ALREADY_SENT', messageId: email.providerMessageId ?? undefined };
  }

  if (email.campaign.status === 'PAUSED') {
    await job.moveToDelayed(Date.now() + 60_000, token);
    throw new DelayedError();
  }

  const effectiveHourlyLimit = email.campaign.hourlyLimit ?? hourlyLimit;
  const effectiveDelaySeconds = email.campaign.delaySeconds ?? delaySeconds;
  const nextAttemptNumber = email.attemptCount + 1;

  // Enforce distributed rate limits atomically in Redis BEFORE SMTP attempt (per-sender when assigned).
  // Retries also pass through here so they never bypass hourly limits or min delays.
  const reservation = await rateLimiterService.reserveSendingSlot({
    userId,
    scopeKey: email.senderAccountId || userId,
    emailId,
    attemptNumber: nextAttemptNumber,
    hourlyLimit: effectiveHourlyLimit,
    delaySeconds: effectiveDelaySeconds,
  });

  if (!reservation.allowed) {
    const deferredUntil = new Date(Date.now() + Math.max(1000, reservation.retryDelayMs));

    await prisma.emailDeliveryAttempt.create({
      data: {
        emailId,
        attemptNumber: nextAttemptNumber,
        status: 'DEFERRED_RATE_LIMIT',
        workerId: WORKER_ID,
        errorCode: reservation.reason,
        errorMessage: `Deferred due to ${reservation.reason} until ${deferredUntil.toISOString()}`,
        finishedAt: new Date(),
      },
    });

    await prisma.email.update({
      where: { id: emailId },
      data: {
        status: 'SCHEDULED',
        scheduledFor: deferredUntil,
      },
    });

    if (reservation.reason === 'HOURLY_LIMIT') {
      await rateLimiterService.recordRateLimitEvent({
        userId,
        campaignId,
        emailId,
        eventType: 'HOURLY_LIMIT_REACHED',
        windowKey: reservation.windowKey,
        limitValue: effectiveHourlyLimit,
        currentCount: reservation.currentCount,
        deferredUntil,
        details: `Hourly limit (${effectiveHourlyLimit}) reached; deferred until next UTC hour.`,
      });

      // Fire-and-forget safe Slack alert (errors caught inside slackService)
      await slackService.sendRateLimitAlert({
        userId,
        campaignId,
        campaignName: email.campaign.name,
        windowKey: reservation.windowKey,
        hourlyLimit: effectiveHourlyLimit,
        currentCount: reservation.currentCount,
        deferredUntil,
      });
    } else if (reservation.reason === 'MIN_DELAY') {
      await rateLimiterService.recordRateLimitEvent({
        userId,
        campaignId,
        emailId,
        eventType: 'MIN_DELAY_DEFERRED',
        windowKey: reservation.windowKey,
        limitValue: effectiveDelaySeconds,
        currentCount: reservation.currentCount,
        deferredUntil,
        details: `Minimum delay (${effectiveDelaySeconds}s) enforced; deferred by ${reservation.retryDelayMs}ms.`,
      });
    }

    await job.moveToDelayed(deferredUntil.getTime(), token);
    throw new DelayedError();
  }

  // Optimistic transition guard prevents two workers from concurrently delivering the same email
  const claim = await prisma.email.updateMany({
    where: {
      id: emailId,
      status: { in: ['PENDING', 'SCHEDULED'] },
    },
    data: {
      status: 'PROCESSING',
      attemptCount: nextAttemptNumber,
    },
  });

  if (claim.count === 0) {
    logger.info('Email claimed by another worker or already processed', { emailId });
    return { status: 'SKIPPED_ALREADY_CLAIMED' };
  }

  const attempt = await prisma.emailDeliveryAttempt.create({
    data: {
      emailId,
      attemptNumber: nextAttemptNumber,
      status: 'STARTED',
      workerId: WORKER_ID,
    },
  });

  try {
    const senderFrom = email.senderAccount
      ? email.senderAccount.name
        ? `${email.senderAccount.name} <${email.senderAccount.email}>`
        : email.senderAccount.email
      : undefined;

    const smtpResult = await sendMailViaSmtp({
      to: email.recipientEmail,
      subject: email.subject,
      body: email.body,
      from: senderFrom,
      headers: {
        'X-ReachInbox-Campaign-Id': campaignId,
        'X-ReachInbox-Email-Id': emailId,
        'X-ReachInbox-Idempotency-Key': email.idempotencyKey,
      },
    });

    const sentAt = new Date();
    await prisma.$transaction([
      prisma.emailDeliveryAttempt.update({
        where: { id: attempt.id },
        data: {
          status: 'SENT',
          providerMessageId: smtpResult.messageId,
          etherealPreviewUrl: smtpResult.etherealPreviewUrl,
          finishedAt: sentAt,
        },
      }),
      prisma.email.update({
        where: { id: emailId },
        data: {
          status: 'SENT',
          sentAt,
          providerMessageId: smtpResult.messageId,
          etherealPreviewUrl: smtpResult.etherealPreviewUrl,
          errorMessage: null,
        },
      }),
    ]);

    await elasticsearchService.enqueueIndexSync(emailId, 'UPDATE_EMAIL_INDEX').catch((err) => {
      logger.warn('Failed to enqueue ES index sync after SENT', { emailId, err });
    });

    await refreshCampaignStatus(campaignId);

    return { status: 'SENT', messageId: smtpResult.messageId };
  } catch (err) {
    const classified = classifySmtpError(err);
    const isFinalFailure = classified.isPermanent || nextAttemptNumber >= email.maxAttempts;

    await prisma.$transaction([
      prisma.emailDeliveryAttempt.update({
        where: { id: attempt.id },
        data: {
          status: isFinalFailure ? 'PERMANENT_ERROR' : 'RETRYABLE_ERROR',
          errorCode: classified.code,
          errorMessage: classified.message.slice(0, 1000),
          finishedAt: new Date(),
        },
      }),
      prisma.email.update({
        where: { id: emailId },
        data: {
          status: isFinalFailure ? 'FAILED' : 'SCHEDULED',
          failedAt: isFinalFailure ? new Date() : null,
          errorMessage: classified.message.slice(0, 1000),
        },
      }),
    ]);

    await elasticsearchService.enqueueIndexSync(emailId, 'UPDATE_EMAIL_INDEX').catch(() => undefined);

    if (isFinalFailure) {
      await refreshCampaignStatus(campaignId);
      // Do not rethrow permanent failure so BullMQ does not retry a 5xx permanent error
      return { status: 'FAILED' };
    }

    // Rethrow retryable error so BullMQ schedules exponential backoff retry
    throw err;
  }
}

export function createEmailWorker(): Worker<EmailJobPayload> {
  const worker = new Worker<EmailJobPayload>(
    EMAIL_QUEUE_NAME,
    async (job, token) => processEmailJob(job, token),
    {
      connection: createRedisConnection('bullmq-worker'),
      concurrency: env.WORKER_CONCURRENCY,
      lockDuration: 60_000,
    }
  );

  worker.on('completed', (job, result) => {
    logger.debug('Worker completed job', { jobId: job.id, result });
  });

  worker.on('failed', (job, err) => {
    if (err instanceof DelayedError) return;
    logger.warn('Worker job failed', {
      jobId: job?.id,
      attemptsMade: job?.attemptsMade,
      error: err.message,
    });
  });

  worker.on('error', (err) => {
    logger.error('BullMQ worker error', { error: err.message });
  });

  return worker;
}

