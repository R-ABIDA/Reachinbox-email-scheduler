# Setup & Configuration Guide

## 1. Prerequisites

- Node.js 20+ (tested on v24.14.1)
- npm 10+
- Docker Desktop / Docker Compose (for local PostgreSQL, Redis, Elasticsearch)
- Optional external accounts:
  - Neon PostgreSQL database
  - Google Cloud Console OAuth 2.0 Web Client
  - Ethereal Email SMTP account (https://ethereal.email/create)
  - Slack App with OAuth v2 (`chat:write`, `channels:read`, `groups:read`, `incoming-webhook`)

---

## 2. Environment Variables

Copy `.env.example` to `.env` at the repository root (or `backend/.env`):

```bash
cp .env.example .env
```

Key variables:
- `DATABASE_URL`: PostgreSQL connection string (Neon pooled URL or `postgresql://postgres:postgres@localhost:5432/reachinbox_scheduler?schema=public`).
- `DIRECT_URL`: Direct PostgreSQL URL used by Prisma migrations (same as `DATABASE_URL` locally; non-pooled endpoint on Neon).
- `REDIS_URL`: Redis connection string (`redis://localhost:6379`).
- `SESSION_SECRET`: Random string (32+ chars) for session security.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`: Google OAuth 2.0 credentials. Callback URL: `http://localhost:4000/api/auth/google/callback`.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`: Ethereal or SMTP credentials.
- `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_CALLBACK_URL`, `SLACK_TOKEN_ENCRYPTION_KEY`: Slack OAuth credentials + 64-char hex AES-256-GCM key (`openssl rand -hex 32`).
- `ELASTICSEARCH_URL`: Elasticsearch endpoint (`http://localhost:9200`).

---

## 3. Infrastructure & Database Setup

### Start Local Infrastructure via Docker Compose
```bash
docker compose up -d
```

Verify services:
```bash
docker compose ps
docker exec reachinbox-redis redis-cli ping
curl http://localhost:9200/_cluster/health
```

### Install Dependencies & Run Prisma Migrations
```bash
npm --prefix backend install
npm --prefix frontend install

npm --prefix backend run prisma:validate
npm --prefix backend run prisma:generate
npm --prefix backend run prisma:migrate:dev -- --name init
```

*(For Neon or production deployments, use `npm --prefix backend run prisma:migrate:deploy`.)*

---

## 4. Running the Application

Run the three processes in separate terminals:

```bash
# Terminal 1: Express API Server (http://localhost:4000)
npm run dev:backend

# Terminal 2: BullMQ Worker & Outbox Reconciler
npm run dev:worker

# Terminal 3: React + Vite Frontend (http://localhost:5173)
npm run dev:frontend
```

### Production Build
```bash
npm run build
```

