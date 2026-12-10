import { Router } from 'express';
import { searchEmailsViaElasticsearch } from '../controllers/emailController';
import { requireAuth } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { asyncHandler } from '../utils/asyncHandler';
import { searchEmailsQuerySchema } from '../validators/campaignValidators';

const router = Router();

router.use(requireAuth);

router.get('/emails', validate({ query: searchEmailsQuerySchema }), asyncHandler(searchEmailsViaElasticsearch));

export default router;

