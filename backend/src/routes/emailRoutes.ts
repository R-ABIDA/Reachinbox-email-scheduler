import { Router } from 'express';
import {
  createSender,
  deleteSender,
  listSenders,
} from '../controllers/senderController';
import { createSenderSchema } from '../services/senderService';
import {
  createCampaign,
  deleteCampaign,
  getCampaign,
  listCampaigns,
  scheduleCampaign,
  updateCampaign,
} from '../controllers/campaignController';
import {
  getDashboardStats,
  getEmail,
  listEmails,
} from '../controllers/emailController';
import { requireAuth } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { asyncHandler } from '../utils/asyncHandler';
import {
  campaignIdParamSchema,
  createCampaignSchema,
  emailIdParamSchema,
  listCampaignsQuerySchema,
  listEmailsQuerySchema,
  updateCampaignSchema,
} from '../validators/campaignValidators';

const router = Router();

router.use(requireAuth);

// Dashboard metrics
router.get('/dashboard/stats', asyncHandler(getDashboardStats));

// Senders (multi-sender support)
router.get('/senders', asyncHandler(listSenders));
router.post('/senders', validate({ body: createSenderSchema }), asyncHandler(createSender));
router.delete('/senders/:id', validate({ params: emailIdParamSchema }), asyncHandler(deleteSender));

// Campaigns
router.post('/campaigns', validate({ body: createCampaignSchema }), asyncHandler(createCampaign));
router.get('/campaigns', validate({ query: listCampaignsQuerySchema }), asyncHandler(listCampaigns));
router.get('/campaigns/:id', validate({ params: campaignIdParamSchema }), asyncHandler(getCampaign));
router.patch(
  '/campaigns/:id',
  validate({ params: campaignIdParamSchema, body: updateCampaignSchema }),
  asyncHandler(updateCampaign)
);
router.post(
  '/campaigns/:id/schedule',
  validate({ params: campaignIdParamSchema }),
  asyncHandler(scheduleCampaign)
);
router.delete(
  '/campaigns/:id',
  validate({ params: campaignIdParamSchema }),
  asyncHandler(deleteCampaign)
);

// Emails
router.get('/', validate({ query: listEmailsQuerySchema }), asyncHandler(listEmails));
router.get('/:id', validate({ params: emailIdParamSchema }), asyncHandler(getEmail));

export default router;

