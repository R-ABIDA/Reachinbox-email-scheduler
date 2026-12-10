import { Queue } from 'bullmq';
import { createRedisConnection } from '../config/redis';
import { logger } from '../config/logger';
import type { EmailJobPayload } from '../types';

export const EMAIL_QUEUE_NAME = 'reachinbox-email-delivery';

let emailQueue: Queue<EmailJobPayload> | null = null;

export function buildEmailJobId(emailId: string): string {
  // Deterministic stable ID without colons (BullMQ reserves ':')
  return `email_${emailId}`;
}

export function getEmailQueue(): Queue<EmailJobPayload> {
  if (!emailQueue) {
    emailQueue = new Queue<EmailJobPayload>(EMAIL_QUEUE_NAME, {
      connection: createRedisConnection('bullmq-queue'),
      defaultJobOptions: {
        attempts: 5,
        backoff: {
          type: 'exponential',
          delay: 5000,
        },
        removeOnComplete: {
          age: 24 * 3600,
          count: 2000,
        },
        removeOnFail: {
          age: 7 * 24 * 3600,
          count: 5000,
        },
      },
    });
  }
  return emailQueue;
}

export async function closeEmailQueue(): Promise<void> {
  if (emailQueue) {
    await emailQueue.close();
    emailQueue = null;
  }
}

export async function enqueueEmailJob(
  payload: EmailJobPayload,
  scheduledFor: Date
): Promise<{ enqueued: boolean; jobId: string; reason?: string }> {
  const queue = getEmailQueue();
  const jobId = buildEmailJobId(payload.emailId);
  const existingJob = await queue.getJob(jobId);

  if (existingJob) {
    const state = await existingJob.getState();
    if (state === 'waiting' || state === 'delayed' || state === 'active' || state === 'prioritized') {
      return { enqueued: false, jobId, reason: `ACTIVE_JOB_${state.toUpperCase()}` };
    }
    if (state === 'completed') {
      return { enqueued: false, jobId, reason: 'ALREADY_COMPLETED' };
    }
    // If the old job is in 'failed' state during explicit recovery, remove it before re-adding
    if (state === 'failed') {
      await existingJob.remove();
    }
  }

  const delayMs = Math.max(0, scheduledFor.getTime() - Date.now());
  await queue.add('send-email', payload, {
    jobId,
    delay: delayMs,
  });

  logger.debug('Enqueued BullMQ email job', {
    jobId,
    emailId: payload.emailId,
    delayMs,
  });

  return { enqueued: true, jobId };
}

export async function getQueueStats(): Promise<{
  queueName: string;
  waiting: number;
  delayed: number;
  active: number;
  completed: number;
  failed: number;
  paused: boolean;
}> {
  const queue = getEmailQueue();
  const [counts, paused] = await Promise.all([
    queue.getJobCounts('waiting', 'delayed', 'active', 'completed', 'failed'),
    queue.isPaused(),
  ]);

  return {
    queueName: EMAIL_QUEUE_NAME,
    waiting: counts.waiting ?? 0,
    delayed: counts.delayed ?? 0,
    active: counts.active ?? 0,
    completed: counts.completed ?? 0,
    failed: counts.failed ?? 0,
    paused,
  };
}

