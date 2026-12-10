# Testing Guide — ReachInbox Email Scheduler

## 1. Automated Test Suites

### Backend Tests (Vitest + Supertest)
```bash
npm --prefix backend test
```
Covers:
- `tests/unit/cryptoAndAuth.test.ts`: PKCE pair verification, AES-256-GCM Slack token encryption/decryption, OAuth state single-use consumption & replay prevention, protected route 401 checks, invalid callback handling, Redis session login/logout.
- `tests/unit/leadParser.test.ts`: CSV header detection, quoted fields with commas, email normalization, duplicate detection, TXT parsing with blank lines, unsupported file type & binary payload rejection.
- `tests/unit/campaignAndApi.test.ts`: Campaign creation staggered `scheduledFor` timestamps, duplicate scheduling `409 Conflict` prevention, user ownership isolation, empty recipient rejection, multipart CSV lead upload API.
- `tests/unit/rateLimiterAndWorker.test.ts`: Redis Lua hourly quota, minimum inter-attempt delay, concurrent worker reservations, duplicate attempt reservation guard, retry accounting, SMTP success/retryable/permanent failure handling, rate-limit deferral + Slack alert trigger.
- `tests/unit/outboxAndIntegrations.test.ts`: Outbox publishing & retry backoff, stale lock & missing BullMQ job reconciliation, Slack team-ID guard & API error resilience, Elasticsearch index mapping creation, idempotent indexing, user-scoped search filters, and 503 unavailable handling.

### Frontend Tests (Vitest + React Testing Library)
```bash
npm --prefix frontend test
```
Covers component rendering (`StatusBadge`) and `LoginPage` Google OAuth workflow & PKCE status UI.

## 2. Static Checks & Builds
```bash
npm --prefix backend run build
npm --prefix frontend run build
npm --prefix frontend run lint
npm --prefix backend run prisma:validate
docker compose config
```

## 3. Running Integration Tests Against Dedicated Test Instances
Unit tests mock Prisma/Redis/SMTP/Slack/Elasticsearch so they run without external credentials and never touch production databases.
When verifying live infrastructure end-to-end, always use dedicated local or test database/Redis instances (never point tests at a production Neon database).

