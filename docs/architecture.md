# Architecture Overview — ReachInbox Email Scheduler

## 1. High-Level System Architecture 

ReachInbox Email Scheduler follows a decoupled, reliability-first architecture separating the React SPA frontend, Express REST API server, PostgreSQL (Neon/local) source of truth, Redis + BullMQ durable job scheduler, and dedicated background worker process.

```text
+-------------------+       HTTPS / Cookies       +------------------------+
|  React + Vite UI  | <-------------------------> |  Express REST API      |
|  (Port 5173)      |                             |  (Port 4000)           |
+-------------------+                             +-----------+------------+
                                                              |
                          +-----------------------------------+-----------------------------------+
                          |                                   |                                   |
                          v                                   v                                   v
               +--------------------+              +--------------------+              +--------------------+
               |  PostgreSQL / Neon |              |  Redis 7           |              |  Elasticsearch 8   |
               |  (Source of Truth) |              |  - Sessions        |              |  - Email Metadata  |
               |  - Prisma Models   |              |  - OAuth PKCE/State|              |  - Search & Filter |
               |  - OutboxEvents    |              |  - BullMQ Queue    |              +--------------------+
               +---------+----------+              |  - Lua Rate Limit  |                         ^
                         |                         +---------+----------+                         |
                         |                                   |                                    |
                         v                                   v                                    |
               +--------------------------------------------------------+                         |
               |  Dedicated Background Worker Process (src/worker.ts)   | ------------------------+
               |  - Outbox Poller & Missing Job Reconciler              |
               |  - BullMQ Worker (Configurable Concurrency)            |
               |  - Nodemailer SMTP + Slack Rate-Limit Web API Alerts   |
               +--------------------------------------------------------+
```

## 2. Core Engineering Decisions

### PostgreSQL as Source of Truth & Outbox Pattern
- Every `EmailCampaign`, `Email`, `OutboxEvent`, `EmailDeliveryAttempt`, and `RateLimitEvent` is persisted inside PostgreSQL using Prisma ORM.
- Scheduling a campaign executes an atomic database transaction that transitions `EmailCampaign.status` from `DRAFT` to `SCHEDULED` and writes `OutboxEvent` rows (`EMAIL_SCHEDULE` and `ELASTICSEARCH_INDEX`).
- An outbox publisher flushes pending events to Redis/BullMQ immediately and via periodic polling with exponential backoff.

### Crash Recovery & Missing Job Reconciliation
- A `PUBLISHED` outbox event does not guarantee the corresponding Redis job still exists (e.g. after Redis eviction or restart).
- `OutboxService.reconcileMissingAndStaleJobs()` runs on worker startup and periodically (`RECONCILE_INTERVAL_MS`):
  - Detects `PENDING` or `SCHEDULED` emails in active campaigns whose BullMQ job (`email_<uuid>`) is missing in Redis and re-enqueues them idempotently.
  - Detects emails stuck in `PROCESSING` past the stale threshold (crashed worker), records an `AMBIGUOUS_CRASH` delivery attempt, and safely recovers or fails them without silent data loss.

### Atomic Distributed Rate Limiting (Redis Lua)
- Concurrency across multiple worker threads/processes is governed by an atomic Redis Lua script (`rateLimiterService.ts`) enforcing:
  1. **Duplicate reservation prevention** (`SET NX EX`) per `(emailId, attemptNumber)`.
  2. **Hourly sending quota** (`reachinbox:rl:hour:<userId>:<YYYYMMDDHH>`).
  3. **Minimum inter-attempt delay** (`reachinbox:rl:last:<userId>`).
- Denied jobs are never dropped; they are moved to `Delayed` in BullMQ (`job.moveToDelayed(...)` + `DelayedError`) until the exact delay or next UTC hour window.
- Retries pass through the exact same Lua script so they never bypass hourly or minimum delay limits.

### SMTP Delivery & Exactly-Once Limitation
- **Important Engineering Limitation**: SMTP and PostgreSQL cannot share a single two-phase commit transaction. Therefore, **strictly guaranteed exactly-once SMTP delivery across arbitrary process crashes is impossible**.
- ReachInbox implements practical duplicate-risk reduction:
  - Deterministic BullMQ `jobId` (`email_<emailId>`) prevents duplicate active jobs.
  - Optimistic SQL claim (`UPDATE ... WHERE status IN ('PENDING', 'SCHEDULED')`) prevents two workers from processing the same email concurrently.
  - `Email.status === 'SENT'` short-circuit check prevents re-sending completed records.
  - `X-ReachInbox-Idempotency-Key` header is attached to outgoing SMTP messages.
  - Crashed in-flight attempts are explicitly logged as `AMBIGUOUS_CRASH` in `EmailDeliveryAttempt`.

### Security Architecture
- Google OAuth 2.0 Authorization Code flow with **PKCE (`S256`)** and single-use Redis-backed `state`.
- HTTP-only, `SameSite=Lax`, `Secure` (in production) session cookies backed by Redis (`sessionService.ts`).
- Slack bot tokens are encrypted at rest using **AES-256-GCM** (`encryptedBotToken`, `tokenIv`, `tokenAuthTag`).
- Every API query filters strictly by authenticated `req.user.id`.
- Helmet headers, strict CORS with credentials, Zod validation, Multer file type/size enforcement, and sanitized error responses.

