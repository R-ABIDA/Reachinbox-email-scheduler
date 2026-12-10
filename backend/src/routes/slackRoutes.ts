import { Router } from 'express';
import {
  connectSlack,
  disconnectSlack,
  getSlackStatus,
  handleSlackCallback,
  listSlackChannels,
  updateSlackChannel,
} from '../controllers/slackController';
import { requireAuth } from '../middleware/auth';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.get('/connect', requireAuth, asyncHandler(connectSlack));
router.get('/callback', asyncHandler(handleSlackCallback));
router.post('/disconnect', requireAuth, asyncHandler(disconnectSlack));
router.get('/status', requireAuth, asyncHandler(getSlackStatus));
router.get('/channels', requireAuth, asyncHandler(listSlackChannels));
router.patch('/channel', requireAuth, asyncHandler(updateSlackChannel));

export default router;

