export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
}

export interface SessionData {
  sessionId: string;
  userId: string;
  user: SessionUser;
  createdAt: string;
  expiresAt: string;
}

export interface EmailJobPayload {
  emailId: string;
  campaignId: string;
  userId: string;
  recipientEmail: string;
  sequenceNumber: number;
  hourlyLimit: number;
  delaySeconds: number;
  idempotencyKey: string;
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

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

