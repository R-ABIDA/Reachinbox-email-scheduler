import axios from 'axios';
import type {
  CsvUploadSummary,
  DashboardStats,
  EmailCampaign,
  EmailRecord,
  EmailStatus,
  Lead,
  PaginationMeta,
  QueueStats,
  SearchEmailHit,
  SenderAccount,
  SlackStatus,
  SystemHealth,
  User,
} from '../types';

export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

export function extractApiErrorMessage(err: unknown, fallback = 'Request failed'): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as
      | { error?: { message?: string; details?: Array<{ path: string; message: string }> } }
      | undefined;
    if (data?.error?.details?.length) {
      return `${data.error.message}: ${data.error.details.map((d) => d.message).join(', ')}`;
    }
    if (data?.error?.message) {
      return data.error.message;
    }
    if (err.message) return err.message;
  }
  if (err instanceof Error) return err.message;
  return fallback;
}

export const authApi = {
  getStatus: async (): Promise<{ googleOAuthConfigured: boolean }> => {
    const res = await apiClient.get('/auth/status');
    return res.data.data;
  },
  getMe: async (): Promise<User> => {
    const res = await apiClient.get('/auth/me');
    return res.data.data.user;
  },
  logout: async (): Promise<void> => {
    await apiClient.post('/auth/logout');
  },
  getGoogleLoginUrl: (): string => `${API_BASE_URL}/auth/google`,
};

export const leadsApi = {
  upload: async (
    file: File,
    onProgress?: (percent: number) => void
  ): Promise<CsvUploadSummary> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiClient.post('/leads/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (evt) => {
        if (onProgress && evt.total) {
          onProgress(Math.round((evt.loaded * 100) / evt.total));
        }
      },
    });
    return res.data.data;
  },
  list: async (params: {
    page?: number;
    limit?: number;
    search?: string;
    source?: 'CSV' | 'TXT' | 'MANUAL';
  }): Promise<{ leads: Lead[]; pagination: PaginationMeta; totalLeads: number }> => {
    const res = await apiClient.get('/leads', { params });
    return res.data.data;
  },
  remove: async (id: string): Promise<void> => {
    await apiClient.delete(`/leads/${id}`);
  },
};

export const campaignsApi = {
  create: async (payload: {
    name: string;
    subject: string;
    body: string;
    leadIds?: string[];
    recipientEmails?: string[];
    senderAccountId?: string;
    startTime: string;
    delaySeconds: number;
    hourlyLimit: number;
    scheduleImmediately?: boolean;
  }): Promise<{ campaign: EmailCampaign; emails: EmailRecord[]; pagination: PaginationMeta }> => {
    const res = await apiClient.post('/emails/campaigns', payload);
    return res.data.data;
  },
  update: async (
    id: string,
    payload: Partial<{
      name: string;
      subject: string;
      body: string;
      leadIds: string[];
      recipientEmails: string[];
      senderAccountId?: string;
      startTime: string;
      delaySeconds: number;
      hourlyLimit: number;
    }>
  ): Promise<{ campaign: EmailCampaign; emails: EmailRecord[]; pagination: PaginationMeta }> => {
    const res = await apiClient.patch(`/emails/campaigns/${id}`, payload);
    return res.data.data;
  },
  list: async (params: {
    page?: number;
    limit?: number;
    status?: string;
    search?: string;
  }): Promise<{ campaigns: EmailCampaign[]; pagination: PaginationMeta }> => {
    const res = await apiClient.get('/emails/campaigns', { params });
    return res.data.data;
  },
  getById: async (
    id: string,
    params?: { page?: number; limit?: number; status?: string }
  ): Promise<{ campaign: EmailCampaign; emails: EmailRecord[]; pagination: PaginationMeta }> => {
    const res = await apiClient.get(`/emails/campaigns/${id}`, { params });
    return res.data.data;
  },
  schedule: async (
    id: string
  ): Promise<{ campaign: EmailCampaign; emails: EmailRecord[]; pagination: PaginationMeta }> => {
    const res = await apiClient.post(`/emails/campaigns/${id}/schedule`);
    return res.data.data;
  },
  remove: async (id: string): Promise<void> => {
    await apiClient.delete(`/emails/campaigns/${id}`);
  },
};

export const sendersApi = {
  list: async (): Promise<SenderAccount[]> => {
    const res = await apiClient.get('/emails/senders');
    return res.data.data.senders;
  },
  create: async (payload: {
    email: string;
    name?: string;
    isDefault?: boolean;
  }): Promise<SenderAccount> => {
    const res = await apiClient.post('/emails/senders', payload);
    return res.data.data.sender;
  },
  remove: async (id: string): Promise<void> => {
    await apiClient.delete(`/emails/senders/${id}`);
  },
};

export const emailsApi = {
  getDashboardStats: async (): Promise<DashboardStats> => {
    const res = await apiClient.get('/emails/dashboard/stats');
    return res.data.data;
  },
  list: async (params: {
    page?: number;
    limit?: number;
    status?: EmailStatus;
    campaignId?: string;
    search?: string;
    sortBy?: 'scheduledFor' | 'createdAt' | 'sentAt';
    sortOrder?: 'asc' | 'desc';
  }): Promise<{
    emails: EmailRecord[];
    pagination: PaginationMeta;
    globalCounts: Record<string, number>;
  }> => {
    const res = await apiClient.get('/emails', { params });
    return res.data.data;
  },
  getById: async (id: string): Promise<EmailRecord> => {
    const res = await apiClient.get(`/emails/${id}`);
    return res.data.data.email;
  },
};

export const searchApi = {
  searchEmails: async (params: {
    q?: string;
    status?: EmailStatus;
    campaignId?: string;
    page?: number;
    limit?: number;
    sortBy?: 'scheduledFor' | 'createdAt' | 'sentAt';
    sortOrder?: 'asc' | 'desc';
  }): Promise<{
    hits: SearchEmailHit[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> => {
    const res = await apiClient.get('/search/emails', { params });
    return res.data.data;
  },
};

export const slackApi = {
  getStatus: async (): Promise<SlackStatus> => {
    const res = await apiClient.get('/slack/status');
    return res.data.data;
  },
  getConnectUrl: async (): Promise<string> => {
    const res = await apiClient.get('/slack/connect', { params: { mode: 'json' } });
    return res.data.data.url;
  },
  listChannels: async (): Promise<Array<{ id: string; name: string }>> => {
    const res = await apiClient.get('/slack/channels');
    return res.data.data.channels;
  },
  updateChannel: async (channelId: string, channelName?: string): Promise<void> => {
    await apiClient.patch('/slack/channel', { channelId, channelName });
  },
  disconnect: async (): Promise<void> => {
    await apiClient.post('/slack/disconnect');
  },
};

export const systemApi = {
  getHealth: async (): Promise<SystemHealth> => {
    const res = await apiClient.get('/health', {
      validateStatus: (status) => status === 200 || status === 503,
    });
    return res.data.data;
  },
  verifySmtp: async (): Promise<{
    ok: boolean;
    configured: boolean;
    host: string;
    port: number;
    error?: string;
  }> => {
    const res = await apiClient.get('/email/verify', {
      validateStatus: (status) => status === 200 || status === 503,
    });
    return res.data.data;
  },
  sendTestEmail: async (to?: string): Promise<{
    messageId: string;
    etherealPreviewUrl: string | null;
  }> => {
    const res = await apiClient.post('/email/test', to ? { to } : {});
    return res.data.data;
  },
  getQueueStats: async (): Promise<QueueStats> => {
    const res = await apiClient.get('/queue/stats');
    return res.data.data;
  },
  reconcileQueue: async (): Promise<unknown> => {
    const res = await apiClient.post('/queue/reconcile');
    return res.data.data;
  },
};

