import type { Request, Response } from 'express';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import {
  buildGoogleAuthorizationUrl,
  exchangeGoogleAuthCode,
  fetchGoogleUserInfo,
} from '../integrations/googleOAuth';
import type { AuthenticatedRequest } from '../middleware/auth';
import { sessionService } from '../services/sessionService';
import { generatePkcePair, generateRandomHex, verifyPkceChallenge } from '../utils/crypto';
import { BadRequestError } from '../utils/errors';

export async function initiateGoogleLogin(_req: Request, res: Response): Promise<void> {
  if (!env.isGoogleOAuthConfigured) {
    res.status(503).json({
      success: false,
      error: {
        code: 'GOOGLE_OAUTH_NOT_CONFIGURED',
        message:
          'Google OAuth credentials are not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in your environment.',
      },
    });
    return;
  }

  const state = generateRandomHex(24);
  const { codeVerifier, codeChallenge } = generatePkcePair();

  await sessionService.saveOAuthState(state, {
    provider: 'GOOGLE',
    codeVerifier,
    codeChallenge,
    createdAt: new Date().toISOString(),
  });

  const authUrl = buildGoogleAuthorizationUrl({ state, codeChallenge });
  res.redirect(authUrl);
}

export async function handleGoogleCallback(req: Request, res: Response): Promise<void> {
  const { code, state, error: oauthError } = req.query as Record<string, string | undefined>;
  const loginRedirectBase = `${env.FRONTEND_URL}/login`;

  if (oauthError) {
    logger.warn('Google OAuth returned error', { oauthError });
    res.redirect(`${loginRedirectBase}?error=${encodeURIComponent('Google sign-in was cancelled or denied.')}`);
    return;
  }

  if (!code || !state) {
    throw new BadRequestError('Missing authorization code or state parameter', 'INVALID_OAUTH_CALLBACK');
  }

  const savedState = await sessionService.consumeOAuthState(state);
  if (!savedState || savedState.provider !== 'GOOGLE' || !savedState.codeVerifier || !savedState.codeChallenge) {
    res.redirect(`${loginRedirectBase}?error=${encodeURIComponent('Invalid or expired OAuth state. Please try signing in again.')}`);
    return;
  }

  if (!verifyPkceChallenge(savedState.codeVerifier, savedState.codeChallenge)) {
    res.redirect(`${loginRedirectBase}?error=${encodeURIComponent('PKCE verification failed.')}`);
    return;
  }

  const tokenData = await exchangeGoogleAuthCode({
    code,
    codeVerifier: savedState.codeVerifier,
  });

  const profile = await fetchGoogleUserInfo(tokenData.access_token);
  const normalizedEmail = profile.email.trim().toLowerCase();

  const user = await prisma.user.upsert({
    where: { email: normalizedEmail },
    update: {
      googleId: profile.sub,
      name: profile.name ?? undefined,
      avatarUrl: profile.picture ?? undefined,
    },
    create: {
      email: normalizedEmail,
      googleId: profile.sub,
      name: profile.name ?? normalizedEmail.split('@')[0],
      avatarUrl: profile.picture ?? null,
    },
    select: {
      id: true,
      email: true,
      name: true,
      avatarUrl: true,
    },
  });

  await prisma.oAuthConnection.upsert({
    where: {
      provider_providerAccountId: {
        provider: 'GOOGLE',
        providerAccountId: profile.sub,
      },
    },
    update: {
      userId: user.id,
      scope: tokenData.scope,
      expiresAt: tokenData.expires_in
        ? new Date(Date.now() + tokenData.expires_in * 1000)
        : null,
    },
    create: {
      userId: user.id,
      provider: 'GOOGLE',
      providerAccountId: profile.sub,
      scope: tokenData.scope,
      expiresAt: tokenData.expires_in
        ? new Date(Date.now() + tokenData.expires_in * 1000)
        : null,
    },
  });

  await prisma.senderAccount.upsert({
    where: {
      userId_email: {
        userId: user.id,
        email: normalizedEmail,
      },
    },
    update: {},
    create: {
      userId: user.id,
      email: normalizedEmail,
      name: user.name,
      provider: 'SMTP',
      smtpHost: env.SMTP_HOST,
      smtpPort: env.SMTP_PORT,
      smtpUser: env.SMTP_USER || null,
      isDefault: true,
      isVerified: false,
    },
  });

  const session = await sessionService.createSession(user);
  sessionService.setSessionCookie(res, session.sessionId);

  res.redirect(`${env.FRONTEND_URL}/dashboard`);
}

export async function logout(req: AuthenticatedRequest, res: Response): Promise<void> {
  const sessionId = req.cookies?.[env.SESSION_COOKIE_NAME];
  if (sessionId) {
    await sessionService.destroySession(sessionId);
  }
  sessionService.clearSessionCookie(res);
  res.json({ success: true, message: 'Logged out successfully' });
}

export async function getCurrentUser(req: AuthenticatedRequest, res: Response): Promise<void> {
  res.json({
    success: true,
    data: {
      user: req.user,
    },
  });
}

export async function getAuthConfigStatus(_req: Request, res: Response): Promise<void> {
  res.json({
    success: true,
    data: {
      googleOAuthConfigured: env.isGoogleOAuthConfigured,
    },
  });
}

