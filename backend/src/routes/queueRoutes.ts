import { Router } from 'express';
import { getQueueMetrics, triggerOutboxReconciliation } from '../controllers/systemController';
import { requireAuth } from '../middleware/auth';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.use(requireAuth);

router.get('/stats', asyncHandler(getQueueMetrics));
router.post('/reconcile', asyncHandler(triggerOutboxReconciliation));

export default router;

