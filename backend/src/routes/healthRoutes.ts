import { Router } from 'express';
import {
  getSystemHealth,
  sendTestEmail,
  verifyEmailTransport,
} from '../controllers/systemController';
import { requireAuth } from '../middleware/auth';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.get('/health', asyncHandler(getSystemHealth));
router.get('/email/verify', asyncHandler(verifyEmailTransport));
router.post('/email/test', requireAuth, asyncHandler(sendTestEmail));

export default router;

