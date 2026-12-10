import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { sessionService } from '../services/sessionService';
import type { SessionUser } from '../types';
import { UnauthorizedError } from '../utils/errors';

export interface AuthenticatedRequest extends Request {
  user?: SessionUser;
  sessionId?: string;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const sessionId = req.cookies?.[env.SESSION_COOKIE_NAME];
    if (!sessionId) {
      next(new UnauthorizedError('Authentication required. Please sign in with Google.'));
      return;
    }

    const session = await sessionService.getSession(sessionId);
    if (!session) {
      sessionService.clearSessionCookie(res);
      next(new UnauthorizedError('Session expired or invalid. Please sign in again.', 'SESSION_EXPIRED'));
      return;
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: session.userId },
      select: { id: true, email: true, name: true, avatarUrl: true },
    });

    if (!dbUser) {
      await sessionService.destroySession(sessionId);
      sessionService.clearSessionCookie(res);
      next(new UnauthorizedError('User account no longer exists.'));
      return;
    }

    req.user = dbUser;
    req.sessionId = sessionId;
    next();
  } catch (err) {
    next(err);
  }
}

