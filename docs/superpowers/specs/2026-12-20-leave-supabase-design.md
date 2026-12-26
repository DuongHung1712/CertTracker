# Leave Supabase: Rust backend, self-hosted PostgreSQL, Cloudinary — design

Date: 2026-12-20. Decision #83 (replaces the timing in #59 and the hosting of #1/#5). Status: draft for approval.

> **Tóm tắt (VI):** Bỏ hẳn Supabase. Backend là service Rust (Axum) đã có ở `backend/`; database là PostgreSQL tự host trong Docker trên VPS của chủ dự án; file chứng chỉ lưu ở Cloudinary (gói free); AI vẫn là DeepSeek; e-mail vẫn là Resend. Frontend Next.js chạy ở một server khác và gọi Rust từ phía server (BFF), trình duyệt không gọi thẳng Rust. RLS vẫn là lớp bảo mật chính: một migration "giả lập nền Supabase" (role, schema `auth`, `auth.uid()`, `storage`, `extensions`) để toàn bộ 52 migration và 43 file pgTAP chạy nguyên trên Postgres thường. Spec này chi tiết giai đoạn 0–2; giai đoạn 3–7 là lộ trình, mỗi giai đoạn sẽ có spec/plan riêng.

## Intent

CertTracker runs on Supabase Cloud (Postgres, Auth, Storage, Realtime, PostgREST) and Vercel. The owner wants to own the whole stack: a Rust backend, a PostgreSQL database they host, and no Supabase dependency at all. The Rust service already exists on branch `feature/NoTicket-create-isolated-rust-backend-service` (8 API routes ported, reviewed and fixed on 2026-12-20), but it still talks to Supabase over HTTP.

This spec fixes the target architecture and details the first two building blocks: (1) the existing schema running on plain PostgreSQL with RLS intact, and (2) the Rust service talking to that database directly.

## Target architecture

```
Browser ──► Next.js (FE server) ──HTTPS──► Rust API (VPS) ──► PostgreSQL (VPS, Docker network only)
            session cookie (HttpOnly)       bearer token        RLS per user (role + jwt claims)
                                             ├─► Cloudinary (authenticated assets, server-side only)
                                             ├─► DeepSeek (AI)
                                             └─► Resend (e-mail)
```

- **VPS (owner's):** Docker Compose with `api` (Rust), `db` (PostgreSQL 17), and a reverse proxy for TLS (Caddy). `db` has no published port.
- **FE server (separate):** the Next.js container from PR #75. Its server code (Server Components, Server Actions, route handlers) is the only caller of the Rust API (BFF). The browser never calls Rust.
- **Rust API:** reachable only over HTTPS; the VPS firewall allows only the FE server's IP, plus a shared `X-Backend-Key` header as a second guard. The user's session token is the authority for data access.

## Goals

- No Supabase product or SDK left at the end of the roadmap (`@supabase/*`, PostgREST, GoTrue, Storage, Realtime, Supabase CLI for migrations).
- RLS stays the primary security layer (CLAUDE.md invariant 1). The 62 policies, 81 functions and 43 pgTAP files keep working without rewriting authorization in Rust.
- Each phase leaves a working app; the roadmap can stop after any phase.
- Evidence files (they contain people's names) are never reachable by a public or permanent URL.

## Non-goals

- No change to features, UI, data model or business rules.
- No database other than PostgreSQL; no ORM.
- No Kubernetes, no multi-node setup, no high availability. One VPS, one database.
- Phases 3–7 are not designed here beyond the decisions they need from this spec.

## Anti-goals (a failure even if it works)

- Authorization moved into Rust `if` statements while RLS is switched off or bypassed by the API's database role.
- A Cloudinary URL for an evidence file reaches a browser, an e-mail or a log.
- Self-hosted database without a tested restore.
- The Rust API's database login role has `BYPASSRLS` or owns the tables.

## Constraints

- Current state (CLAUDE.md): production has no real data yet; several migrations are not yet pushed to Supabase production. The pilot (decision #61) has not started.
- Migrations reference Supabase platform objects: `auth.users` (8 files, incl. FKs and the `on_auth_user_created` trigger), `auth.uid()` (28 uses), roles `authenticated`/`anon`/`service_role` (97 + 9 uses), `storage.buckets`/`storage.objects` (1 file), `extensions.citext` (21 uses), publication `supabase_realtime` (already guarded by `if exists`). `supabase/seed.sql` inserts into `auth.users` and `auth.identities` using `extensions.crypt`.
- pgTAP tests already impersonate users the way Rust will: `set_config('request.jwt.claims', …)` plus `set_config('role', 'authenticated', true)` or `set local role anon` (e.g. `supabase/tests/database/04_rls.test.sql:7-8,42`).
- Cloudinary free plan (checked 2026-12-20): 25 credits/month (≈1 GB storage, bandwidth or 1 000 transformations each); PDF delivery is blocked by default on free accounts (Settings → Security); `authenticated` delivery type requires signed URLs for the original and all derivatives, but **signed URLs do not expire** — expiring access needs token auth, which the free plan does not include; authenticated assets cannot be transformed on the fly, only through eager transformations at upload.
- Cloudinary becomes a second third party that receives images with a person's name (like DeepSeek, decision #75 exception to R-29): needs the Admin's approval of its terms before real files go there.

## Approaches considered

1. **Emulate the Supabase platform objects in plain Postgres, keep RLS (chosen).** A bootstrap migration creates the roles, `auth` schema (`users`, `identities`, `uid()`, `role()`, `jwt()`), `storage` schema stubs and `extensions` schema. Existing migrations run unchanged; Rust sets role + claims per transaction exactly like the pgTAP tests. Cost: we own a small shim that must stay compatible. Benefit: zero rewrite of authorization, tests keep proving it.
2. **Rewrite migrations to drop Supabase names** (`app_users`, own `current_user_id()`). Cleaner names, but touches ~30 migration files and all pgTAP tests at once, for no behaviour gain. Can be done later as a cleanup once Supabase is gone.
3. **Authorization in Rust, Postgres as plain storage.** Rejected: breaks invariant 1, throws away 43 tested files, and every new query becomes a security review.

Frontend calling style: **BFF (chosen)** over the browser calling Rust directly. Different domains would make the Rust session cookie third-party; the BFF keeps the cookie first-party on the FE domain, keeps CORS out of the picture, matches today's Server Actions, and lets the API stay behind an IP allow-list.

Evidence delivery: **Rust streams the file (chosen)** over handing the browser a Cloudinary signed URL, because free-plan signed URLs never expire.

## Transition (answered by the owner, 2026-12-20)

- The DAS pilot (decision #61) runs on the current Supabase + Next stack, unchanged. It does not wait for this work.
- Rust is **not deployed and not called by Next** until phase 5 is complete. Phases 1–5 are verified locally and in CI against the self-hosted Postgres image, with seed data.
- Rust never connects to Supabase's database (no extra roles on Supabase, no Supavisor/pooling work).
- Phase 7 moves the pilot's data once: `pg_dump` of `public` + the used `auth.users`/`auth.identities` columns into the bootstrapped database; users keep their bcrypt hash and are re-hashed on next sign-in; evidence files are copied from Supabase Storage to Cloudinary with the same path rule.

## Roadmap

| Phase | What | Done when |
|---|---|---|
| 0 | Decision #83, this spec, answers to the open questions | Owner approves |
| 1 | Schema on plain Postgres (this spec) | `db reset` equivalent + all 43 pgTAP files green on a `postgres:17` + pgTAP container, no Supabase CLI |
| 2 | Rust ↔ Postgres directly with RLS (this spec), local/CI only | `clients/supabase.rs` data access replaced by `sqlx`; the 8 ported routes pass their tests against the self-hosted Postgres image; nothing deployed |
| 3 | Auth in Rust | Sign-in, sign-out, invite/accept, reset and change password, rate limiting; `auth.users` owned by Rust; Next stores the token in its own HttpOnly cookie |
| 4 | Storage on Cloudinary | Upload, stream download, delete; PDF pages to JPEG for AI via eager transformation; Supabase Storage objects migrated |
| 5 | Next as a pure UI over the Rust API | 66 Server Actions and 15 query modules call Rust; OpenAPI contract with generated TS types; Realtime replaced (SSE or polling); `@supabase/*` removed |
| 6 | VPS infrastructure | Compose (api, db, caddy), firewall, nightly `pg_dump` off-VPS with a tested restore, cron inside Rust, runbook in `docs/deploy/` |
| 7 | Cut-over | Pilot runs on the new stack; Supabase project deleted; CLAUDE.md updated |

Phases 1–2 ship as one PR. Phases 3 and 4 are independent of each other. Phase 5 ships as several PRs, one feature at a time.

## Phase 1 — schema on plain PostgreSQL

### Bootstrap (platform shim)

A SQL file that runs **once, before** the first migration, only on self-hosted databases. It lives outside `supabase/migrations/` (proposed: `backend/db/bootstrap.sql`) so it can never run against Supabase, where these objects already exist. It must be idempotent.

It creates:

- **Roles** (all `NOLOGIN`): `anon`, `authenticated`, `service_role` (`BYPASSRLS`, used only by cron and AI usage, as today — decisions #20, #35, #75).
- **Login role** `certtracker_api`: `LOGIN`, `NOBYPASSRLS`, not the owner of any table, member of `anon`, `authenticated` and `service_role` so it can `SET LOCAL ROLE` to each. Tables are owned by a separate migration role (`certtracker_owner`).
- **Ownership of the stubs:** `certtracker_owner` owns `auth.users` and `storage.objects` (and the other stubs), because migrations create a trigger on `auth.users` (`20260928000001_org_and_members.sql:100`) and policies on `storage.objects` (`20260930000001:60-71`), which Postgres allows only to the table owner.
- **Schema `extensions`** with `citext` and `pgcrypto` (seed uses `extensions.crypt` / `gen_salt`).
- **Schema `auth`**:
  - `auth.users` with the columns the migrations, seed and triggers use (at least `id uuid primary key`, `email`, `encrypted_password`, `email_confirmed_at`, `raw_user_meta_data jsonb`, `raw_app_meta_data jsonb`, `created_at`, `updated_at`, `last_sign_in_at`, `aud`, `role`, `instance_id`). The builder lists the exact set by grepping migrations, seed and `src/`.
  - `auth.identities` with the columns `seed.sql` inserts.
  - `auth.uid()`, `auth.role()`, `auth.jwt()` with the same bodies as Supabase (read `request.jwt.claims`, falling back to `request.jwt.claim.sub` / `.role`).
- **Schema `storage`**: `storage.buckets` (`id`, `name`, `public`, `file_size_limit`, `allowed_mime_types`, `created_at`) and `storage.objects` (`id`, `bucket_id`, `name`, `owner`, `created_at`, `metadata`) with RLS enabled, so `20260930000001` runs unchanged. In phase 4 these stubs stop being used; `public.can_access_evidence(name)` stays and Rust calls it.
- **Grants** matching Supabase defaults that the migrations rely on (usage on `public`, `auth`, `extensions` for `anon`/`authenticated`/`service_role`; default privileges as in Supabase's `public` schema). The builder derives the minimal set by running all migrations and pgTAP and fixing what fails — never by granting `ALL` to `anon`.
- **Publication** `supabase_realtime` is created empty and owned by `certtracker_owner` because pgTAP `05_records_week3` asserts it; phase 5 removes it together with Realtime.

### Running migrations

- Migrations stay in `supabase/migrations/` for now (moving the folder is a later cleanup). File names are already `<number>_<name>.sql`, which `sqlx migrate` accepts; history goes in `_sqlx_migrations`.
- Proposed tool: `sqlx migrate run` (same toolchain as phase 2). Bootstrap runs first via `psql` as a superuser; migrations run as `certtracker_owner`.
- A script replaces `supabase db reset` for local work: drop + create database, bootstrap, migrate, seed.
- `pnpm db:types` (Supabase type generator) keeps working against Supabase until phase 5, then is replaced by the OpenAPI types.

### Tests

- A Docker image `postgres:17` with pgTAP; the 43 files run with `pg_prove` against the bootstrapped, migrated database.
- CI job: bootstrap + migrate + seed + pgTAP on every PR touching `supabase/` or `backend/db/`.
- Existing Supabase-based CI stays until phase 7.

## Phase 2 — Rust talks to PostgreSQL directly

- Replace the PostgREST calls in `backend/src/clients/supabase.rs` with `sqlx` (Postgres, `runtime-tokio`, `tls-rustls`). Keep the `SupabaseGateway` trait seam (rename to a neutral name) so route code and tests barely change.
- **Every user request runs in one transaction:**
  ```sql
  begin;
  set local role authenticated;              -- or anon when no session
  select set_config('request.jwt.claims', $1, true);   -- {"sub": "<user id>", "role": "authenticated", ...}
  ... queries ...
  commit;
  ```
  The claims JSON has the same shape Supabase issues today, so `auth.uid()`, `app_role()`, `my_member_id()` keep working. `set_config` uses a bind parameter, never string formatting.
- **Cron and AI usage** use `set local role service_role` in their own transactions, only in the code paths that use the service-role key today.
- **Pool:** one `sqlx::PgPool` logging in as `certtracker_api`; size from config (default 10). Statement timeout per transaction (proposed 10 s; import commit may need more).
- **Who the user is (until phase 3):** Rust still validates a Supabase-shaped JWT. In local/CI the tests sign tokens with a test key served as JWKS; the code path is the one phase 3 keeps. To avoid a network call per request, verify it locally against the project's JWKS (tokens are asymmetric, ES256/RS256: `src/features/auth/queries.ts:20`), cache the keys, read `sub` and `role`, and pass the original claims into `request.jwt.claims`. Phase 3 replaces the issuer, not this mechanism.
- **Revoked sessions (decision #57 gap):** local JWKS verification does not see revoked sessions; a token stays valid until `exp`. Until phase 3, Rust relies on the Next server's authoritative `getUser()` check (decision #57) before it forwards a request. So Rust must not be reachable except behind the Next BFF. Phase 3 must decide how revocation is checked (for example a sessions table lookup) before Rust is exposed.
- RPCs called today through PostgREST (`claim_ai_call`, `claim_notification`, the 19 used by the app) become `select public.<fn>(...)` inside the same transaction.
- Storage is untouched in phase 2: the evidence routes keep their path checks and `can_access_evidence`, with the storage client behind a trait and faked in tests; phase 4 plugs in Cloudinary.
- **Tests:** integration tests run against a real Postgres (testcontainers or the Compose `db` service in CI), bootstrapped and seeded, covering: member sees only own records, manager scope, admin, anon denied, cron as `service_role`, evidence access via `can_access_evidence`.

## Decisions already fixed for later phases

- **Auth (3):** Rust issues the session token; same claims shape as above. Password hashing argon2id; users imported from Supabase keep their bcrypt hash and are re-hashed on next sign-in. Next keeps the token in an HttpOnly, Secure, SameSite=Lax cookie on the FE domain and forwards it as `Authorization: Bearer`. Account e-mails (invite, reset) follow decision #60 and go through Resend.
- **Storage (4):** upload with `type: authenticated`; `public_id` keeps today's path rule `{member_id}/{record_id}/{file}` (records) and `{member_id}/skills/{id}/{file}` (skills) so the own-path checks stay valid; Rust checks access with `can_access_evidence` under the user's role, then downloads from Cloudinary server-side and streams the bytes to Next, which streams them to the browser. PDF pages for AI come from eager transformations at upload (`pg_1..3`, `c_limit,w_1600,h_1600`, `f_jpg`, `q_85`), which closes the "Rust cannot render PDF" shortcut. Enable "Allow delivery of PDF and ZIP files" in Cloudinary Security settings.
- **Infra (6):** `db` port not published; backups leave the VPS; restore is tested before go-live.

## Open questions for the owner

1. ~~Pilot on the new stack or on Supabase first?~~ **Answered 2026-12-20:** the pilot runs on the current Supabase stack; Rust runs only locally and in CI until phase 5 is done (see *Transition*).
2. Admin approval of Cloudinary's terms for files that contain names (like WBS 1.8 for DeepSeek)?
3. Domains: are FE and API on the same registrable domain (e.g. `app.` / `api.` of one domain)? Only matters if the browser ever needs to call the API directly; the BFF design does not.
4. Where do off-VPS backups go (another provider's object storage, a second machine)?

## Left to the builder

- Exact column lists of the `auth` and `storage` stubs and the minimal grants, found by running migrations, seed and pgTAP.
- Migration runner details (`sqlx migrate` vs `dbmate`) if `sqlx` cannot run the bootstrap/owner split cleanly.
- Whether integration tests use testcontainers or a Compose service.
- Pool size and timeouts.

## Builder's own calls (to check while reading)

- Bootstrap lives in `backend/db/bootstrap.sql`, outside `supabase/migrations/`.
- `service_role` keeps `BYPASSRLS` (same as Supabase) and is reachable only by `SET LOCAL ROLE` from `certtracker_api`.
- Phase 2 verifies the Supabase JWT locally instead of calling `/auth/v1/user`.
- Postgres 17.
