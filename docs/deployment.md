# Docker / VPS Production Deployment Guide

This guide deploys **ReachInbox Email Scheduler** on a single Linux VPS (Ubuntu 22.04/24.04, 2+ vCPU, 4 GB+ RAM recommended for Elasticsearch) using `docker-compose.prod.yml`.

Nginx serves the built React frontend on port `80` and reverse-proxies `/api/*` directly to the `backend` container, keeping frontend and backend on the same origin.

---

## 1. Prepare the VPS
SSH into your server and install Docker + Docker Compose plugin:
```bash
sudo apt-get update && sudo apt-get install -y ca-certificates curl git
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
# Log out and back in so docker group permissions apply
```

If using Elasticsearch on Linux, ensure `vm.max_map_count` is high enough:
```bash
sudo sysctl -w vm.max_map_count=262144
echo "vm.max_map_count=262144" | sudo tee -a /etc/sysctl.conf
```

---

## 2. Clone Repository & Configure `backend/.env`
```bash
git clone https://github.com/<your-username>/<private-repo>.git
cd <private-repo>
cp .env.example backend/.env
nano backend/.env
```

Set these production values in `backend/.env`:
- `NODE_ENV=production`
- `FRONTEND_URL=https://yourdomain.com` *(or `http://<VPS_IP>` before attaching a domain)*
- `BACKEND_URL=https://yourdomain.com`
- `DATABASE_URL` & `DIRECT_URL`: Your Neon PostgreSQL URLs (with `&schema=scheduler` if sharing a Neon DB)
- `SESSION_SECRET`: Strong random 64-char secret
- `GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET`
- `GOOGLE_CALLBACK_URL=https://yourdomain.com/api/auth/google/callback`
- `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_TOKEN_ENCRYPTION_KEY`
- `SLACK_CALLBACK_URL=https://yourdomain.com/api/slack/callback`
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`

*(Note: `REDIS_URL=redis://redis:6379` and `ELASTICSEARCH_URL=http://elasticsearch:9200` are automatically injected by `docker-compose.prod.yml`.)*

---

## 3. Update OAuth Redirect URIs
1. **Google Cloud Console → Credentials → OAuth Client**:
   - Authorized JavaScript origin: `https://yourdomain.com`
   - Authorized redirect URI: `https://yourdomain.com/api/auth/google/callback`
2. **Slack App → OAuth & Permissions → Redirect URLs**:
   - `https://yourdomain.com/api/slack/callback`

---

## 4. Build & Start All Containers
```bash
docker compose -f docker-compose.prod.yml up -d --build
```

Check container status and logs:
```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f backend worker
```

Verify health:
```bash
curl -s http://localhost/api/health
```

---

## 5. Enable HTTPS (Recommended with Caddy)
If you point a domain (`yourdomain.com`) to your VPS IP:
1. Change `frontend` port in `docker-compose.prod.yml` from `"80:80"` to `"127.0.0.1:8080:80"`.
2. Install Caddy on the host (`sudo apt install -y caddy`) and set `/etc/caddy/Caddyfile`:
   ```caddy
   yourdomain.com {
     reverse_proxy 127.0.0.1:8080
   }
   ```
3. `sudo systemctl reload caddy` — Caddy automatically provisions and renews Let's Encrypt TLS certificates.

