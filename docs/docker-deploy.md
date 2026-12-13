# CertTracker Frontend — Docker Deployment Runbook

Production containerization guide for the CertTracker Next.js 16 frontend (`Dockerfile`, `docker-compose.yml`, `GET /api/health`). The image uses `node:22-bookworm-slim` (glibc-compatible for `@napi-rs/canvas` and `unpdf`), runs as non-root `nextjs` (UID `1001`), and listens on port `3000`.

---

## 1. Prerequisites & Build-Time Network Notes

- **Docker Engine 24+** with **Docker Compose v2** (`docker compose`).
- **Build-time outbound network access** is required during `docker build` to reach:
  - npm registry (for `pnpm@11.25.0` and packages),
  - `cdn.sheetjs.com` (for the `xlsx` tarball),
  - Google Fonts (`next/font/google` downloads and self-hosts `Be Vietnam Pro` and `Geist Mono` during `next build`).
- **Runtime image is self-contained**: once built, the container serves all fonts and static assets locally and only needs outbound network access to your Supabase instance (plus Resend and/or DeepSeek if enabled).

---

## 2. Environment Variables: Build-Time vs Runtime

### Build-Time (`--build-arg`) AND Runtime

Next.js inlines `NEXT_PUBLIC_*` variables into the client JavaScript bundle during `next build`, and the server/proxy also reads them at runtime.

| Variable | Description |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL (e.g. `https://<project-ref>.supabase.co`). |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon/publishable API key. |

> **Important:** Changing either `NEXT_PUBLIC_*` value requires rebuilding the Docker image so the new value is inlined into the browser bundle.

### Runtime-Only (Server Secrets & Feature Config)

Never pass these as Docker `ARG` values and never prefix them with `NEXT_PUBLIC_`. Inject them only at container runtime via `--env-file` or your orchestrator's secret store.

| Variable | Required | Description |
| --- | --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes (for cron & AI usage tracking) | Server-only admin key that bypasses RLS. Treat as a high-privilege secret. |
| `CRON_SECRET` | Yes (for cron endpoints) | Random token (`>= 16` characters) verified via `Authorization: Bearer <CRON_SECRET>` on `/api/cron/expiry-alerts` and `/api/cron/monthly-report`. |
| `APP_URL` | Yes | Public HTTPS base URL without a trailing slash (e.g. `https://certs.example.com`) used to build links in notification emails. |
| `RESEND_API_KEY` | When sending emails | Resend API key for production email delivery. |
| `EMAIL_FROM` | When sending emails | Verified sender address (e.g. `CertTracker <noreply@mail.example.com>`). |
| `EMAIL_TRANSPORT` | Optional | Set to `"resend"` in production (or leave unset with `RESEND_API_KEY` + `EMAIL_FROM` configured). `"console"` is rejected when `NODE_ENV=production`. |
| `AI_TRANSPORT` | Optional | Set to `"deepseek"` to enable the AI certificate reader. `"fake"` is rejected in production; leave unset to keep AI disabled. |
| `DEEPSEEK_API_KEY` | When `AI_TRANSPORT=deepseek` | DeepSeek API key. |
| `DEEPSEEK_BASE_URL` | Optional | Override DeepSeek endpoint (default: `https://api.deepseek.com`). |
| `DEEPSEEK_MODEL` | Optional | Override DeepSeek model (default: `deepseek-flash`). |
| `AI_CONFIDENCE_THRESHOLD` | Optional | Minimum field confidence `0–1` (default: `0.6`). |
| `AI_PRICE_INPUT_PER_M` | Optional | USD per million input tokens for logged cost estimates (default: `0.30`). |
| `AI_PRICE_OUTPUT_PER_M` | Optional | USD per million output tokens for logged cost estimates (default: `1.20`). |

---

## 3. Build, Tag, Push & Offline Transfer

### Build the Image

```bash
docker build \
  --build-arg NEXT_PUBLIC_SUPABASE_URL="https://<project-ref>.supabase.co" \
  --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY="<supabase-anon-key>" \
  -t certtracker-web:<tag> \
  .
```

### Push to a Container Registry

```bash
docker tag certtracker-web:<tag> <registry>/certtracker-web:<tag>
docker push <registry>/certtracker-web:<tag>
```

### Offline / Air-Gapped Transfer (`docker save` / `docker load`)

On the build host:

```bash
docker save certtracker-web:<tag> | gzip > certtracker-web-<tag>.tar.gz
```

On the target server:

```bash
docker load < certtracker-web-<tag>.tar.gz
```

---

## 4. Run in Production

### Prepare `.env.production`

Create `.env.production` from `.env.example` on the target host and fill in production values. Never commit `.env.production` to Git (it is excluded by `.gitignore` and `.dockerignore`).

```bash
cp .env.example .env.production
# Edit .env.production with production Supabase, email, cron, and optional AI values
```

### Option A: `docker run`

```bash
docker run -d \
  --name certtracker-web \
  --restart unless-stopped \
  -p 3000:3000 \
  --env-file .env.production \
  certtracker-web:<tag>
```

### Option B: `docker compose`

Build and start in one command (export `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in the shell or a Compose `.env` file for the build args):

```bash
NEXT_PUBLIC_SUPABASE_URL="https://<project-ref>.supabase.co" \
NEXT_PUBLIC_SUPABASE_ANON_KEY="<supabase-anon-key>" \
docker compose up -d --build
```

Start using a prebuilt / pushed / loaded image without rebuilding:

```bash
IMAGE_NAME=<registry>/certtracker-web IMAGE_TAG=<tag> \
docker compose up -d --no-build
```

Optional overrides supported by `docker-compose.yml`:
- `PORT` — host port mapped to container port `3000` (default: `3000`).
- `ENV_FILE` — path to runtime env file (default: `.env.production`; e.g. `ENV_FILE=.env.local`).

### External Scheduler / Cron Jobs

Outside Vercel, schedule HTTP calls to the cron routes from host `cron` or a Kubernetes `CronJob`, passing `CRON_SECRET` as a bearer token:

```bash
# Daily expiry alerts
curl -fsS -H "Authorization: Bearer ${CRON_SECRET}" \
  https://certs.example.com/api/cron/expiry-alerts

# Monthly report
curl -fsS -H "Authorization: Bearer ${CRON_SECRET}" \
  https://certs.example.com/api/cron/monthly-report
```

---

## 5. Verification

### 1. Container Health Status

Wait ~15–30 seconds after startup and confirm Docker reports `healthy`:

```bash
docker inspect --format='{{.State.Health.Status}}' certtracker-web
# Expected: healthy
```

### 2. Health Endpoint Probe

```bash
curl -i http://127.0.0.1:3000/api/health
```

Expected response:
- HTTP `200 OK`
- Header `Cache-Control: no-store`
- Body `{"ok":true}` (no redirect to `/login`)

### 3. Login Page Smoke Test

```bash
curl -I http://127.0.0.1:3000/login
# Expected: HTTP/1.1 200 OK
```

### 4. End-to-End Supabase Connectivity Check

1. Open `/login` in a browser and sign in with an existing account.
2. Confirm `/dashboard` renders live certificate data from Supabase.
3. As an Admin, open `/settings` to verify email transport and cron configuration status.
