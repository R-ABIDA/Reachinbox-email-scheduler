import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  decryptAes256Gcm,
  encryptAes256Gcm,
  generatePkcePair,
  verifyPkceChallenge,
} from '../../src/utils/crypto';

const { mockRedisStore } = vi.hoisted(() => ({
  mockRedisStore: new Map<string, string>(),
}));

vi.mock('../../src/config/redis', () => ({
  getRedisClient: () => ({
    set: vi.fn(async (key: string, val: string) => {
      mockRedisStore.set(key, val);
      return 'OK';
    }),
    get: vi.fn(async (key: string) => mockRedisStore.get(key) ?? null),
    del: vi.fn(async (key: string) => {
      mockRedisStore.delete(key);
      return 1;
    }),
    ping: vi.fn(async () => 'PONG'),
  }),
  createRedisConnection: vi.fn(),
  closeRedisConnections: vi.fn(),
  checkRedisHealth: vi.fn(async () => ({ ok: true, latencyMs: 1 })),
}));

vi.mock('../../src/config/prisma', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
    oAuthConnection: { upsert: vi.fn() },
    senderAccount: { upsert: vi.fn() },
  },
  checkDatabaseHealth: vi.fn(async () => ({ ok: true, latencyMs: 1 })),
}));

import { app } from '../../src/app';
import { prisma } from '../../src/config/prisma';
import { sessionService } from '../../src/services/sessionService';

describe('Crypto, OAuth State, PKCE & Session Auth', () => {
  beforeEach(() => {
    mockRedisStore.clear();
    vi.clearAllMocks();
  });

  it('generates and verifies valid PKCE code verifier/challenge pairs', () => {
    const { codeVerifier, codeChallenge } = generatePkcePair();
    expect(verifyPkceChallenge(codeVerifier, codeChallenge)).toBe(true);
    expect(verifyPkceChallenge(`${codeVerifier}_tampered`, codeChallenge)).toBe(false);
  });

  it('encrypts and decrypts Slack tokens using AES-256-GCM', () => {
    const key = process.env.SLACK_TOKEN_ENCRYPTION_KEY!;
    const secretToken = 'xoxb-1234567890-abcdef-secret-bot-token';
    const encrypted = encryptAes256Gcm(secretToken, key);

    expect(encrypted.ciphertext).not.toContain('xoxb-');
    expect(encrypted.iv).toBeTruthy();
    expect(encrypted.authTag).toBeTruthy();

    const decrypted = decryptAes256Gcm(encrypted, key);
    expect(decrypted).toBe(secretToken);
  });

  it('consumes OAuth state atomically and prevents replay', async () => {
    const state = 'a'.repeat(48);
    await sessionService.saveOAuthState(state, {
      provider: 'GOOGLE',
      codeVerifier: 'verifier',
      codeChallenge: 'challenge',
      createdAt: new Date().toISOString(),
    });

    const first = await sessionService.consumeOAuthState(state);
    expect(first?.provider).toBe('GOOGLE');

    const replay = await sessionService.consumeOAuthState(state);
    expect(replay).toBeNull();
  });

  it('rejects unauthenticated requests to protected endpoints with 401', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('rejects invalid Google OAuth callback missing code or state', async () => {
    const res = await request(app).get('/api/auth/google/callback?state=onlystate');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_OAUTH_CALLBACK');
  });

  it('redirects with error when Google OAuth callback state is unknown or expired', async () => {
    const res = await request(app).get(
      `/api/auth/google/callback?code=authcode123&state=${'b'.repeat(48)}`
    );
    expect(res.status).toBe(302);
    expect(res.headers.location).toContain('/login?error=');
  });

  it('authenticates valid Redis session cookie and logs out cleanly', async () => {
    const user = {
      id: '11111111-1111-1111-1111-111111111111',
      email: 'alice@example.com',
      name: 'Alice',
      avatarUrl: null,
    };
    vi.mocked(prisma.user.findUnique).mockResolvedValue(user as never);

    const session = await sessionService.createSession(user);
    const cookieHeader = `reachinbox_sid=${session.sessionId}`;

    const meRes = await request(app).get('/api/auth/me').set('Cookie', cookieHeader);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe('alice@example.com');

    const logoutRes = await request(app).post('/api/auth/logout').set('Cookie', cookieHeader);
    expect(logoutRes.status).toBe(200);

    const afterLogoutRes = await request(app).get('/api/auth/me').set('Cookie', cookieHeader);
    expect(afterLogoutRes.status).toBe(401);
  });
});

