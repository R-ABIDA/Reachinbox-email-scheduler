import { WebClient } from '@slack/web-api';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { getRedisClient } from '../config/redis';
import { decryptAes256Gcm, encryptAes256Gcm } from '../utils/crypto';
import { AppError, ServiceUnavailableError } from '../utils/errors';
import { rateLimiterService } from '../services/rateLimiterService';

const SLACK_AUTHORIZE_URL = 'https://slack.com/oauth/v2/authorize';
const SLACK_OAUTH_ACCESS_URL = 'https://slack.com/api/oauth.v2.access';

export interface SlackOAuthTokenResult {
  accessToken: string;
  teamId: string;
  teamName: string;
  botUserId: string;
  channelId: string | null;
  channelName: string | null;
}

export function buildSlackAuthorizationUrl(state: string): string {
  if (!env.isSlackConfigured) {
    throw new ServiceUnavailableError(
      'Slack OAuth is not configured. Set SLACK_CLIENT_ID, SLACK_CLIENT_SECRET, and SLACK_TOKEN_ENCRYPTION_KEY in .env.',
      'SLACK_NOT_CONFIGURED'
    );
  }

  const params = new URLSearchParams({
    client_id: env.SLACK_CLIENT_ID,
    scope: 'chat:write,channels:read,groups:read,incoming-webhook',
    redirect_uri: env.SLACK_CALLBACK_URL,
    state,
  });

  return `${SLACK_AUTHORIZE_URL}?${params.toString()}`;
}

export async function exchangeSlackCode(code: string): Promise<SlackOAuthTokenResult> {
  if (!env.isSlackConfigured) {
    throw new ServiceUnavailableError('Slack OAuth is not configured.', 'SLACK_NOT_CONFIGURED');
  }

  const body = new URLSearchParams({
    client_id: env.SLACK_CLIENT_ID,
    client_secret: env.SLACK_CLIENT_SECRET,
    code,
    redirect_uri: env.SLACK_CALLBACK_URL,
  });

  const resp = await fetch(SLACK_OAUTH_ACCESS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = (await resp.json()) as {
    ok: boolean;
    error?: string;
    access_token?: string;
    bot_user_id?: string;
    team?: { id: string; name: string };
    incoming_webhook?: { channel_id?: string; channel?: string };
  };

  if (!resp.ok || !data.ok || !data.access_token || !data.team?.id) {
    throw new AppError(
      `Slack OAuth exchange failed: ${data.error ?? 'Unknown error'}`,
      502,
      'SLACK_OAUTH_FAILED'
    );
  }

  let channelId = data.incoming_webhook?.channel_id ?? null;
  let channelName = data.incoming_webhook?.channel ?? null;

  // Never fall back to teamId as channelId. Query public channels if incoming_webhook didn't return one.
  if (!channelId) {
    try {
      const client = new WebClient(data.access_token);
      const list = await client.conversations.list({
        types: 'public_channel',
        exclude_archived: true,
        limit: 50,
      });
      const preferred =
        list.channels?.find((ch) => ch.is_general && ch.id) ??
        list.channels?.find((ch) => ch.is_member && ch.id) ??
        list.channels?.find((ch) => Boolean(ch.id));

      if (preferred?.id) {
        channelId = preferred.id;
        channelName = preferred.name ? `#${preferred.name}` : null;
      }
    } catch (err) {
      logger.warn('Could not list Slack channels during OAuth setup', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    accessToken: data.access_token,
    teamId: data.team.id,
    teamName: data.team.name,
    botUserId: data.bot_user_id ?? '',
    channelId,
    channelName,
  };
}

export class SlackService {
  async saveSlackConnection(userId: string, oauthResult: SlackOAuthTokenResult): Promise<void> {
    if (!oauthResult.channelId) {
      throw new AppError(
        'Slack connected, but no notification channel ID could be determined. Please authorize a channel or select one in Slack settings.',
        400,
        'SLACK_CHANNEL_REQUIRED'
      );
    }

    // Explicitly guard against storing a team ID (starts with 'T') as a channel ID
    if (oauthResult.channelId === oauthResult.teamId || oauthResult.channelId.startsWith('T')) {
      throw new AppError(
        'Invalid Slack channel ID detected; refusing to store team ID as channel ID.',
        400,
        'INVALID_SLACK_CHANNEL_ID'
      );
    }

    const encrypted = encryptAes256Gcm(oauthResult.accessToken, env.SLACK_TOKEN_ENCRYPTION_KEY);

    await prisma.slackIntegration.upsert({
      where: { userId },
      update: {
        teamId: oauthResult.teamId,
        teamName: oauthResult.teamName,
        channelId: oauthResult.channelId,
        channelName: oauthResult.channelName,
        encryptedBotToken: encrypted.ciphertext,
        tokenIv: encrypted.iv,
        tokenAuthTag: encrypted.authTag,
        botUserId: oauthResult.botUserId || null,
        isActive: true,
      },
      create: {
        userId,
        teamId: oauthResult.teamId,
        teamName: oauthResult.teamName,
        channelId: oauthResult.channelId,
        channelName: oauthResult.channelName,
        encryptedBotToken: encrypted.ciphertext,
        tokenIv: encrypted.iv,
        tokenAuthTag: encrypted.authTag,
        botUserId: oauthResult.botUserId || null,
        isActive: true,
      },
    });
  }

  async getStatus(userId: string): Promise<{
    configured: boolean;
    connected: boolean;
    teamId?: string;
    teamName?: string | null;
    channelId?: string;
    channelName?: string | null;
    lastNotifiedAt?: Date | null;
  }> {
    const integration = await prisma.slackIntegration.findUnique({
      where: { userId },
      select: {
        teamId: true,
        teamName: true,
        channelId: true,
        channelName: true,
        isActive: true,
        lastNotifiedAt: true,
      },
    });

    if (!integration || !integration.isActive) {
      return {
        configured: env.isSlackConfigured,
        connected: false,
      };
    }

    return {
      configured: env.isSlackConfigured,
      connected: true,
      teamId: integration.teamId,
      teamName: integration.teamName,
      channelId: integration.channelId,
      channelName: integration.channelName,
      lastNotifiedAt: integration.lastNotifiedAt,
    };
  }

  async listChannels(userId: string): Promise<Array<{ id: string; name: string }>> {
    const integration = await prisma.slackIntegration.findUnique({
      where: { userId },
    });
    if (!integration || !integration.isActive) {
      throw new AppError('Slack is not connected', 400, 'SLACK_NOT_CONNECTED');
    }

    const token = decryptAes256Gcm(
      {
        ciphertext: integration.encryptedBotToken,
        iv: integration.tokenIv,
        authTag: integration.tokenAuthTag,
      },
      env.SLACK_TOKEN_ENCRYPTION_KEY
    );

    const client = new WebClient(token);
    const resp = await client.conversations.list({
      types: 'public_channel,private_channel',
      exclude_archived: true,
      limit: 100,
    });

    return (resp.channels ?? [])
      .filter((c): c is { id: string; name: string } => Boolean(c.id && c.name))
      .map((c) => ({ id: c.id, name: c.name }));
  }

  async updateChannel(userId: string, channelId: string, channelName?: string): Promise<void> {
    if (!channelId || channelId.startsWith('T')) {
      throw new AppError('Invalid Slack channel ID', 400, 'INVALID_SLACK_CHANNEL_ID');
    }
    await prisma.slackIntegration.update({
      where: { userId },
      data: {
        channelId,
        channelName: channelName ?? null,
      },
    });
  }

  async disconnect(userId: string): Promise<void> {
    await prisma.slackIntegration.deleteMany({
      where: { userId },
    });
  }

  async sendRateLimitAlert(params: {
    userId: string;
    campaignId: string;
    campaignName: string;
    windowKey: string;
    hourlyLimit: number;
    currentCount: number;
    deferredUntil: Date;
  }): Promise<boolean> {
    try {
      const integration = await prisma.slackIntegration.findUnique({
        where: { userId: params.userId },
      });

      if (!integration || !integration.isActive || !integration.channelId) {
        return false;
      }

      if (!/^[0-9a-fA-F]{64}$/.test(env.SLACK_TOKEN_ENCRYPTION_KEY)) {
        logger.warn('Cannot decrypt Slack token: SLACK_TOKEN_ENCRYPTION_KEY invalid');
        return false;
      }

      // Deduplicate notification per user + hour window + campaign
      const dedupeKey = `reachinbox:slack:rl:${params.userId}:${params.campaignId}:${params.windowKey}`;
      const redis = getRedisClient();
      const acquired = await redis.set(dedupeKey, '1', 'EX', 3600, 'NX');
      if (!acquired) {
        return false;
      }

      const token = decryptAes256Gcm(
        {
          ciphertext: integration.encryptedBotToken,
          iv: integration.tokenIv,
          authTag: integration.tokenAuthTag,
        },
        env.SLACK_TOKEN_ENCRYPTION_KEY
      );

      const client = new WebClient(token);
      await client.chat.postMessage({
        channel: integration.channelId,
        text: `ReachInbox Hourly Rate Limit Reached (${params.currentCount}/${params.hourlyLimit}) for campaign "${params.campaignName}". Remaining emails deferred until ${params.deferredUntil.toISOString()}.`,
        blocks: [
          {
            type: 'header',
            text: {
              type: 'plain_text',
              text: 'ReachInbox Hourly Email Limit Reached',
            },
          },
          {
            type: 'section',
            fields: [
              { type: 'mrkdwn', text: `*Campaign:*\n${params.campaignName}` },
              { type: 'mrkdwn', text: `*Hourly Limit:*\n${params.currentCount} / ${params.hourlyLimit}` },
              { type: 'mrkdwn', text: `*Window (UTC):*\n${params.windowKey}` },
              { type: 'mrkdwn', text: `*Deferred Until:*\n${params.deferredUntil.toUTCString()}` },
            ],
          },
        ],
      });

      await prisma.slackIntegration.update({
        where: { id: integration.id },
        data: { lastNotifiedAt: new Date() },
      });

      await rateLimiterService.recordRateLimitEvent({
        userId: params.userId,
        campaignId: params.campaignId,
        eventType: 'SLACK_ALERT_SENT',
        windowKey: params.windowKey,
        limitValue: params.hourlyLimit,
        currentCount: params.currentCount,
        deferredUntil: params.deferredUntil,
        details: `Notified Slack channel ${integration.channelId}`,
      });

      return true;
    } catch (err) {
      logger.warn('Slack rate limit alert failed (non-fatal to worker)', {
        userId: params.userId,
        error: err instanceof Error ? err.message : String(err),
      });
      await rateLimiterService.recordRateLimitEvent({
        userId: params.userId,
        campaignId: params.campaignId,
        eventType: 'SLACK_ALERT_FAILED',
        windowKey: params.windowKey,
        limitValue: params.hourlyLimit,
        currentCount: params.currentCount,
        deferredUntil: params.deferredUntil,
        details: err instanceof Error ? err.message : 'Slack API error',
      });
      return false;
    }
  }
}

export const slackService = new SlackService();

