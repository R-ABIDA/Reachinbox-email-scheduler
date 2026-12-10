import { env } from '../config/env';
import { AppError, ServiceUnavailableError } from '../utils/errors';

export interface GoogleTokenResponse {
  access_token: string;
  expires_in: number;
  id_token?: string;
  refresh_token?: string;
  scope: string;
  token_type: string;
}

export interface GoogleUserInfo {
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
  picture?: string;
}

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';

export function buildGoogleAuthorizationUrl(params: {
  state: string;
  codeChallenge: string;
}): string {
  if (!env.isGoogleOAuthConfigured) {
    throw new ServiceUnavailableError(
      'Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.',
      'GOOGLE_OAUTH_NOT_CONFIGURED'
    );
  }

  const query = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_CALLBACK_URL,
    response_type: 'code',
    scope: 'openid email profile',
    state: params.state,
    code_challenge: params.codeChallenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'select_account',
  });

  return `${GOOGLE_AUTH_ENDPOINT}?${query.toString()}`;
}

export async function exchangeGoogleAuthCode(params: {
  code: string;
  codeVerifier: string;
}): Promise<GoogleTokenResponse> {
  if (!env.isGoogleOAuthConfigured) {
    throw new ServiceUnavailableError(
      'Google OAuth is not configured.',
      'GOOGLE_OAUTH_NOT_CONFIGURED'
    );
  }

  const body = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    code: params.code,
    code_verifier: params.codeVerifier,
    grant_type: 'authorization_code',
    redirect_uri: env.GOOGLE_CALLBACK_URL,
  });

  const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!response.ok) {
    throw new AppError(
      'Failed to exchange Google authorization code',
      502,
      'GOOGLE_TOKEN_EXCHANGE_FAILED'
    );
  }

  return (await response.json()) as GoogleTokenResponse;
}

export async function fetchGoogleUserInfo(accessToken: string): Promise<GoogleUserInfo> {
  const response = await fetch(GOOGLE_USERINFO_ENDPOINT, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new AppError(
      'Failed to retrieve Google user profile',
      502,
      'GOOGLE_USERINFO_FAILED'
    );
  }

  const profile = (await response.json()) as GoogleUserInfo;
  if (!profile.email || !profile.sub) {
    throw new AppError('Incomplete Google profile returned', 502, 'GOOGLE_PROFILE_INCOMPLETE');
  }
  return profile;
}

