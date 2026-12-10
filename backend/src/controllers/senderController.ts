import type { Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth';
import { senderService } from '../services/senderService';

export async function listSenders(req: AuthenticatedRequest, res: Response): Promise<void> {
  const senders = await senderService.listSenders(req.user!.id);
  res.json({ success: true, data: { senders } });
}

export async function createSender(req: AuthenticatedRequest, res: Response): Promise<void> {
  const sender = await senderService.createSender(req.user!.id, req.body);
  res.status(201).json({ success: true, data: { sender } });
}

export async function deleteSender(req: AuthenticatedRequest, res: Response): Promise<void> {
  await senderService.deleteSender(req.user!.id, String(req.params.id));
  res.json({ success: true, message: 'Sender account deleted' });
}

