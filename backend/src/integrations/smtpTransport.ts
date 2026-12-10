import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../config/env';
import { logger } from '../config/logger';

export interface SmtpSendInput {
  to: string;
  subject: string;
  body: string;
  from?: string;
  headers?: Record<string, string>;
}

export interface SmtpSendResult {
  messageId: string;
  accepted: string[];
  rejected: string[];
  etherealPreviewUrl: string | null;
}

let cachedTransporter: Transporter | null = null;

export function getSmtpTransporter(): Transporter {
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE ?? false,
      auth:
        env.SMTP_USER && env.SMTP_PASS
          ? {
              user: env.SMTP_USER,
              pass: env.SMTP_PASS,
            }
          : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
  }
  return cachedTransporter;
}

export async function verifySmtpConnection(): Promise<{
  ok: boolean;
  configured: boolean;
  host: string;
  port: number;
  error?: string;
}> {
  if (!env.isSmtpConfigured) {
    return {
      ok: false,
      configured: false,
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      error: 'SMTP credentials (SMTP_USER / SMTP_PASS) are not configured.',
    };
  }

  try {
    const transporter = getSmtpTransporter();
    await transporter.verify();
    return {
      ok: true,
      configured: true,
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
    };
  } catch (err) {
    logger.warn('SMTP verification failed', {
      error: err instanceof Error ? err.message : String(err),
    });
    return {
      ok: false,
      configured: true,
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      error: err instanceof Error ? err.message : 'SMTP verification failed',
    };
  }
}

export async function sendMailViaSmtp(input: SmtpSendInput): Promise<SmtpSendResult> {
  if (!env.isSmtpConfigured) {
    const error = new Error('SMTP credentials are not configured') as Error & {
      code?: string;
      isPermanent?: boolean;
    };
    error.code = 'SMTP_NOT_CONFIGURED';
    error.isPermanent = false;
    throw error;
  }

  const transporter = getSmtpTransporter();
  const isHtml = /<[a-z][\s\S]*>/i.test(input.body);

  const info = await transporter.sendMail({
    from: input.from ?? env.SMTP_FROM,
    to: input.to,
    subject: input.subject,
    text: isHtml ? input.body.replace(/<[^>]+>/g, ' ').trim() : input.body,
    html: isHtml ? input.body : `<div style="font-family:sans-serif;white-space:pre-wrap;">${escapeHtml(input.body)}</div>`,
    headers: input.headers,
  });

  const previewUrl = nodemailer.getTestMessageUrl(info);

  return {
    messageId: info.messageId,
    accepted: Array.isArray(info.accepted) ? info.accepted.map(String) : [],
    rejected: Array.isArray(info.rejected) ? info.rejected.map(String) : [],
    etherealPreviewUrl: typeof previewUrl === 'string' ? previewUrl : null,
  };
}

export function classifySmtpError(err: unknown): {
  isPermanent: boolean;
  code: string;
  message: string;
} {
  const e = err as { responseCode?: number; code?: string; message?: string };
  const code = e.code || (e.responseCode ? `SMTP_${e.responseCode}` : 'SMTP_ERROR');
  const message = e.message || 'Unknown SMTP delivery error';

  // 5xx SMTP responses (except 550 temporary blocks) or invalid recipient syntax are permanent
  if (e.responseCode && e.responseCode >= 500 && e.responseCode < 600) {
    return { isPermanent: true, code, message };
  }
  if (code === 'EENVELOPE' || code === 'EADDRESS') {
    return { isPermanent: true, code, message };
  }
  return { isPermanent: false, code, message };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

