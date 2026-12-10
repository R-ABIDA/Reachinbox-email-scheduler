import type { Response } from 'express';
import { elasticsearchService } from '../integrations/elasticsearchService';
import type { AuthenticatedRequest } from '../middleware/auth';
import { emailService } from '../services/emailService';

export async function listEmails(req: AuthenticatedRequest, res: Response): Promise<void> {
  const query = req.query as unknown as {
    page: number;
    limit: number;
    status?: 'PENDING' | 'SCHEDULED' | 'PROCESSING' | 'SENT' | 'FAILED';
    campaignId?: string;
    search?: string;
    sortBy: 'scheduledFor' | 'createdAt' | 'sentAt';
    sortOrder: 'asc' | 'desc';
  };

  const result = await emailService.listEmails(req.user!.id, query);
  res.json({
    success: true,
    data: result,
  });
}

export async function getEmail(req: AuthenticatedRequest, res: Response): Promise<void> {
  const email = await emailService.getEmailById(req.user!.id, String(req.params.id));
  res.json({
    success: true,
    data: { email },
  });
}

export async function getDashboardStats(req: AuthenticatedRequest, res: Response): Promise<void> {
  const metrics = await emailService.getDashboardMetrics(req.user!.id);
  res.json({
    success: true,
    data: metrics,
  });
}

export async function searchEmailsViaElasticsearch(
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const query = req.query as unknown as {
    q?: string;
    status?: string;
    campaignId?: string;
    page: number;
    limit: number;
    sortBy: 'scheduledFor' | 'createdAt' | 'sentAt';
    sortOrder: 'asc' | 'desc';
  };

  const result = await elasticsearchService.searchEmails({
    userId: req.user!.id,
    ...query,
  });

  res.json({
    success: true,
    data: result,
  });
}
