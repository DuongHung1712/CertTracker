# CertTracker Rust Backend (`backend/`)

Standalone, isolated Rust HTTP backend service mirroring CertTracker's Next.js API route surface (`src/app/api/*`) plus `/api/health` and `/api/skills/{id}/evidence`.

## Architecture & Isolation

- **Zero impact outside `backend/`**: This crate lives completely inside `backend/` with its own `Cargo.toml` and `Cargo.lock`. No files in `src/`, `supabase/`, or the repository root are modified.
- **Hexagonal layering**:
  - `src/routes/`, `src/middleware/`, `src/error.rs`: Axum 0.8 HTTP transport, typed auth extractors (`AuthUser`, `AdminUser`, `CronGuard`), CORS/tracing/body limits, and uniform `{ "ok": false, "error": { "code", "message" } }` error responses with `Cache-Control: private, no-store`.
  - `src/domain/`: Pure, deterministic Rust ports of CertTracker's business rules (`dates`, `models`, `export`, `import`, `ai`, `notifications`).
  - `src/clients/`: Trait-backed external gateways (`SupabaseGateway`, `AiGateway`, `EmailSender`) implemented with pure-Rust `reqwest` (`rustls-tls`) so Windows builds require zero native OpenSSL/C toolchains.
- **Safety invariants**: `#![forbid(unsafe_code)]`, secret redaction in `Config`'s `Debug` output, constant-time SHA-256 comparison for `CRON_SECRET`, and fail-closed pagination (`max_rows = 20_000`).

## Prerequisites

- Rust toolchain (`rustc` / `cargo` with Rust 2021 edition, `clippy`, `rustfmt`).
- On Windows, if `cargo` is not on your shell `PATH`, prepend `%USERPROFILE%\.cargo\bin` (PowerShell: `$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"`). If Visual Studio C++ Build Tools (`link.exe`) are not installed, use the `stable-x86_64-pc-windows-gnullvm` toolchain with `MartinStorsjo.LLVM-MinGW.UCRT` (`winget install MartinStorsjo.LLVM-MinGW.UCRT`).

## Environment Variables

The service loads `.env.local`, `.env`, `../.env.local`, and `../.env` on startup without overwriting explicit process environment variables.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `BE_PORT` | No | `3001` | Local port to bind on `127.0.0.1` |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | — | Supabase project URL (`http://` or `https://`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | — | Supabase anon key for caller-JWT RLS queries |
| `SUPABASE_SERVICE_ROLE_KEY` | Runtime (AI/Cron) | — | Service-role key for AI usage RPCs and cron jobs |
| `CRON_SECRET` | Runtime (Cron) | — | Bearer secret (>= 16 chars) for cron endpoints |
| `APP_URL` | No | — | Public base URL used for links in emails and default CORS |
| `APP_ENV` / `NODE_ENV` | No | — | Set to `production` to disallow `fake`/`console` transports |
| `CORS_ORIGINS` | No | Localhost dev origins | Comma-separated allowed CORS origins |
| `AI_TRANSPORT` | No | `fake` (dev) / `deepseek` | `fake` (refused in production) or `deepseek` |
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

## Verification Checks

```bash
cargo check --manifest-path backend/Cargo.toml
cargo clippy --manifest-path backend/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path backend/Cargo.toml
```

All unit and Axum integration tests run hermetically via `build_router(state)` with zero external network calls.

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

### Skill Evidence (JSON Metadata + Optional Signed URL)

```bash
curl -s -H "Authorization: Bearer <JWT>" \
  "http://127.0.0.1:3001/api/skills/<GUID>/evidence"
```

### Cron Jobs (Dry Run)

Both `POST` and `GET` (Vercel Cron parity) are supported:

```bash
curl -s -X POST -H "Authorization: Bearer <CRON_SECRET>" \
  "http://127.0.0.1:3001/api/cron/expiry-alerts?dryRun=1"

curl -s -X POST -H "Authorization: Bearer <CRON_SECRET>" \
  "http://127.0.0.1:3001/api/cron/monthly-report?dryRun=1"
```
