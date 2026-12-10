import type { Request, Response } from 'express';
import { env } from '../config/env';
import {
  buildSlackAuthorizationUrl,
  exchangeSlackCode,
  slackService,
} from '../integrations/slackService';
import type { AuthenticatedRequest } from '../middleware/auth';
import { sessionService } from '../services/sessionService';
import { generateRandomHex } from '../utils/crypto';
import { BadRequestError } from '../utils/errors';

export async function connectSlack(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (!env.isSlackConfigured) {
    res.status(503).json({
      success: false,
      error: {
        code: 'SLACK_NOT_CONFIGURED',
        message:
          'Slack OAuth is not configured. Set SLACK_CLIENT_ID, SLACK_CLIENT_SECRET, and SLACK_TOKEN_ENCRYPTION_KEY in .env.',
      },
    });
    return;
  }

  const state = generateRandomHex(24);
  await sessionService.saveOAuthState(state, {
    provider: 'SLACK',
    userId: req.user!.id,
    createdAt: new Date().toISOString(),
  });

  const url = buildSlackAuthorizationUrl(state);
  if (req.query.mode === 'json') {
    res.json({ success: true, data: { url } });
    return;
  }
  res.redirect(url);
}

export async function handleSlackCallback(req: Request, res: Response): Promise<void> {
  const { code, state, error: slackError } = req.query as Record<string, string | undefined>;
  const settingsUrl = `${env.FRONTEND_URL}/settings/slack`;

  if (slackError) {
    res.redirect(`${settingsUrl}?error=${encodeURIComponent('Slack authorization was cancelled.')}`);
    return;
  }

  if (!code || !state) {
    throw new BadRequestError('Missing Slack code or state parameter', 'INVALID_SLACK_CALLBACK');
  }

  const savedState = await sessionService.consumeOAuthState(state);
  if (!savedState || savedState.provider !== 'SLACK' || !savedState.userId) {
    res.redirect(`${settingsUrl}?error=${encodeURIComponent('Invalid or expired Slack OAuth state.')}`);
    return;
  }

  const oauthResult = await exchangeSlackCode(code);
  await slackService.saveSlackConnection(savedState.userId, oauthResult);

  res.redirect(`${settingsUrl}?connected=true`);
}

export async function getSlackStatus(req: AuthenticatedRequest, res: Response): Promise<void> {
  const status = await slackService.getStatus(req.user!.id);
  res.json({
    success: true,
    data: status,
  });
}

export async function listSlackChannels(req: AuthenticatedRequest, res: Response): Promise<void> {
  const channels = await slackService.listChannels(req.user!.id);
  res.json({
    success: true,
    data: { channels },
  });
}

export async function updateSlackChannel(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { channelId, channelName } = req.body as { channelId: string; channelName?: string };
  if (!channelId) {
    throw new BadRequestError('channelId is required');
  }
  await slackService.updateChannel(req.user!.id, channelId, channelName);
  res.json({
    success: true,
    message: 'Slack notification channel updated',
  });
}

export async function disconnectSlack(req: AuthenticatedRequest, res: Response): Promise<void> {
  await slackService.disconnect(req.user!.id);
  res.json({
    success: true,
    message: 'Slack disconnected successfully',
  });
}

