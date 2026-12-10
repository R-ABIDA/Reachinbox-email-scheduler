export interface User {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
}

export interface SenderAccount {
  id: string;
  email: string;
  name: string | null;
  provider: string;
  isDefault: boolean;
  isVerified: boolean;
  createdAt: string;
}

export type EmailStatus = 'PENDING' | 'SCHEDULED' | 'PROCESSING' | 'SENT' | 'FAILED';
export type CampaignStatus =
  | 'DRAFT'
  | 'SCHEDULED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'PARTIAL_FAILURE'
  | 'FAILED'
  | 'PAUSED';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Lead {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  source: 'CSV' | 'TXT' | 'MANUAL';
  createdAt: string;
}

export interface CsvUploadSummary {
  totalRecords: number;
  validAddresses: number;
  invalidAddresses: number;
  duplicateAddresses: number;
  newlySavedLeads: number;
  previouslyExistingLeads: number;
  invalidRows: Array<{ line: number; value: string; reason: string }>;
}

export interface EmailCampaign {
  id: string;
  name: string;
  subject: string;
  body: string;
  status: CampaignStatus;
  startTime: string;
  delaySeconds: number;
  hourlyLimit: number;
  totalRecipients: number;
  scheduledAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  emailCounts?: Record<EmailStatus, number>;
}

export interface EmailDeliveryAttempt {
  id: string;
  attemptNumber: number;
  status:
    | 'STARTED'
    | 'SENT'
    | 'RETRYABLE_ERROR'
    | 'PERMANENT_ERROR'
    | 'DEFERRED_RATE_LIMIT'
    | 'AMBIGUOUS_CRASH';
  workerId: string | null;
  providerMessageId: string | null;
  etherealPreviewUrl: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface EmailRecord {
  id: string;
  campaignId: string;
  recipientEmail: string;
  subject: string;
  body: string;
  status: EmailStatus;
  scheduledFor: string;
  sentAt: string | null;
  failedAt: string | null;
  sequenceNumber: number;
  bullmqJobId: string | null;
  providerMessageId: string | null;
  etherealPreviewUrl: string | null;
  errorMessage: string | null;
  attemptCount: number;
  maxAttempts: number;
  createdAt: string;
  updatedAt: string;
  campaign?: {
    id: string;
    name: string;
    status: CampaignStatus;
    delaySeconds?: number;
    hourlyLimit?: number;
    startTime?: string;
  };
  attempts?: EmailDeliveryAttempt[];
}

export interface RateLimitEvent {
  id: string;
  eventType:
    | 'HOURLY_LIMIT_REACHED'
    | 'MIN_DELAY_DEFERRED'
    | 'SLACK_ALERT_SENT'
    | 'SLACK_ALERT_FAILED';
  windowKey: string;
  limitValue: number;
  currentCount: number;
  deferredUntil: string | null;
  details: string | null;
  createdAt: string;
}

export interface DashboardStats {
  totalEmails: number;
  scheduledEmails: number;
  processingEmails: number;
  sentEmails: number;
  failedEmails: number;
  totalCampaigns: number;
  totalLeads: number;
  recentRateLimitEvents: RateLimitEvent[];
}

export interface QueueStats {
  queueName: string;
  waiting: number;
  delayed: number;
  active: number;
  completed: number;
  failed: number;
  paused: boolean;
}

export interface SlackStatus {
  configured: boolean;
  connected: boolean;
  teamId?: string;
  teamName?: string | null;
  channelId?: string;
  channelName?: string | null;
  lastNotifiedAt?: string | null;
}

export interface SystemHealth {
  status: 'ok' | 'degraded';
  timestamp: string;
  services: {
    database: { ok: boolean; latencyMs?: number; error?: string };
    redis: { ok: boolean; latencyMs?: number; error?: string };
    elasticsearch: { ok: boolean; status?: string; error?: string };
    smtp: { ok: boolean; configured: boolean; host: string; port: number; error?: string };
  };
  configuration: {
    googleOAuthConfigured: boolean;
    slackConfigured: boolean;
    smtpConfigured: boolean;
    elasticsearchConfigured: boolean;
  };
}

export interface SearchEmailHit {
  emailId: string;
  userId: string;
  campaignId: string;
  campaignName: string;
  recipientEmail: string;
  subject: string;
  status: EmailStatus;
  scheduledFor: string;
  sentAt: string | null;
  failedAt: string | null;
  attemptCount: number;
  createdAt: string;
  updatedAt: string;
}

