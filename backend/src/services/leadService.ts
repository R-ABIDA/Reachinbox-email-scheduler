import { prisma } from '../config/prisma';
import type { CsvUploadSummary, PaginationMeta } from '../types';
import { NotFoundError } from '../utils/errors';
import { parseLeadBuffer } from '../utils/leadParser';

export class LeadService {
  async uploadLeadFile(
    userId: string,
    fileBuffer: Buffer,
    originalFilename: string
  ): Promise<CsvUploadSummary> {
    const parsed = parseLeadBuffer(fileBuffer, originalFilename);

    if (parsed.uniqueLeads.length === 0) {
      return {
        totalRecords: parsed.totalRecords,
        validAddresses: parsed.validAddresses,
        invalidAddresses: parsed.invalidAddresses,
        duplicateAddresses: parsed.duplicateAddresses,
        newlySavedLeads: 0,
        previouslyExistingLeads: 0,
        invalidRows: parsed.invalidRows,
      };
    }

    const candidateEmails = parsed.uniqueLeads.map((l) => l.email);

    const existingLeads = await prisma.lead.findMany({
      where: {
        userId,
        email: { in: candidateEmails },
      },
      select: { email: true },
    });

    const existingEmailSet = new Set(existingLeads.map((l) => l.email));
    const newLeads = parsed.uniqueLeads.filter((l) => !existingEmailSet.has(l.email));

    if (newLeads.length > 0) {
      await prisma.lead.createMany({
        data: newLeads.map((lead) => ({
          userId,
          email: lead.email,
          firstName: lead.firstName ?? null,
          lastName: lead.lastName ?? null,
          company: lead.company ?? null,
          source: lead.source,
        })),
        skipDuplicates: true,
      });
    }

    return {
      totalRecords: parsed.totalRecords,
      validAddresses: parsed.validAddresses,
      invalidAddresses: parsed.invalidAddresses,
      duplicateAddresses: parsed.duplicateAddresses,
      newlySavedLeads: newLeads.length,
      previouslyExistingLeads: existingEmailSet.size,
      invalidRows: parsed.invalidRows,
    };
  }

  async listLeads(
    userId: string,
    params: { page: number; limit: number; search?: string; source?: 'CSV' | 'TXT' | 'MANUAL' }
  ): Promise<{ leads: unknown[]; pagination: PaginationMeta; totalLeads: number }> {
    const { page, limit, search, source } = params;
    const where = {
      userId,
      ...(source ? { source } : {}),
      ...(search
        ? {
            OR: [
              { email: { contains: search, mode: 'insensitive' as const } },
              { firstName: { contains: search, mode: 'insensitive' as const } },
              { lastName: { contains: search, mode: 'insensitive' as const } },
              { company: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [leads, total, totalLeads] = await Promise.all([
      prisma.lead.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.lead.count({ where }),
      prisma.lead.count({ where: { userId } }),
    ]);

    return {
      leads,
      totalLeads,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async deleteLead(userId: string, leadId: string): Promise<void> {
    const lead = await prisma.lead.findFirst({
      where: { id: leadId, userId },
      select: { id: true },
    });
    if (!lead) {
      throw new NotFoundError('Lead not found');
    }
    await prisma.lead.delete({ where: { id: lead.id } });
  }
}

export const leadService = new LeadService();

