# REST API Reference — ReachInbox Email Scheduler

Base URL: `http://localhost:4000/api`  
Authentication: HTTP-only session cookie (`reachinbox_sid`) issued after Google OAuth callback.

---

## 1. Authentication

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/auth/status` | Public | Returns `{ googleOAuthConfigured: boolean }`. |
| `GET` | `/api/auth/google` | Public | Generates PKCE pair & state in Redis, redirects to Google OAuth consent screen. |
| `GET` | `/api/auth/google/callback` | Public | Validates state & PKCE, upserts User/OAuthConnection/SenderAccount, sets HTTP-only cookie, redirects to `/dashboard`. |
| `POST` | `/api/auth/logout` | Public | Destroys Redis session and clears session cookie. |
| `GET` | `/api/auth/me` | Required | Returns the currently authenticated user profile. |

---

## 2. Leads

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/leads/upload` | Required | `multipart/form-data` (`file` field, `.csv` or `.txt`, max 5 MB). Normalizes, validates, deduplicates, persists new leads, and returns upload summary (`totalRecords`, `validAddresses`, `invalidAddresses`, `duplicateAddresses`, `newlySavedLeads`, `previouslyExistingLeads`, `invalidRows`). |
| `GET` | `/api/leads` | Required | Paginated user leads (`page`, `limit`, `search`, `source`). |
| `DELETE` | `/api/leads/:id` | Required | Deletes a lead owned by the current user. |

---

## 3. Campaigns & Emails

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/emails/dashboard/stats` | Required | Global totals (`totalEmails`, `scheduledEmails`, `processingEmails`, `sentEmails`, `failedEmails`, `totalCampaigns`, `totalLeads`, `recentRateLimitEvents`). |
| `POST` | `/api/emails/campaigns` | Required | Creates a `DRAFT` campaign (or schedules immediately if `scheduleImmediately: true`) and generates individual `Email` records. |
| `GET` | `/api/emails/campaigns` | Required | Paginated campaigns with per-status email counts (`page`, `limit`, `status`, `search`). |
| `GET` | `/api/emails/campaigns/:id` | Required | Campaign details + paginated emails (`page`, `limit`, `status`). |
| `PATCH` | `/api/emails/campaigns/:id` | Required | Edits a `DRAFT` campaign before scheduling. |
| `POST` | `/api/emails/campaigns/:id/schedule` | Required | Atomically transitions `DRAFT` -> `SCHEDULED`, inserts `OutboxEvent` rows, and flushes jobs to BullMQ. Returns `409` if already scheduled. |
| `DELETE` | `/api/emails/campaigns/:id` | Required | Deletes a non-processing campaign. |
| `GET` | `/api/emails` | Required | Paginated emails across campaigns (`page`, `limit`, `status`, `campaignId`, `search`, `sortBy`, `sortOrder`) + `globalCounts`. |
| `GET` | `/api/emails/:id` | Required | Detailed email record including campaign metadata and `attempts` timeline. |

---

## 4. Search (Elasticsearch)

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/search/emails` | Required | Queries Elasticsearch scoped to `userId` (`q`, `status`, `campaignId`, `page`, `limit`, `sortBy`, `sortOrder`). Returns `503 Service Unavailable` if Elasticsearch is offline. |

---

## 5. Slack Integration

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/slack/connect` | Required | Initiates Slack OAuth (`?mode=json` returns `{ url }`). |
| `GET` | `/api/slack/callback` | Public (state-checked) | Exchanges Slack code, verifies channel ID, encrypts bot token with AES-256-GCM, stores `SlackIntegration`. |
| `GET` | `/api/slack/status` | Required | Returns Slack connection & configuration status. |
| `GET` | `/api/slack/channels` | Required | Lists accessible Slack channels for the connected workspace. |
| `PATCH` | `/api/slack/channel` | Required | Updates target notification `channelId` and `channelName`. |
| `POST` | `/api/slack/disconnect` | Required | Deletes Slack integration for the current user. |

---

## 6. Queue & System Health

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/queue/stats` | Required | Live BullMQ counts (`waiting`, `delayed`, `active`, `completed`, `failed`, `paused`). |
| `POST` | `/api/queue/reconcile` | Required | Manually runs outbox flush + missing/stale job reconciliation. |
| `GET` | `/api/health` | Public | Live health checks for PostgreSQL, Redis, Elasticsearch, and SMTP. |
| `GET` | `/api/email/verify` | Public | Runs `transporter.verify()` against configured SMTP server. |
| `POST` | `/api/email/test` | Required | Sends a test email via Nodemailer and returns `messageId` and `etherealPreviewUrl`. |

