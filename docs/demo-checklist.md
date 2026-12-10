# Demo Video Recording Checklist & 5-Minute Script

## Pre-Recording Verification
- [ ] Confirm backend API (`http://localhost:4000/api/health`), BullMQ worker, and frontend (`http://localhost:5173`) are running.
- [ ] Confirm PostgreSQL (Neon `scheduler` schema), Redis, Elasticsearch, and Ethereal SMTP all report healthy in `/settings`.
- [ ] Confirm Google OAuth login and Slack integration (if demonstrating Slack alert) are connected.
- [ ] Prepare a small sample `.csv` file (e.g., 5–10 test recipient addresses, including 1 duplicate or invalid row to showcase validation).

---

## Mandatory Demo Coverage Checklist
1. **Application Opening & Google Login**: Open `http://localhost:5173`, show the Google OAuth login screen, sign in, and verify redirect to `/dashboard` with avatar, name, email, and Logout in the top header.
2. **Creating a Scheduled Email Campaign**: Open **Compose New Email** (`/compose`).
3. **Selecting Recipients**: Upload the sample `.csv`/`.txt` file inline (showing detected valid/invalid/duplicate counts) and confirm recipients selected.
4. **Setting Start Time, Delay & Hourly Limit**: Set start time ~1–2 minutes ahead, set delay (e.g. `2`–`5` seconds), and set hourly limit (e.g. `3` if demonstrating rate limiting).
5. **Scheduling Emails**: Click **Schedule Campaign**.
6. **Showing Scheduled Emails**: Show the **Scheduled Emails** tab on `/dashboard` (and `/scheduled`) plus live BullMQ counts (`waiting` / `delayed`).
7. **Showing Sent Emails After Delivery**: Wait for the worker to process jobs, show status transitioning to `SENT`, and open an email in `/sent` or `/campaigns/:id` to show delivery attempt history and the live **Ethereal Preview URL**.
8. **Demonstrating Restart Recovery**:
   - Schedule a campaign with start time ~2 minutes in the future.
   - Stop the backend worker process (`Ctrl+C` in the worker terminal) while emails are still `SCHEDULED`.
   - Restart the worker (`npm run dev:worker`), showing startup reconciliation logs (`Startup recovery completed`) and confirming the previously scheduled future emails remain `SCHEDULED` (not duplicated or reset) and deliver automatically at their scheduled time.
9. **Bonus — Rate Limiting & Email Delay Under Load**:
   - Schedule 5 emails with `hourlyLimit = 3` and `delaySeconds = 3`.
   - Show the first 3 emails sending 3 seconds apart, and emails #4–#5 automatically deferred to the next UTC hour window (`DEFERRED_RATE_LIMIT` attempt + `RateLimitEvent` in Dashboard + live Slack notification if connected).

---

## Suggested Recording Script (Total: ~4m 30s, Under 5-Minute Limit)

- **0:00 – 0:30 | Intro & Google Login**
  - Open `http://localhost:5173/login`, briefly explain the stack (React/TS, Express/Prisma/Neon, BullMQ/Redis, Nodemailer/Ethereal, Slack, Elasticsearch).
  - Click **Continue with Google**, complete OAuth, and point out the top header (user avatar, name, email, Logout).
- **0:30 – 1:30 | Compose, CSV Upload & Campaign Scheduling**
  - Click **Compose New Email**.
  - Select sender, enter subject & body, upload sample `.csv` inline (highlight detected email counts), set start time (+1 min), `delaySeconds = 3`, `hourlyLimit = 3`, and click **Schedule Campaign**.
- **1:30 – 2:15 | Scheduled Emails & BullMQ Queue Visibility**
  - Open `/dashboard` → **Scheduled Emails** tab and BullMQ Queue Status (`delayed` / `waiting` counts).
  - Open `/campaigns/:id` to show individual staggered `scheduledFor` timestamps.
- **2:15 – 3:05 | Sent Emails & Ethereal Preview**
  - Show emails transitioning to **Sent Emails** as the worker processes them.
  - Click a sent email to show `EmailDeliveryAttempt`, `providerMessageId`, and open the **Ethereal Preview URL** in a browser tab.
- **3:05 – 3:55 | Bonus: Rate Limiting & Slack Alert**
  - Point out emails #4–#5 deferred when `hourlyLimit = 3` was hit (`DEFERRED_RATE_LIMIT` in attempt history + `Recent Rate Limit Events` on Dashboard).
  - Switch to Slack (`#all-reachinbox-scheduler`) to show the live rate-limit notification message.
- **3:55 – 4:40 | Restart Recovery Demonstration**
  - Create/schedule a short future campaign (+60s), stop the worker terminal (`Ctrl+C`), refresh `/scheduled` to show jobs remain persisted in PostgreSQL & Redis.
  - Restart `npm run dev:worker`, show `Startup recovery completed` in logs, and show the pending future emails delivering on schedule without duplicates.
- **4:40 – 4:55 | Wrap-Up**
  - Briefly show **Email Search** (`/search` via Elasticsearch) and **App Settings** (`/settings`) health check, then conclude.

