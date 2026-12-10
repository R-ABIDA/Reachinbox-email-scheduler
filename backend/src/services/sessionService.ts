import type { Response } from 'express';
import { env } from '../config/env';
import { getRedisClient } from '../config/redis';
import type { SessionData, SessionUser } from '../types';
import { generateRandomHex } from '../utils/crypto';

const SESSION_PREFIX = 'reachinbox:session:';
const OAUTH_STATE_PREFIX = 'reachinbox:oauth:state:';

export interface OAuthStatePayload {
  provider: 'GOOGLE' | 'SLACK';
  codeVerifier?: string;
  codeChallenge?: string;
  userId?: string;
  createdAt: string;
}

export class SessionService {
  async createSession(user: SessionUser): Promise<SessionData> {
    const sessionId = generateRandomHex(32);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + env.SESSION_TTL_SECONDS * 1000);
    const data: SessionData = {
      sessionId,
      userId: user.id,
      user,
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };

    const redis = getRedisClient();
    await redis.set(
      `${SESSION_PREFIX}${sessionId}`,
      JSON.stringify(data),
      'EX',
      env.SESSION_TTL_SECONDS
    );

    return data;
  }

  async getSession(sessionId: string): Promise<SessionData | null> {
    if (!sessionId || !/^[a-f0-9]{64}$/.test(sessionId)) {
      return null;
    }
    const redis = getRedisClient();
    const raw = await redis.get(`${SESSION_PREFIX}${sessionId}`);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as SessionData;
    if (new Date(parsed.expiresAt).getTime() <= Date.now()) {
      await this.destroySession(sessionId);
      return null;
    }
    return parsed;
  }

  async destroySession(sessionId: string): Promise<void> {
    if (!sessionId) return;
    const redis = getRedisClient();
    await redis.del(`${SESSION_PREFIX}${sessionId}`);
  }

  async saveOAuthState(state: string, payload: OAuthStatePayload, ttlSeconds = 600): Promise<void> {
    const redis = getRedisClient();
    await redis.set(`${OAUTH_STATE_PREFIX}${state}`, JSON.stringify(payload), 'EX', ttlSeconds);
  }

  async consumeOAuthState(state: string): Promise<OAuthStatePayload | null> {
    if (!state || state.length < 16) {
      return null;
    }
    const redis = getRedisClient();
    const key = `${OAUTH_STATE_PREFIX}${state}`;
    const raw = await redis.get(key);
    if (!raw) return null;
    await redis.del(key);
    return JSON.parse(raw) as OAuthStatePayload;
  }

  private getCookieOptions() {
    const isHttps = env.FRONTEND_URL.startsWith('https://');
    let isCrossOrigin = false;
    try {
      isCrossOrigin = new URL(env.FRONTEND_URL).origin !== new URL(env.BACKEND_URL).origin;
    } catch {
      isCrossOrigin = false;
    }
    const secure = env.isProduction && isHttps;
    const sameSite: 'none' | 'lax' = secure && isCrossOrigin ? 'none' : 'lax';
    return {
      httpOnly: true,
      secure,
      sameSite,
      path: '/',
    };
  }

  setSessionCookie(res: Response, sessionId: string): void {
    res.cookie(env.SESSION_COOKIE_NAME, sessionId, {
      ...this.getCookieOptions(),
      maxAge: env.SESSION_TTL_SECONDS * 1000,
    });
  }

  clearSessionCookie(res: Response): void {
    res.clearCookie(env.SESSION_COOKIE_NAME, this.getCookieOptions());
  }
}

export const sessionService = new SessionService();

