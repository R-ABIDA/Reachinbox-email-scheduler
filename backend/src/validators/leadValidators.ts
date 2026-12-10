import { z } from 'zod';

export const listLeadsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(25),
  search: z.string().trim().optional(),
  source: z.enum(['CSV', 'TXT', 'MANUAL']).optional(),
});

export const leadIdParamSchema = z.object({
  id: z.string().uuid('Invalid lead ID'),
});

