# ReachInbox Email Scheduler

A full-stack email campaign scheduling platform built with React, TypeScript, Express, PostgreSQL (Neon + Prisma), Redis, BullMQ, Nodemailer (Ethereal SMTP), Google OAuth 2.0 (PKCE), Slack OAuth/Web API, and Elasticsearch.

---

## 1. Backend Setup

### Prerequisites
- Node.js 20+ (verified on v24.14.1)
- npm 10+
- PostgreSQL (Neon or local Docker PostgreSQL 16)
- Redis 7+ (via Docker Compose or local Redis)
- Optional: Elasticsearch 8+ (for `/api/search/emails`), Google OAuth credentials, Slack OAuth credentials, Ethereal SMTP credentials

### Installing Dependencies
```powershell
npm --prefix backend install
```

### Environment Variables
Copy [.env.example](.env.example) to `backend/.env` (never commit `.env`):
- `DATABASE_URL`: Pooled PostgreSQL / Neon connection string (append `&schema=scheduler` if sharing a Neon database)
- `DIRECT_URL`: Direct PostgreSQL / Neon connection string used by Prisma migrations
- `REDIS_URL`: Redis connection URL (e.g. `redis://localhost:6379`)
- `PORT`: Backend API port (default `4000`)
- `FRONTEND_URL`: Frontend origin for CORS & OAuth redirects (`http://localhost:5173`)
- `BACKEND_URL`: Backend origin (`http://localhost:4000`)
- `SESSION_SECRET`: 32+ character secret for session security
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`: Google OAuth 2.0 Web Client (`http://localhost:4000/api/auth/google/callback`)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`: Ethereal SMTP settings
- `WORKER_CONCURRENCY`: BullMQ worker concurrency (default `5`)
- `DEFAULT_MIN_DELAY_SECONDS`: Minimum inter-email delay default (`2`)
- `DEFAULT_HOURLY_LIMIT`: Default hourly sending limit (`100`)
- `OUTBOX_POLL_INTERVAL_MS`: Outbox polling interval in ms (default `5000`)
- `RECONCILE_INTERVAL_MS`: Missing/stale job reconciliation interval in ms (default `30000`)
- `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_CALLBACK_URL`, `SLACK_TOKEN_ENCRYPTION_KEY`: Slack OAuth credentials + 64-char hex AES-256-GCM key
- `ELASTICSEARCH_URL`, `ELASTICSEARCH_INDEX`: Elasticsearch URL (`http://localhost:9200`) & index (`reachinbox_emails`)

### PostgreSQL / Neon & Database Migrations
```powershell
npm --prefix backend run prisma:validate
npm --prefix backend run prisma:generate
npm --prefix backend run prisma:migrate:deploy
npm --prefix backend run prisma:migrate:status
```

### Redis & Elasticsearch Setup
```powershell
docker compose up -d redis elasticsearch
docker exec reachinbox-redis redis-cli ping
```
*(If using local Docker PostgreSQL instead of Neon, run `docker compose up -d postgres`.)*

### Ethereal SMTP Configuration
1. Create a test inbox at https://ethereal.email/create (or use `nodemailer.createTestAccount()`).
2. Set `SMTP_HOST=smtp.ethereal.email`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` in `backend/.env`.
3. Verify connectivity at `GET http://localhost:4000/api/email/verify` or in **App Settings** (`/settings`).

### Starting Express API Server & BullMQ Worker
Run the API server and background worker in separate terminals:
```powershell
# Development (hot-reload)
npm run dev:backend
npm run dev:worker

# Production build & run
npm --prefix backend run build
npm --prefix backend start
npm --prefix backend run start:worker
```

---

## 2. Frontend Setup

### Installing Dependencies
```powershell
npm --prefix frontend install
```

### Frontend Environment Configuration
Optionally configure `VITE_API_BASE_URL` in `.env` (defaults to `http://localhost:4000/api` in `frontend/src/services/api.ts`).

### Connecting Frontend APIs to Backend
`frontend/src/services/api.ts` creates an Axios instance (`apiClient`) with `withCredentials: true` so HTTP-only session cookies (`reachinbox_sid`) are sent automatically to Express (`cors({ origin: env.FRONTEND_URL, credentials: true })`), and `vite.config.ts` proxies `/api` to `http://localhost:4000` during Vite dev.

### Starting the Vite Development Server
```powershell
npm run dev:frontend
```
Open http://localhost:5173 in your browser.

---

## 3. Architecture Explanation

1. **How email scheduling works**:
   When a user creates a campaign (`POST /api/emails/campaigns`), `CampaignService` validates recipients (from uploaded leads and/or manual emails), assigns staggered timestamps (`scheduledFor = startTime + sequenceNumber * delaySeconds`), and saves `EmailCampaign` + individual `Email` rows in PostgreSQL. When scheduled (`POST /api/emails/campaigns/:id/schedule`), a single PostgreSQL transaction transitions the campaign from `DRAFT` to `SCHEDULED` and writes `OutboxEvent` records (`EMAIL_SCHEDULE` and `ELASTICSEARCH_INDEX`).
2. **How BullMQ and Redis process scheduled jobs**:
   `OutboxService` publishes each `EMAIL_SCHEDULE` outbox event to the BullMQ queue (`reachinbox-email-delivery`) with `delay = Math.max(0, scheduledFor - Date.now())` and transitions `Email.status` to `SCHEDULED`. Redis persists the delayed sorted set, and BullMQ moves jobs to active when their scheduled timestamp arrives—without any cron jobs or in-memory timers.
3. **How scheduled jobs survive application restarts**:
   All campaign, email, delivery attempt, and outbox state lives durably in PostgreSQL, while BullMQ delayed jobs persist in Redis (`--appendonly yes --maxmemory-policy noeviction` in `docker-compose.yml`). Restarting the API server or worker does not reset or lose pending/future jobs.
4. **How pending jobs are recovered**:
   On worker startup (`backend/src/worker.ts`) and every `RECONCILE_INTERVAL_MS` (default 30s), `OutboxService.processPendingEvents()` flushes unpublished `OutboxEvent` rows (retrying failures with exponential backoff) and `OutboxService.reconcileMissingAndStaleJobs()` inspects active PostgreSQL `Email` rows (`PENDING`, `SCHEDULED`, stale `PROCESSING`), re-enqueuing any missing BullMQ jobs and logging `AMBIGUOUS_CRASH` for interrupted in-flight attempts.
5. **How rate limiting works**:
   Before any SMTP attempt, `emailWorker.ts` calls `rateLimiterService.reserveSendingSlot()`, which executes an atomic Redis Lua script (`RESERVE_SLOT_LUA`) keyed by sender (`email.senderAccountId || userId`) and UTC hour bucket (`reachinbox:rl:hour:<scope>:<YYYYMMDDHH>`). When the hourly limit is reached, the job is not dropped or failed—it records a `DEFERRED_RATE_LIMIT` attempt + `RateLimitEvent`, updates `scheduledFor`, triggers a deduplicated Slack alert (if connected), and reschedules into the next UTC hour window via `job.moveToDelayed(...)` + `DelayedError`. Retries pass through the exact same Lua script so they never bypass limits.
6. **How minimum email delay works**:
   The same Redis Lua script checks `reachinbox:rl:last:<scope>` against `delaySeconds * 1000` (default `DEFAULT_MIN_DELAY_SECONDS=2`). If another SMTP attempt occurred too recently across any worker, the job is deferred via `job.moveToDelayed(...)` for the exact remaining milliseconds.
7. **How worker concurrency is controlled**:
   `createEmailWorker()` configures `concurrency: env.WORKER_CONCURRENCY` (default `5`), and Redis Lua ensures concurrent workers atomically serialize capacity reservations and inter-send delays without exceeding limits.
8. **How duplicate email scheduling is prevented**:
   - Database unique constraints: `EmailCampaign.idempotencyKey`, `Email.idempotencyKey`, `Email(campaignId, recipientEmail)`, `OutboxEvent.idempotencyKey`.
   - Deterministic BullMQ job IDs (`email_<emailId>`) and `enqueueEmailJob()` active/completed state check prevent duplicate queued jobs.
   - Optimistic campaign schedule transition (`WHERE id = ... AND status = 'DRAFT'`) returns `409 Conflict` if scheduled twice.
   - Optimistic email claim (`WHERE id = ... AND status IN ('PENDING', 'SCHEDULED')`) prevents concurrent workers from sending the same email twice.
9. **How delivery attempts and statuses are stored**:
   Every attempt creates an `EmailDeliveryAttempt` row (`STARTED`, `SENT`, `RETRYABLE_ERROR`, `PERMANENT_ERROR`, `DEFERRED_RATE_LIMIT`, or `AMBIGUOUS_CRASH`) with worker ID, timestamps, error codes/messages, `providerMessageId`, and `etherealPreviewUrl`. `Email.status` tracks `PENDING`, `SCHEDULED`, `PROCESSING`, `SENT`, and `FAILED`, and `refreshCampaignStatus()` rolls up campaign completion (`PROCESSING`, `COMPLETED`, `PARTIAL_FAILURE`, `FAILED`).

### Behavior Under Load (1000+ Emails Scheduled at Once)
- Campaign creation writes all `Email` rows in one PostgreSQL transaction; scheduling writes `OutboxEvent` rows atomically.
- `OutboxService` flushes events in batches (`50` per cycle) into BullMQ with deterministic job IDs.
- Concurrent workers consume ready jobs and reserve capacity via atomic Redis Lua.
- Once a sender hits its `hourlyLimit`, remaining jobs are cleanly deferred (`moveToDelayed`) into subsequent UTC hour windows while sending one deduplicated Slack notification per hour window.

---

## 4. Feature Mapping

### Backend (`backend/src/`)
- **Scheduler**: BullMQ delayed jobs (`queues/emailQueue.ts`, `workers/emailWorker.ts`).
- **Persistence**: PostgreSQL / Neon + Prisma models (`prisma/schema.prisma`, `services/campaignService.ts`).
- **Rate limiting**: Atomic Redis Lua hourly quota + minimum inter-attempt delay + duplicate reservation guard (`services/rateLimiterService.ts`).
- **Worker concurrency**: Configurable `WORKER_CONCURRENCY` in `createEmailWorker()` (`workers/emailWorker.ts`).
- **Email delivery**: Nodemailer SMTP + Ethereal preview URLs + multi-sender `SenderAccount` support (`integrations/smtpTransport.ts`, `services/senderService.ts`).
- **Retry handling**: Permanent 5xx vs retryable error classification + BullMQ exponential backoff (`integrations/smtpTransport.ts`, `workers/emailWorker.ts`).
- **Restart recovery**: PostgreSQL `OutboxEvent` publisher + startup & periodic reconciliation (`services/outboxService.ts`, `worker.ts`).
- **Authentication**: Google OAuth 2.0 + PKCE (`S256`) + Redis single-use state + HTTP-only cookies (`controllers/authController.ts`, `integrations/googleOAuth.ts`, `services/sessionService.ts`, `middleware/auth.ts`).
- **Lead upload**: `.csv` (`csv-parse`) & `.txt` parsing, normalization, validation, deduplication (`utils/leadParser.ts`, `services/leadService.ts`, `routes/leadRoutes.ts`).
- **Slack integration**: Slack OAuth v2, AES-256-GCM encrypted bot tokens, channel ID validation, deduplicated rate-limit notifications (`integrations/slackService.ts`, `controllers/slackController.ts`).
- **Elasticsearch search**: Index mapping creation, idempotent indexing via outbox, user-scoped search/filter/sort/pagination (`integrations/elasticsearchService.ts`, `routes/searchRoutes.ts`).

### Frontend (`frontend/src/`)
- **Google login**: `/login` (`pages/LoginPage.tsx`) + top-header user profile & Logout (`layouts/AppLayout.tsx`).
- **Dashboard**: `/dashboard` (`pages/DashboardPage.tsx`) with KPI totals, live BullMQ queue counts, Scheduled/Sent tabs, and **Compose New Email** CTA.
- **Inbox**: `/inbox` (`pages/EmailListPage.tsx`) split email-client view with preview pane & attempt timeline (`components/EmailDetailPane.tsx`).
- **Compose email & Campaign creation**: `/compose`, `/campaigns/new`, `/campaigns/:id/edit` (`pages/ComposeCampaignPage.tsx`) with sender selection, inline CSV/TXT upload, lead selection, message preview, and scheduling limits.
- **Scheduled emails**: `/scheduled` (`pages/EmailListPage.tsx` with `fixedStatus="SCHEDULED"`).
- **Sent emails**: `/sent` (`pages/EmailListPage.tsx` with `fixedStatus="SENT"`).
- **Failed emails**: `/failed` (`pages/EmailListPage.tsx` with `fixedStatus="FAILED"`).
- **Lead upload**: `/leads` (`pages/LeadsPage.tsx`) with upload progress, detailed summary, invalid row table, search, pagination, and delete confirmation.
- **Search and filters**: `/search` (`pages/SearchPage.tsx` powered by Elasticsearch) + status/search filters on Inbox & Campaigns.
- **Campaign details**: `/campaigns` & `/campaigns/:id` (`pages/CampaignsListPage.tsx`, `pages/CampaignDetailPage.tsx`).
- **Settings**: `/settings` (`pages/SettingsPage.tsx`) for system health, SMTP test send, and manual reconciliation + `/settings/slack` (`pages/SlackSettingsPage.tsx`) for Slack OAuth & channel management.

---

## 5. Assumptions, Shortcuts & Trade-offs

- **Ethereal SMTP in development**: Local testing uses Ethereal Email (`smtp.ethereal.email`), which captures test messages without sending real external mail.
- **External OAuth credentials required**: Live Google login requires `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, and live Slack alerts require `SLACK_CLIENT_ID`/`SLACK_CLIENT_SECRET` (plus an HTTPS callback tunnel if Slack rejects `http://localhost`).
- **Elasticsearch service dependency**: Search (`/search`, `/api/search/emails`) requires a running Elasticsearch instance; when unavailable, the API explicitly returns `503 Service Unavailable` rather than mock results.
- **PostgreSQL as source of truth**: All campaign/email state and outbox events live in PostgreSQL; Redis & BullMQ execute background scheduling.
- **Exactly-once SMTP limitation**: Because SMTP delivery and PostgreSQL commits cannot share a two-phase transaction, strictly guaranteed exactly-once SMTP delivery across arbitrary mid-send crashes is impossible. Practical duplicate-risk mitigation is implemented via optimistic row claiming, deterministic job IDs, `SENT` short-circuiting, and `AMBIGUOUS_CRASH` attempt recording.
- **Fixed UTC hour rate-limit window**: Hourly quotas reset on UTC hour boundaries (`YYYYMMDDHH`) rather than a sliding 60-minute window, trading sub-hour smoothing for atomic O(1) Redis Lua performance.
- **Figma visual reference**: The provided Figma design link requires Figma authentication and could not be inspected visually; the UI implements a clean email-client layout matching the stated functional workflow.
- **Windows Rollup WASM override**: `package.json` includes `"overrides": { "rollup": "npm:@rollup/wasm-node@^4.70.0" }` so Vite/Vitest run cleanly on Windows environments with Application Control policies blocking unsigned `.node` native addons.

---

## 6. Private GitHub Repository & Reviewer Access Instructions

1. Verify `.env` and `backend/.env` are excluded (`git status` should never list `.env` files).
2. Create a **private** repository on GitHub (do not make it public).
3. Push the workspace from `d:\ReachInbox-Email-Scheduler`:
   ```powershell
   git init
   git add .
   git status   # Confirm NO .env or secret files are staged
   git commit -m "Initial commit: ReachInbox Email Scheduler"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<private-repo>.git
   git push -u origin main
   ```
4. Grant collaborator access on GitHub (**Settings → Collaborators → Add people**) to both reviewers:
   - **`Mitrajit`**
   - **`Yadav036`**

---

## Documentation Index
- [Architecture Overview](docs/architecture.md)
- [REST API Reference](docs/API.md)
- [Setup & Configuration Guide](docs/setup.md)
- [Testing Guide](docs/testing.md)
- [Demo Checklist & 5-Min Script](docs/demo-checklist.md)
- [Final Submission Checklist](docs/submission-checklist.md)
