# CertTracker Rust Backend (`backend/`)

Standalone, isolated Rust HTTP backend service mirroring CertTracker's Next.js API route surface (`src/app/api/*`) plus `/api/health` and `/api/skills/{id}/evidence`. Not deployed until phase 5 (decision #83).

## Architecture & Isolation

- **Zero impact outside `backend/`**: This crate lives completely inside `backend/` with its own `Cargo.toml` and `Cargo.lock`. No files in `src/`, `supabase/`, or the repository root are modified.
- **Hexagonal layering**:
  - `src/routes/`, `src/middleware/`, `src/error.rs`: Axum 0.8 HTTP transport, typed auth extractors (`AuthUser`, `AdminUser`, `CronGuard`), CORS/tracing/body limits, and uniform `{ "ok": false, "error": { "code", "message" } }` error responses with `Cache-Control: private, no-store`.
  - `src/domain/`: Pure, deterministic Rust ports of CertTracker's business rules (`dates`, `models`, `export`, `import`, `ai`, `notifications`).
  - `src/clients/`: Trait-backed external gateways (`PgGateway` over self-hosted PostgreSQL, `StorageGateway`, `AiGateway`, `EmailSender`) implemented with pure-Rust `reqwest` (`rustls-tls`) so Windows builds require zero native OpenSSL/C toolchains.
- **Safety invariants**: `#![forbid(unsafe_code)]`, secret redaction in `Config`'s `Debug` output, constant-time SHA-256 comparison for `CRON_SECRET`, and fail-closed pagination (`max_rows = 20_000`).

## Prerequisites

- Rust toolchain (`rustc` / `cargo` with Rust 2021 edition, `clippy`, `rustfmt`).
- On Windows, if `cargo` is not on your shell `PATH`, prepend `%USERPROFILE%\.cargo\bin` (PowerShell: `$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"`). If Visual Studio C++ Build Tools (`link.exe`) are not installed, use the `stable-x86_64-pc-windows-gnullvm` toolchain with `MartinStorsjo.LLVM-MinGW.UCRT` (`winget install MartinStorsjo.LLVM-MinGW.UCRT`).

## Environment Variables

The service loads `.env.local`, `.env`, `../.env.local`, and `../.env` on startup without overwriting explicit process environment variables.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `BE_PORT` | No | `3001` | Port to listen on |
| `BE_HOST` | No | `127.0.0.1` | IP address to listen on; the Docker image sets `0.0.0.0` |
| `DATABASE_URL` | **Yes** | — | PostgreSQL URL of the API login role (`certtracker_api`: `NOBYPASSRLS`, `NOINHERIT`); the service refuses to start without it, or with a superuser/BYPASSRLS role |
| `DB_POOL_SIZE` | No | `10` | Connection pool size (> 0) |
| `DB_STATEMENT_TIMEOUT_MS` | No | `10000` | Per-transaction `statement_timeout` (> 0) |
| `JWT_JWKS_URL` | **Yes** | — | JWKS endpoint used to verify session JWTs locally (`https://` in production) |
| `JWT_AUDIENCE` | No | `authenticated` | Expected `aud` claim |
| `JWT_ISSUER` | No | — | Expected `iss` claim; not checked when unset |
| `NEXT_PUBLIC_SUPABASE_URL` | No | — | Supabase Storage URL, used only to sign evidence links |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | No | — | Supabase anon key, used only with Storage |
| `CRON_SECRET` | Runtime (Cron) | — | Bearer secret (>= 16 chars) for cron endpoints |
| `APP_URL` | No | — | Base URL for links in emails and default CORS. Same rules as the TS app: `https` only (`http` for `localhost`/`127.0.0.1`); credentials, query and fragment are dropped, otherwise ignored |
| `APP_ENV` | **Yes** | — | `development` or `production`; the service refuses to start without it (fail closed). `production` disallows `fake`/`console` transports and localhost CORS defaults. `NODE_ENV=production` together with `APP_ENV=development` is rejected. For local `cargo run` put `APP_ENV=development` in `.env.local` |
| `CORS_ORIGINS` | No | Localhost dev origins (development only; production defaults to `APP_URL`) | Comma-separated allowed CORS origins |
| `AI_TRANSPORT` | Production | `fake` (dev only) | `fake` (refused in production) or `deepseek`. Unset is `fake` in development and a config error in production; `DEEPSEEK_API_KEY` alone never enables DeepSeek |
| `DEEPSEEK_API_KEY` | Runtime (`deepseek`) | — | DeepSeek API key |
| `DEEPSEEK_BASE_URL` | No | `https://api.deepseek.com` | DeepSeek API base URL |
| `DEEPSEEK_MODEL` | No | `deepseek-flash` | Model name for certificate reading |
| `AI_CONFIDENCE_THRESHOLD` | No | `0.6` | Minimum confidence (`0.0..=1.0`) to auto-fill fields |
| `AI_PRICE_INPUT_PER_M` | No | `0.30` | Input token price (USD per 1M tokens) |
| `AI_PRICE_OUTPUT_PER_M` | No | `1.20` | Output token price (USD per 1M tokens) |
| `EMAIL_TRANSPORT` | No | `console` (dev) / `resend` | `console` (refused in production) or `resend` |
| `RESEND_API_KEY` | Runtime (`resend`) | — | Resend API key |
| `EMAIL_FROM` | Runtime (`resend`) | — | Sender address, e.g. `CertTracker <noreply@example.com>` |
| `RUST_LOG` | No | `certtracker_backend=info,tower_http=info` | Tracing filter |

## Running Locally

Start the self-hosted database first (Git Bash), then point the service at it:

```bash
docker compose -f backend/db/compose.yml up -d --build --wait
backend/db/reset.sh        # bootstrap + migrations + seed (see backend/db/README.md)
```

`DATABASE_URL` and `JWT_JWKS_URL` must be set (for example in `.env.local`).

### Windows (PowerShell)

```powershell
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
$env:BE_PORT = "3002"
cargo run --manifest-path backend/Cargo.toml
```

### macOS / Linux

```bash
BE_PORT=3001 cargo run --manifest-path backend/Cargo.toml
```

## Running on a VPS with Docker

`backend/compose.prod.yml` runs three services: `db` (Postgres 17, named volume `pgdata`), `migrate` (one-shot: creates the database if missing, bootstraps roles, applies new migrations; never drops or seeds) and `api`. From the repo root:

```bash
cp backend/deploy/env.db.example backend/.env.db                  # fill with: openssl rand -hex 24
cp backend/deploy/env.production.example backend/.env.production  # API settings
docker compose --env-file backend/.env.db -f backend/compose.prod.yml up -d --build
curl http://127.0.0.1:3001/api/health
```

- **Prebuilt images (small VPS):** building Rust needs several GB of RAM. Build elsewhere, push to a **private** registry repository, set `API_IMAGE` and `MIGRATE_IMAGE` in `.env.db`, then run the same `docker compose` command with `pull` and then `up -d --no-build`. The VPS then needs only `compose.prod.yml` and the two `.env` files.
- Both `.env` files are git-ignored. The database passwords stay in `.env.db` and reach the API only as `DATABASE_URL` (the `certtracker_api` role).
- The API port is published on `127.0.0.1` by default (`API_BIND`, `API_PORT`). Keep it private: the API must sit behind the Next BFF, because local JWT checks do not see revoked sessions (spec, decision #83). Use a private interface or a reverse proxy with TLS, never the open internet.
- **Calling it from the FE (BFF):** set `BACKEND_URL` in the FE's env (e.g. `http://<vps-private-ip>:3001`, with `API_BIND` set to that private address). The Next routes for export, import, evidence and cron then forward to Rust after their own authoritative `getUser()`, sending the user's access token as `Authorization: Bearer`. The browser never calls Rust. `/api/records/ai-read` stays on Next. Rust reads its own Postgres, so set it only once the data has moved there.
- Never run `backend/db/reset.sh` on a server: it drops the database. `migrate` runs on every `up`.
- `/api/records/ai-read` cannot read PDFs yet; keep that route on the Next app.

## Verification Checks

```bash
cargo check --manifest-path backend/Cargo.toml
cargo clippy --manifest-path backend/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path backend/Cargo.toml
```

`cargo test` needs no database and makes no network calls. The database target runs the gateway and route tests against the self-hosted image:

```bash
backend/db/reset.sh
export TEST_DATABASE_URL=postgres://certtracker_api:certtracker_api@127.0.0.1:54329/certtracker
export TEST_DATABASE_ADMIN_URL=postgres://postgres:postgres@127.0.0.1:54329/certtracker
cargo test --manifest-path backend/Cargo.toml --features db-tests --test db
```

## Endpoint Examples (`curl`)

Replace `BASE_URL` (e.g., `http://127.0.0.1:3001`), `<JWT>`, `<ADMIN_JWT>`, `<CRON_SECRET>`, and `<GUID>` with your local values.

### Health

```bash
curl -s http://127.0.0.1:3001/api/health
```

### Export Records (CSV / XLSX)

```bash
curl -s -H "Authorization: Bearer <JWT>" \
  "http://127.0.0.1:3001/api/export/records?format=csv" -o records.csv

curl -s -H "Authorization: Bearer <JWT>" \
  "http://127.0.0.1:3001/api/export/records?format=xlsx" -o records.xlsx
```

### Export Catalogue (Admin, CSV / XLSX)

```bash
curl -s -H "Authorization: Bearer <ADMIN_JWT>" \
  "http://127.0.0.1:3001/api/export/catalogue?format=csv" -o catalogue.csv

curl -s -H "Authorization: Bearer <ADMIN_JWT>" \
  "http://127.0.0.1:3001/api/export/catalogue?format=xlsx" -o catalogue.xlsx
```

### Parse Excel Import (Admin)

```bash
curl -s -X POST -H "Authorization: Bearer <ADMIN_JWT>" \
  -F "file=@records.xlsx" \
  http://127.0.0.1:3001/api/import/parse
```

### AI Certificate Reader

```bash
curl -s -X POST -H "Authorization: Bearer <JWT>" \
  -F "file=@certificate.png" \
  http://127.0.0.1:3001/api/records/ai-read
```

### Record Evidence (307 Signed Redirect)

```bash
curl -i -H "Authorization: Bearer <JWT>" \
  "http://127.0.0.1:3001/api/records/<GUID>/evidence"
```

### Skill Evidence (307 Signed Redirect)

```bash
curl -s -H "Authorization: Bearer <JWT>" \
  "http://127.0.0.1:3001/api/skills/<GUID>/evidence"
```

### Cron Jobs (Dry Run)

`GET` only, like the TS routes (Vercel Cron issues GET); other methods return 405:

```bash
curl -s -H "Authorization: Bearer <CRON_SECRET>" \
  "http://127.0.0.1:3001/api/cron/expiry-alerts?dryRun=1"

curl -s -H "Authorization: Bearer <CRON_SECRET>" \
  "http://127.0.0.1:3001/api/cron/monthly-report?dryRun=1"
```

## Error response shapes (parity with the TS routes)

| Routes | Error body |
| --- | --- |
| `/api/import/parse`, `/api/records/ai-read` | JSON `{ "error": "<message>" }` |
| `/api/export/*` | plain text (`Not signed in.`, `Only admins can export the catalogue.`, `Invalid format.`, `Could not export the data. Try again.`) |
| `/api/records/{id}/evidence`, `/api/skills/{id}/evidence` | plain text `Evidence not found.` with 404 for every failure (no session, bad id, hidden row, foreign path, storage error) |
| `/api/cron/*` | JSON `{ "error": "cron-not-configured" \| "unauthorized" \| "unknown-parameter" \| "email-not-configured" \| "internal" }` |
| `/api/health` | `{ "ok": false, "error": { code, message } }` |

A handler panic becomes a 500 in the same shape; the panic payload is never logged (only its source location).
Database failures are logged as an error code and SQLSTATE only, never message/details.

## Known gaps

- PDF certificates are not rendered for `/api/records/ai-read` (TS uses `unpdf`, at most 3 pages at 1600px). The route answers 422 `That PDF could not be read.` without using a daily AI call. A PDF rasteriser decision is needed before Rust can serve this route.
