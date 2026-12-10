import crypto from 'node:crypto';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { buildEmailJobId } from '../queues/emailQueue';
import type { PaginationMeta } from '../types';
import { sha256Hex } from '../utils/crypto';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';
import { isValidEmail, normalizeEmail } from '../utils/leadParser';
import { outboxService } from './outboxService';

export interface CreateCampaignInput {
  name: string;
  subject: string;
  body: string;
  leadIds: string[];
  recipientEmails: string[];
  senderAccountId?: string;
  startTime: string;
  delaySeconds: number;
  hourlyLimit: number;
  scheduleImmediately?: boolean;
}

export interface UpdateCampaignInput {
  name?: string;
  subject?: string;
  body?: string;
  leadIds?: string[];
  recipientEmails?: string[];
  senderAccountId?: string;
  startTime?: string;
  delaySeconds?: number;
  hourlyLimit?: number;
}

interface ResolvedRecipient {
  email: string;
  leadId: string | null;
}

export class CampaignService {
  private async resolveRecipients(
    userId: string,
    leadIds: string[],
    recipientEmails: string[]
  ): Promise<ResolvedRecipient[]> {
    const map = new Map<string, ResolvedRecipient>();

    if (leadIds.length > 0) {
      const leads = await prisma.lead.findMany({
        where: {
          userId,
          id: { in: leadIds },
        },
        select: { id: true, email: true },
      });

      if (leads.length !== new Set(leadIds).size) {
        throw new BadRequestError(
          'One or more selected leads do not exist or belong to another user.',
          'INVALID_LEAD_SELECTION'
        );
      }

      for (const lead of leads) {
        const normalized = normalizeEmail(lead.email);
        if (isValidEmail(normalized) && !map.has(normalized)) {
          map.set(normalized, { email: normalized, leadId: lead.id });
        }
      }
    }

    for (const rawEmail of recipientEmails) {
      const normalized = normalizeEmail(rawEmail);
      if (!isValidEmail(normalized)) {
        throw new BadRequestError(`Invalid recipient email: ${rawEmail}`, 'INVALID_RECIPIENT_EMAIL');
      }
      if (!map.has(normalized)) {
        map.set(normalized, { email: normalized, leadId: null });
      }
    }

    const resolved = Array.from(map.values());
    if (resolved.length === 0) {
      throw new BadRequestError(
        'A campaign must have at least one valid recipient.',
        'EMPTY_RECIPIENTS'
      );
    }

    return resolved;
  }

  async createCampaign(userId: string, input: CreateCampaignInput) {
    const startDate = new Date(input.startTime);
    if (Number.isNaN(startDate.getTime())) {
      throw new BadRequestError('Invalid startTime provided', 'INVALID_START_TIME');
    }

    const recipients = await this.resolveRecipients(
      userId,
      input.leadIds,
      input.recipientEmails
    );

    let senderAccountId: string | null = null;
    if (input.senderAccountId) {
      const selectedSender = await prisma.senderAccount.findFirst({
        where: { id: input.senderAccountId, userId },
        select: { id: true },
      });
      if (!selectedSender) {
        throw new BadRequestError('Selected sender account not found.', 'INVALID_SENDER');
      }
      senderAccountId = selectedSender.id;
    } else {
      const defaultSender = await prisma.senderAccount.findFirst({
        where: { userId, isDefault: true },
        select: { id: true },
      });
      senderAccountId = defaultSender?.id ?? null;
    }

    const campaignId = crypto.randomUUID();

    const campaign = await prisma.$transaction(async (tx) => {
      const created = await tx.emailCampaign.create({
        data: {
          id: campaignId,
          userId,
          senderAccountId,
          name: input.name,
          subject: input.subject,
          body: input.body,
          status: 'DRAFT',
          startTime: startDate,
          delaySeconds: input.delaySeconds,
          hourlyLimit: input.hourlyLimit,
          totalRecipients: recipients.length,
          idempotencyKey: sha256Hex(`campaign:${userId}:${campaignId}`),
        },
      });

      const emailRows = recipients.map((recipient, idx) => {
        const emailId = crypto.randomUUID();
        const scheduledFor = new Date(startDate.getTime() + idx * input.delaySeconds * 1000);
        return {
          id: emailId,
          userId,
          campaignId: created.id,
          leadId: recipient.leadId,
          senderAccountId,
          recipientEmail: recipient.email,
          subject: input.subject,
          body: input.body,
          status: 'PENDING' as const,
          scheduledFor,
          sequenceNumber: idx,
          bullmqJobId: buildEmailJobId(emailId),
          idempotencyKey: sha256Hex(`${created.id}:${recipient.email}`),
        };
      });

      await tx.email.createMany({ data: emailRows });

      return created;
    });

    if (input.scheduleImmediately) {
      return this.scheduleCampaign(userId, campaign.id);
    }

    return this.getCampaignById(userId, campaign.id, { page: 1, limit: 25 });
  }

  async updateCampaign(userId: string, campaignId: string, input: UpdateCampaignInput) {
    const existing = await prisma.emailCampaign.findFirst({
      where: { id: campaignId, userId },
    });
    if (!existing) {
      throw new NotFoundError('Campaign not found');
    }
    if (existing.status !== 'DRAFT') {
      throw new ConflictError(
        'Only DRAFT campaigns can be edited before scheduling.',
        'CAMPAIGN_NOT_EDITABLE'
      );
    }

    const nextStartTime = input.startTime ? new Date(input.startTime) : existing.startTime;
    const nextDelaySeconds = input.delaySeconds ?? existing.delaySeconds;
    const nextHourlyLimit = input.hourlyLimit ?? existing.hourlyLimit;
    const nextSubject = input.subject ?? existing.subject;
    const nextBody = input.body ?? existing.body;
    const nextName = input.name ?? existing.name;

    let recipients: ResolvedRecipient[] | null = null;
    if (input.leadIds !== undefined || input.recipientEmails !== undefined) {
      recipients = await this.resolveRecipients(
        userId,
        input.leadIds ?? [],
        input.recipientEmails ?? []
      );
    }

    await prisma.$transaction(async (tx) => {
      if (recipients) {
        await tx.email.deleteMany({ where: { campaignId } });
        const emailRows = recipients.map((recipient, idx) => {
          const emailId = crypto.randomUUID();
          const scheduledFor = new Date(
            nextStartTime.getTime() + idx * nextDelaySeconds * 1000
          );
          return {
            id: emailId,
            userId,
            campaignId,
            leadId: recipient.leadId,
            senderAccountId: existing.senderAccountId,
            recipientEmail: recipient.email,
            subject: nextSubject,
            body: nextBody,
            status: 'PENDING' as const,
            scheduledFor,
            sequenceNumber: idx,
            bullmqJobId: buildEmailJobId(emailId),
            idempotencyKey: sha256Hex(`${campaignId}:${recipient.email}`),
          };
        });
        await tx.email.createMany({ data: emailRows });
      } else {
        const currentEmails = await tx.email.findMany({
          where: { campaignId },
          orderBy: { sequenceNumber: 'asc' },
          select: { id: true, sequenceNumber: true },
        });
        for (const em of currentEmails) {
          await tx.email.update({
            where: { id: em.id },
            data: {
              subject: nextSubject,
              body: nextBody,
              scheduledFor: new Date(
                nextStartTime.getTime() + em.sequenceNumber * nextDelaySeconds * 1000
              ),
            },
          });
        }
      }

      await tx.emailCampaign.update({
        where: { id: campaignId },
        data: {
          name: nextName,
          subject: nextSubject,
          body: nextBody,
          startTime: nextStartTime,
          delaySeconds: nextDelaySeconds,
          hourlyLimit: nextHourlyLimit,
          ...(recipients ? { totalRecipients: recipients.length } : {}),
        },
      });
    });

    return this.getCampaignById(userId, campaignId, { page: 1, limit: 25 });
  }

  async scheduleCampaign(userId: string, campaignId: string) {
    const campaign = await prisma.emailCampaign.findFirst({
      where: { id: campaignId, userId },
      include: {
        emails: {
          orderBy: { sequenceNumber: 'asc' },
        },
      },
    });

    if (!campaign) {
      throw new NotFoundError('Campaign not found');
    }

    if (campaign.status !== 'DRAFT') {
      throw new ConflictError(
        `Campaign is already in ${campaign.status} state and cannot be scheduled again.`,
        'CAMPAIGN_ALREADY_SCHEDULED'
      );
    }

    if (campaign.emails.length === 0) {
      throw new BadRequestError('Cannot schedule an empty campaign with 0 emails.', 'EMPTY_CAMPAIGN');
    }

    await prisma.$transaction(async (tx) => {
      const updated = await tx.emailCampaign.updateMany({
        where: { id: campaignId, userId, status: 'DRAFT' },
        data: {
          status: 'SCHEDULED',
          scheduledAt: new Date(),
        },
      });

      if (updated.count === 0) {
        throw new ConflictError('Campaign was already scheduled concurrently.', 'CAMPAIGN_ALREADY_SCHEDULED');
      }

      const scheduleEvents = campaign.emails.map((email) => ({
        aggregateType: 'EMAIL_SCHEDULE' as const,
        aggregateId: email.id,
        eventType: 'SCHEDULE_EMAIL',
        payload: {
          emailId: email.id,
          campaignId: campaign.id,
          userId,
          recipientEmail: email.recipientEmail,
          sequenceNumber: email.sequenceNumber,
          hourlyLimit: campaign.hourlyLimit,
          delaySeconds: campaign.delaySeconds,
          idempotencyKey: email.idempotencyKey,
          scheduledFor: email.scheduledFor.toISOString(),
        },
        status: 'PENDING' as const,
        idempotencyKey: `schedule_${email.id}`,
        nextRetryAt: new Date(),
      }));

      const esIndexEvents = campaign.emails.map((email) => ({
        aggregateType: 'ELASTICSEARCH_INDEX' as const,
        aggregateId: email.id,
        eventType: 'INDEX_EMAIL',
        payload: {
          emailId: email.id,
          eventType: 'INDEX_EMAIL',
        },
        status: 'PENDING' as const,
        idempotencyKey: `es_init_${email.id}`,
        nextRetryAt: new Date(),
      }));

      await tx.outboxEvent.createMany({
        data: [...scheduleEvents, ...esIndexEvents],
        skipDuplicates: true,
      });
    });

    // Immediately flush outbox to BullMQ (non-fatal if Redis is down; reconciler/poller retries)
    try {
      await outboxService.processPendingEvents(campaign.emails.length * 2 + 10);
    } catch (err) {
      logger.warn('Immediate outbox flush after scheduling had errors; background poller will retry', {
        campaignId,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    return this.getCampaignById(userId, campaignId, { page: 1, limit: 25 });
  }

  async listCampaigns(
    userId: string,
    params: { page: number; limit: number; status?: string; search?: string }
  ): Promise<{ campaigns: unknown[]; pagination: PaginationMeta }> {
    const where = {
      userId,
      ...(params.status ? { status: params.status as never } : {}),
      ...(params.search
        ? {
          OR: [
            { name: { contains: params.search, mode: 'insensitive' as const } },
            { subject: { contains: params.search, mode: 'insensitive' as const } },
          ],
        }
        : {}),
    };

    const [campaigns, total] = await Promise.all([
      prisma.emailCampaign.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      prisma.emailCampaign.count({ where }),
    ]);

    const campaignIds = campaigns.map((c) => c.id);
    const statusGrouped =
      campaignIds.length > 0
        ? await prisma.email.groupBy({
          by: ['campaignId', 'status'],
          where: { campaignId: { in: campaignIds } },
          _count: { status: true },
        })
        : [];

    const statsByCampaign = new Map<string, Record<string, number>>();
    for (const row of statusGrouped) {
      const current = statsByCampaign.get(row.campaignId) ?? {
        PENDING: 0,
        SCHEDULED: 0,
        PROCESSING: 0,
        SENT: 0,
        FAILED: 0,
      };
      current[row.status] = row._count.status;
      statsByCampaign.set(row.campaignId, current);
    }

    const enriched = campaigns.map((c) => ({
      ...c,
      emailCounts: statsByCampaign.get(c.id) ?? {
        PENDING: 0,
        SCHEDULED: 0,
        PROCESSING: 0,
        SENT: 0,
        FAILED: 0,
      },
    }));

    return {
      campaigns: enriched,
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / params.limit)),
      },
    };
  }

  async getCampaignById(
    userId: string,
    campaignId: string,
    emailQuery: { page: number; limit: number; status?: string }
  ) {
    const campaign = await prisma.emailCampaign.findFirst({
      where: { id: campaignId, userId },
    });

    if (!campaign) {
      throw new NotFoundError('Campaign not found');
    }

    const emailWhere = {
      campaignId,
      userId,
      ...(emailQuery.status ? { status: emailQuery.status as never } : {}),
    };

    const [emails, emailTotal, groupedCounts] = await Promise.all([
      prisma.email.findMany({
        where: emailWhere,
        orderBy: { sequenceNumber: 'asc' },
        skip: (emailQuery.page - 1) * emailQuery.limit,
        take: emailQuery.limit,
      }),
      prisma.email.count({ where: emailWhere }),
      prisma.email.groupBy({
        by: ['status'],
        where: { campaignId, userId },
        _count: { status: true },
      }),
    ]);

    const emailCounts = {
      PENDING: 0,
      SCHEDULED: 0,
      PROCESSING: 0,
      SENT: 0,
      FAILED: 0,
    };
    for (const row of groupedCounts) {
      emailCounts[row.status] = row._count.status;
    }

    return {
      campaign: {
        ...campaign,
        emailCounts,
      },
      emails,
      pagination: {
        page: emailQuery.page,
        limit: emailQuery.limit,
        total: emailTotal,
        totalPages: Math.max(1, Math.ceil(emailTotal / emailQuery.limit)),
      },
    };
  }

  async deleteCampaign(userId: string, campaignId: string): Promise<void> {
    const campaign = await prisma.emailCampaign.findFirst({
      where: { id: campaignId, userId },
      select: { id: true, status: true },
    });
    if (!campaign) {
      throw new NotFoundError('Campaign not found');
    }
    if (campaign.status === 'PROCESSING') {
      throw new ConflictError('Cannot delete an actively processing campaign.', 'CAMPAIGN_ACTIVE');
    }
    await prisma.emailCampaign.delete({ where: { id: campaign.id } });
  }
}

export const campaignService = new CampaignService();

