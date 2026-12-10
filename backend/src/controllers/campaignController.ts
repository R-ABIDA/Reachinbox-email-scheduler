import type { Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth';
import { campaignService } from '../services/campaignService';

export async function createCampaign(req: AuthenticatedRequest, res: Response): Promise<void> {
  const result = await campaignService.createCampaign(req.user!.id, req.body);
  res.status(201).json({
    success: true,
    data: result,
  });
}

export async function listCampaigns(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { page, limit, status, search } = req.query as unknown as {
    page: number;
    limit: number;
    status?: string;
    search?: string;
  };
  const result = await campaignService.listCampaigns(req.user!.id, {
    page,
    limit,
    status,
    search,
  });
  res.json({
    success: true,
    data: result,
  });
}

export async function getCampaign(req: AuthenticatedRequest, res: Response): Promise<void> {
  const page = Number(req.query.page ?? 1) || 1;
  const limit = Math.min(100, Number(req.query.limit ?? 25) || 25);
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;

  const result = await campaignService.getCampaignById(req.user!.id, String(req.params.id), {
    page,
    limit,
    status,
  });
  res.json({
    success: true,
    data: result,
  });
}

export async function updateCampaign(req: AuthenticatedRequest, res: Response): Promise<void> {
  const result = await campaignService.updateCampaign(req.user!.id, String(req.params.id), req.body);
  res.json({
    success: true,
    data: result,
  });
}

export async function scheduleCampaign(req: AuthenticatedRequest, res: Response): Promise<void> {
  const result = await campaignService.scheduleCampaign(req.user!.id, String(req.params.id));
  res.json({
    success: true,
    data: result,
  });
}

export async function deleteCampaign(req: AuthenticatedRequest, res: Response): Promise<void> {
  await campaignService.deleteCampaign(req.user!.id, String(req.params.id));
  res.json({
    success: true,
    message: 'Campaign deleted successfully',
  });
}
