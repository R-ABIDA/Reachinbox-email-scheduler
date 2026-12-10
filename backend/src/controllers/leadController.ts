import type { Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth';
import { leadService } from '../services/leadService';
import { BadRequestError } from '../utils/errors';

export async function uploadLeads(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!req.file) {
    throw new BadRequestError('Please attach a .csv or .txt file under the "file" field.', 'FILE_REQUIRED');
  }

  const summary = await leadService.uploadLeadFile(
    req.user!.id,
    req.file.buffer,
    req.file.originalname
  );

  res.status(201).json({
    success: true,
    data: summary,
  });
}

export async function getLeads(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { page, limit, search, source } = req.query as unknown as {
    page: number;
    limit: number;
    search?: string;
    source?: 'CSV' | 'TXT' | 'MANUAL';
  };

  const result = await leadService.listLeads(req.user!.id, {
    page,
    limit,
    search,
    source,
  });

  res.json({
    success: true,
    data: result,
  });
}

export async function deleteLead(req: AuthenticatedRequest, res: Response): Promise<void> {
  await leadService.deleteLead(req.user!.id, String(req.params.id));
  res.json({
    success: true,
    message: 'Lead deleted successfully',
  });
}
