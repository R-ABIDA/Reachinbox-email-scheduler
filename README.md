# ReachInbox Email Scheduler

**Full-Stack Email Campaign Management and Scheduling Platform**

## Project Overview

ReachInbox Email Scheduler is a full-stack application designed to manage email campaigns, organize recipient lists, schedule email delivery, and monitor delivery activity.

The platform combines a React and TypeScript frontend with a Node.js and Express backend. PostgreSQL provides persistent data storage, while Redis and BullMQ manage background job processing and scheduled email delivery.

Additional integrations include Google OAuth 2.0, Slack, Elasticsearch, and Nodemailer with Ethereal SMTP for email testing.

### Technology Stack

| Component | Technology |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js, Express, TypeScript |
| Database | PostgreSQL, Neon, Prisma ORM |
| Queue Processing | Redis, BullMQ |
| Email Service | Nodemailer, Ethereal SMTP |
| Authentication | Google OAuth 2.0 with PKCE |
| Notifications | Slack OAuth and Web API |
| Search | Elasticsearch |
| Testing | Vitest |
| Infrastructure | Docker Compose |

---

## 1. Backend Configuration

### Prerequisites

The following software and services are required:

- Node.js 20 or later
- npm 10 or later
- PostgreSQL 16 or a Neon PostgreSQL database
- Redis 7 or later
- Docker and Docker Compose
- Elasticsearch 8 or later (optional, required for email search)
- Google OAuth and Slack application credentials (required for live authentication and notifications)

### Install Dependencies

Run the following command from the project root:

```powershell
npm --prefix backend install
```

### Environment Configuration

Copy `.env.example` to `backend/.env` and configure the required environment variables.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Pooled PostgreSQL connection |
| `DIRECT_URL` | Direct PostgreSQL connection for migrations |
| `REDIS_URL` | Redis connection URL |
| `PORT` | Backend API port |
| `FRONTEND_URL` | Frontend application origin |
| `BACKEND_URL` | Backend application origin |
| `SESSION_SECRET` | Session security key |
| `GOOGLE_CLIENT_ID` | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret |
| `GOOGLE_CALLBACK_URL` | Google OAuth callback URL |
| `SMTP_HOST` | SMTP server hostname |
| `SMTP_PORT` | SMTP server port |
| `SMTP_USER` / `SMTP_PASS` | SMTP authentication |
| `SMTP_FROM` | Sender email address |
| `WORKER_CONCURRENCY` | Background worker concurrency |
| `DEFAULT_MIN_DELAY_SECONDS` | Minimum delay between email attempts |
| `DEFAULT_HOURLY_LIMIT` | Default hourly sending limit |
| `OUTBOX_POLL_INTERVAL_MS` | Outbox processing interval |
| `RECONCILE_INTERVAL_MS` | Queue reconciliation interval |
| `SLACK_CLIENT_ID` | Slack OAuth client ID |
| `SLACK_CLIENT_SECRET` | Slack OAuth client secret |
| `SLACK_CALLBACK_URL` | Slack OAuth callback URL |
| `SLACK_TOKEN_ENCRYPTION_KEY` | AES-256-GCM encryption key |
| `ELASTICSEARCH_URL` | Elasticsearch service URL |
| `ELASTICSEARCH_INDEX` | Elasticsearch index name |

**Security:** Environment files must remain local and must not be committed to the Git repository.

### Database Initialization

Execute the following commands:

```powershell
npm --prefix backend run prisma:validate
npm --prefix backend run prisma:generate
npm --prefix backend run prisma:migrate:deploy
npm --prefix backend run prisma:migrate:status
```

These commands validate the Prisma schema, generate the Prisma Client, apply pending migrations, and report the database migration status.

### Redis and Elasticsearch

Start the required services using Docker Compose:

```powershell
docker compose up -d redis elasticsearch
```

Verify Redis connectivity:

```powershell
docker exec reachinbox-redis redis-cli ping
```

The expected response is:

```text
PONG
```

### Email Service Configuration

The development environment uses Ethereal Email to capture test messages without delivering them to real recipients.

Configure the SMTP variables in `backend/.env` using an Ethereal test account.

Email connectivity can be checked through:

```text
GET http://localhost:4000/api/email/verify
```

The application also provides SMTP verification through the Settings page.

### Start Backend Services

Run the Express API and BullMQ worker in separate terminals:

```powershell
npm run dev:backend
```

```powershell
npm run dev:worker
```

For production execution:

```powershell
npm --prefix backend run build
npm --prefix backend start
npm --prefix backend run start:worker
```

---

## 2. Frontend Configuration

### Install Dependencies

```powershell
npm --prefix frontend install
```

### API Configuration

The frontend communicates with the backend through the Axios API client.

The default API endpoint is:

```text
http://localhost:4000/api
```

The frontend uses credential-enabled requests to maintain authenticated sessions through HTTP-only cookies.

During development, Vite proxies API requests to the Express backend.

### Start the Frontend

```powershell
npm run dev:frontend
```

Open the application:

```text
http://localhost:5173
```

---

## 3. System Architecture

### Email Campaign Scheduling

Campaign creation begins through the campaign API. The backend validates recipient information, calculates individual delivery schedules, and stores campaign and email records in PostgreSQL.

When a campaign is scheduled, the application updates its status and creates corresponding outbox events within a database transaction.

### Background Job Processing

The outbox publisher transfers email scheduling events to the BullMQ queue.

Each email is represented by a delayed job with a deterministic job ID. Redis maintains the delayed jobs until their scheduled execution time.

This design separates campaign persistence from background email processing.

### Persistence and Restart Recovery

PostgreSQL stores campaign details, email records, delivery attempts, and outbox events. Redis maintains BullMQ queue data and delayed jobs.

The application also includes startup and periodic reconciliation mechanisms to identify unpublished outbox events, missing queue jobs, and stale processing records.

This allows pending work to be recovered following API or worker restarts, subject to the availability and persistence configuration of PostgreSQL and Redis.

### Rate Limiting

Email sending capacity is controlled through an atomic Redis Lua script.

The rate limiter enforces:

- Configurable hourly sending quotas.
- Minimum intervals between email attempts.
- Duplicate reservation protection.
- Deferred processing when sending limits are reached.

Jobs that exceed the configured hourly quota are rescheduled rather than discarded.

### Worker Concurrency

BullMQ worker concurrency is configurable through `WORKER_CONCURRENCY`.

Redis-based atomic reservations coordinate sending capacity across workers, helping maintain the configured sending limits.

### Duplicate Scheduling Protection

Duplicate processing is mitigated through:

- Database uniqueness constraints.
- Deterministic BullMQ job identifiers.
- Campaign scheduling state validation.
- Optimistic email status updates.
- Duplicate job checks before enqueueing.

### Delivery Tracking

Each delivery attempt is recorded in the `EmailDeliveryAttempt` table.

The application tracks attempt status, timestamps, worker information, error details, provider message IDs, and Ethereal preview URLs where available.

Campaign status is updated based on the delivery results of its associated emails.

---

## 4. Feature Implementation

### Backend

| Feature | Implementation |
|---|---|
| Campaign Scheduling | BullMQ delayed jobs |
| Data Persistence | PostgreSQL, Neon and Prisma |
| Rate Limiting | Redis Lua-based reservations |
| Worker Management | Configurable BullMQ concurrency |
| Email Delivery | Nodemailer and SMTP |
| Retry Management | Error classification and exponential backoff |
| Restart Recovery | PostgreSQL outbox and queue reconciliation |
| Authentication | Google OAuth 2.0 with PKCE |
| Lead Management | CSV/TXT parsing and validation |
| Slack Notifications | Slack OAuth and encrypted token storage |
| Email Search | Elasticsearch indexing and search |

### Frontend

The application contains 13 connected pages and workflows.

| Module | Functionality |
|---|---|
| Login | Google authentication |
| Dashboard | Campaign statistics and queue information |
| Inbox | Email listing and delivery details |
| Compose | Email composition and campaign creation |
| Scheduled | Scheduled email management |
| Sent | Successfully processed emails |
| Failed | Failed delivery records |
| Leads | Recipient import and management |
| Campaigns | Campaign listing and details |
| Search | Email search and filtering |
| Settings | Service health and SMTP verification |
| Slack Settings | Slack connection and channel management |

---

## 5. Assumptions and Technical Trade-offs

**Development email delivery:** Ethereal SMTP is used for development and testing. It captures messages for inspection rather than sending them to actual recipients.

**External authentication:** Live Google and Slack authentication require valid application credentials and configured callback URLs.

**Elasticsearch dependency:** Email search requires an available Elasticsearch instance. When the service is unavailable, the API returns an appropriate service-unavailable response rather than fabricated search results.

**Database source of truth:** PostgreSQL stores the application's persistent campaign and email state. Redis and BullMQ support background scheduling and execution.

**Email delivery guarantees:** SMTP delivery and PostgreSQL transactions cannot participate in a shared atomic transaction. Consequently, strict exactly-once delivery cannot be guaranteed across every possible failure scenario. The application uses job deduplication, optimistic status updates, and interrupted-attempt tracking to reduce duplicate delivery risk.

**Rate-limit strategy:** Hourly sending limits use fixed UTC hour windows rather than a sliding 60-minute window.

**Design reference:** The supplied Figma reference requires authorized access. Visual equivalence has not been independently verified.

---

## 6. Testing and Verification

The following verification activities have been reported as completed.

| Verification | Result |
|---|---|
| Backend TypeScript build | Passed |
| Backend unit/API tests | 26/26 passed |
| Redis/BullMQ integration tests | 3/3 passed |
| Frontend production build | Passed |
| Frontend ESLint | Passed |
| Frontend tests | 2/2 passed |
| Prisma schema validation | Passed |
| Prisma Client generation | Completed |
| Neon database migration | Applied |
| Neon database connectivity | Verified |
| Database migration status | Up to date |
| Docker Compose configuration | Validated |
| Redis connectivity | Passed |
| Ethereal SMTP verification | Passed |
| Ethereal test email | Successfully generated |

### Outstanding Integration Verification

The following items require additional testing:

- **Google OAuth:** Live login requires valid Google OAuth credentials.
- **Slack:** Live workspace authorization and message delivery require Slack application credentials.
- **Elasticsearch:** Live search verification requires a running Elasticsearch instance.
- **PostgreSQL CRUD integration tests:** A dedicated integration-test run against a test database remains outstanding.
- **Figma comparison:** Visual comparison requires authorized access to the supplied design.

The backend unit/API tests use mocked external dependencies. The Redis and BullMQ integration tests were run against a live Redis instance. These test results should be interpreted separately.

---

## 7. Repository and Submission

The project should be maintained in a private GitHub repository for the internship review.

### Repository Preparation

Before committing:

1. Confirm that `.env` and `backend/.env` are excluded through `.gitignore`.
2. Check that credentials, tokens, and encryption keys are not staged.
3. Review the files included in the commit.
4. Ensure that the README and supporting documentation are present.

### Git Commands

```powershell
git init
git add .
git status
git commit -m "Initial commit: ReachInbox Email Scheduler"
git branch -M main
git remote add origin https://github.com/<your-username>/<private-repo>.git
git push -u origin main
```

Keep the repository private and provide reviewer access to:

- `Mitrajit`
- `Yadav036`

### Documentation

The project documentation is organized as follows:

- `README.md` — Project overview and setup instructions
- `docs/architecture.md` — System architecture
- `docs/API.md` — REST API reference
- `docs/setup.md` — Environment and installation guide
- `docs/testing.md` — Testing instructions
- `docs/demo-checklist.md` — Demonstration checklist
- `docs/submission-checklist.md` — Final submission requirements

---

## 8. Conclusion

The core ReachInbox Email Scheduler application has been implemented with campaign management, recipient imports, persistent email scheduling, background processing, rate limiting, delivery tracking, and recovery mechanisms.

The frontend and backend builds, automated test suites, database migration, Redis/BullMQ integration checks, and Ethereal SMTP verification have been reported as successful.

Live verification of Google OAuth, Slack, Elasticsearch, and additional PostgreSQL integration tests remains outstanding.

The project is prepared for final technical review and internship submission, subject to completion of the remaining integration checks.
