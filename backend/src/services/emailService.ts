import { prisma } from '../config/prisma';
import type { PaginationMeta } from '../types';
import { NotFoundError } from '../utils/errors';

export class EmailService {
  async listEmails(
    userId: string,
    params: {
      page: number;
      limit: number;
      status?: 'PENDING' | 'SCHEDULED' | 'PROCESSING' | 'SENT' | 'FAILED';
      campaignId?: string;
      search?: string;
      sortBy: 'scheduledFor' | 'createdAt' | 'sentAt';
      sortOrder: 'asc' | 'desc';
    }
  ): Promise<{ emails: unknown[]; pagination: PaginationMeta; globalCounts: Record<string, number> }> {
    const where = {
      userId,
      ...(params.status ? { status: params.status } : {}),
      ...(params.campaignId ? { campaignId: params.campaignId } : {}),
      ...(params.search
        ? {
            OR: [
              { recipientEmail: { contains: params.search, mode: 'insensitive' as const } },
              { subject: { contains: params.search, mode: 'insensitive' as const } },
              {
                campaign: {
                  name: { contains: params.search, mode: 'insensitive' as const },
                },
              },
            ],
          }
        : {}),
    };

    const [emails, total, grouped] = await Promise.all([
      prisma.email.findMany({
        where,
        include: {
          campaign: {
            select: { id: true, name: true, status: true },
          },
        },
        orderBy: { [params.sortBy]: params.sortOrder },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      prisma.email.count({ where }),
      prisma.email.groupBy({
        by: ['status'],
        where: { userId },
        _count: { status: true },
      }),
    ]);

    const globalCounts: Record<string, number> = {
      total: 0,
      PENDING: 0,
      SCHEDULED: 0,
      PROCESSING: 0,
      SENT: 0,
      FAILED: 0,
    };
    for (const row of grouped) {
      globalCounts[row.status] = row._count.status;
      globalCounts.total += row._count.status;
    }

    return {
      emails,
      globalCounts,
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / params.limit)),
      },
    };
  }

  async getEmailById(userId: string, emailId: string) {
    const email = await prisma.email.findFirst({
      where: { id: emailId, userId },
      include: {
        campaign: {
          select: {
            id: true,
            name: true,
            status: true,
            delaySeconds: true,
            hourlyLimit: true,
            startTime: true,
          },
        },
        attempts: {
          orderBy: { attemptNumber: 'asc' },
        },
      },
    });

    if (!email) {
      throw new NotFoundError('Email record not found');
    }

    return email;
  }

  async getDashboardMetrics(userId: string) {
    const [emailGrouped, totalCampaigns, totalLeads, recentRateLimitEvents] = await Promise.all([
      prisma.email.groupBy({
        by: ['status'],
        where: { userId },
        _count: { status: true },
      }),
      prisma.emailCampaign.count({ where: { userId } }),
      prisma.lead.count({ where: { userId } }),
      prisma.rateLimitEvent.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    const counts = {
      PENDING: 0,
      SCHEDULED: 0,
      PROCESSING: 0,
      SENT: 0,
      FAILED: 0,
    };
    let totalEmails = 0;
    for (const row of emailGrouped) {
      counts[row.status] = row._count.status;
      totalEmails += row._count.status;
    }

    return {
      totalEmails,
      scheduledEmails: counts.SCHEDULED + counts.PENDING,
      processingEmails: counts.PROCESSING,
      sentEmails: counts.SENT,
      failedEmails: counts.FAILED,
      totalCampaigns,
      totalLeads,
      recentRateLimitEvents,
    };
  }
}

export const emailService = new EmailService();

