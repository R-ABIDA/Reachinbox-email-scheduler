import { Router } from 'express';
import {
  getAuthConfigStatus,
  getCurrentUser,
  handleGoogleCallback,
  initiateGoogleLogin,
  logout,
} from '../controllers/authController';
import { requireAuth } from '../middleware/auth';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.get('/status', asyncHandler(getAuthConfigStatus));
router.get('/google', asyncHandler(initiateGoogleLogin));
router.get('/google/callback', asyncHandler(handleGoogleCallback));
router.post('/logout', asyncHandler(logout));
router.get('/me', requireAuth, asyncHandler(getCurrentUser));

export default router;

