import { z } from 'zod';

export const createCampaignSchema = z.object({
  name: z.string().trim().min(1, 'Campaign name is required').max(150),
  subject: z.string().trim().min(1, 'Email subject is required').max(300),
  body: z.string().trim().min(1, 'Email body is required').max(100_000),
  leadIds: z.array(z.string().uuid()).optional().default([]),
  recipientEmails: z.array(z.string().trim().email()).optional().default([]),
  senderAccountId: z.string().uuid().optional(),
  startTime: z.string().datetime({ message: 'Valid ISO startTime is required' }),
  delaySeconds: z.coerce.number().int().min(1, 'Delay must be at least 1 second').max(86400),
  hourlyLimit: z.coerce.number().int().min(1, 'Hourly limit must be at least 1').max(50000),
  scheduleImmediately: z.boolean().optional().default(false),
});

export const updateCampaignSchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  subject: z.string().trim().min(1).max(300).optional(),
  body: z.string().trim().min(1).max(100_000).optional(),
  leadIds: z.array(z.string().uuid()).optional(),
  recipientEmails: z.array(z.string().trim().email()).optional(),
  senderAccountId: z.string().uuid().optional(),
  startTime: z.string().datetime().optional(),
  delaySeconds: z.coerce.number().int().min(1).max(86400).optional(),
  hourlyLimit: z.coerce.number().int().min(1).max(50000).optional(),
});

export const campaignIdParamSchema = z.object({
  id: z.string().uuid('Invalid campaign ID'),
});

export const listCampaignsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z
    .enum(['DRAFT', 'SCHEDULED', 'PROCESSING', 'COMPLETED', 'PARTIAL_FAILURE', 'FAILED', 'PAUSED'])
    .optional(),
  search: z.string().trim().optional(),
});

export const listEmailsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  status: z.enum(['PENDING', 'SCHEDULED', 'PROCESSING', 'SENT', 'FAILED']).optional(),
  campaignId: z.string().uuid().optional(),
  search: z.string().trim().optional(),
  sortBy: z.enum(['scheduledFor', 'createdAt', 'sentAt']).default('scheduledFor'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const emailIdParamSchema = z.object({
  id: z.string().uuid('Invalid email ID'),
});

export const searchEmailsQuerySchema = z.object({
  q: z.string().trim().optional(),
  status: z.enum(['PENDING', 'SCHEDULED', 'PROCESSING', 'SENT', 'FAILED']).optional(),
  campaignId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  sortBy: z.enum(['scheduledFor', 'createdAt', 'sentAt']).default('scheduledFor'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

