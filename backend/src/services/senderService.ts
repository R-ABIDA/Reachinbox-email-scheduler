import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { ConflictError, NotFoundError } from '../utils/errors';

export const createSenderSchema = z.object({
  email: z.string().trim().email('Valid sender email is required'),
  name: z.string().trim().max(100).optional(),
  isDefault: z.boolean().optional().default(false),
});

export class SenderService {
  async listSenders(userId: string) {
    return prisma.senderAccount.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
  }

  async createSender(
    userId: string,
    input: { email: string; name?: string; isDefault?: boolean }
  ) {
    const normalizedEmail = input.email.trim().toLowerCase();
    const existing = await prisma.senderAccount.findUnique({
      where: { userId_email: { userId, email: normalizedEmail } },
    });
    if (existing) {
      throw new ConflictError('A sender account with this email already exists.', 'SENDER_EXISTS');
    }

    if (input.isDefault) {
      await prisma.senderAccount.updateMany({
        where: { userId, isDefault: true },
        data: { isDefault: false },
      });
    }

    return prisma.senderAccount.create({
      data: {
        userId,
        email: normalizedEmail,
        name: input.name?.trim() || null,
        provider: 'SMTP',
        smtpHost: env.SMTP_HOST,
        smtpPort: env.SMTP_PORT,
        smtpUser: env.SMTP_USER || null,
        isDefault: Boolean(input.isDefault),
        isVerified: env.isSmtpConfigured,
      },
    });
  }

  async deleteSender(userId: string, senderId: string): Promise<void> {
    const sender = await prisma.senderAccount.findFirst({
      where: { id: senderId, userId },
      select: { id: true },
    });
    if (!sender) {
      throw new NotFoundError('Sender account not found');
    }
    await prisma.senderAccount.delete({ where: { id: sender.id } });
  }
}

export const senderService = new SenderService();

