import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Load workspace root .env first, then backend/.env if present
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),
  BACKEND_URL: z.string().url().default('http://localhost:4000'),

  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://postgres:postgres@localhost:5432/reachinbox_scheduler?schema=public'),
  DIRECT_URL: z.string().optional(),

  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),

  SESSION_SECRET: z
    .string()
    .min(16)
    .default('dev-session-secret-change-in-production-32chars'),
  SESSION_COOKIE_NAME: z.string().min(1).default('reachinbox_sid'),
  SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(604800),

  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  GOOGLE_CALLBACK_URL: z
    .string()
    .default('http://localhost:4000/api/auth/google/callback'),

  SMTP_HOST: z.string().default('smtp.ethereal.email'),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  SMTP_FROM: z.string().default('ReachInbox Scheduler <noreply@reachinbox.local>'),

  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(5),
  DEFAULT_MIN_DELAY_SECONDS: z.coerce.number().int().min(1).max(3600).default(2),
  DEFAULT_HOURLY_LIMIT: z.coerce.number().int().min(1).max(10000).default(100),
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(500).default(5000),
  RECONCILE_INTERVAL_MS: z.coerce.number().int().min(5000).default(30000),

  SLACK_CLIENT_ID: z.string().default(''),
  SLACK_CLIENT_SECRET: z.string().default(''),
  SLACK_CALLBACK_URL: z
    .string()
    .default('http://localhost:4000/api/slack/callback'),
  SLACK_TOKEN_ENCRYPTION_KEY: z.string().default(''),

  ELASTICSEARCH_URL: z.string().default('http://localhost:9200'),
  ELASTICSEARCH_INDEX: z.string().default('reachinbox_emails'),
  ELASTICSEARCH_API_KEY: z.string().default(''),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Invalid environment configuration');
}

const raw = parsed.data;

const isPlaceholder = (val: string, prefix: string): boolean =>
  !val || val.startsWith(prefix) || val.includes('your-');

export const env = {
  ...raw,
  isProduction: raw.NODE_ENV === 'production',
  isTest: raw.NODE_ENV === 'test',
  isGoogleOAuthConfigured:
    !isPlaceholder(raw.GOOGLE_CLIENT_ID, 'your-') &&
    !isPlaceholder(raw.GOOGLE_CLIENT_SECRET, 'your-'),
  isSlackConfigured:
    !isPlaceholder(raw.SLACK_CLIENT_ID, 'your-') &&
    !isPlaceholder(raw.SLACK_CLIENT_SECRET, 'your-') &&
    /^[0-9a-fA-F]{64}$/.test(raw.SLACK_TOKEN_ENCRYPTION_KEY),
  isSmtpConfigured:
    Boolean(raw.SMTP_HOST) &&
    !isPlaceholder(raw.SMTP_USER, 'your-') &&
    !isPlaceholder(raw.SMTP_PASS, 'your-'),
  isElasticsearchConfigured: Boolean(raw.ELASTICSEARCH_URL),
};

export type AppEnv = typeof env;

