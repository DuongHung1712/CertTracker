# Leave Supabase — Phases 1–2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run the existing schema (52 migrations, 43 pgTAP files) on plain self-hosted PostgreSQL with RLS intact, and make the Rust service read and write that database directly with `sqlx`, every user request running under the user's role and JWT claims.

**Architecture:** A bootstrap SQL file emulates the Supabase platform objects (roles, `auth`, `storage`, `extensions`) so migrations run unchanged. The Rust `SupabaseGateway` data methods get a new `sqlx` implementation (`PgGateway`) that opens one transaction per call with `set local role` + `request.jwt.claims`. User identity comes from a locally verified JWT (JWKS). Storage signing stays on its own small trait, untouched until phase 4. Nothing is deployed: everything runs locally and in CI.

**Tech Stack:** PostgreSQL 17 + pgTAP (Docker), `sqlx` 0.8 (postgres, runtime-tokio, tls-rustls, migrate, json, uuid, chrono), `jsonwebtoken` 9, Axum 0.8, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-20-leave-supabase-design.md` (decision #83).

## Global Constraints

- RLS is the primary security layer; no authorization `if`s in Rust replace a policy (CLAUDE.md invariant 1).
- `certtracker_api` (the API's login role): `LOGIN`, `NOBYPASSRLS`, owns no table; member of `anon`, `authenticated`, `service_role`.
- `service_role`: `NOLOGIN`, `BYPASSRLS`; used only by cron and AI usage code paths (decisions #20, #35, #75).
- Tables and the `auth`/`storage` stubs are owned by `certtracker_owner`.
- Bootstrap lives in `backend/db/bootstrap.sql`, outside `supabase/migrations/`, idempotent, never run against Supabase.
- Migrations stay in `supabase/migrations/`, applied with `sqlx migrate run --source ../supabase/migrations` as `certtracker_owner`. No existing migration file is edited.
- `request.jwt.claims` is always set with a bind parameter (`select set_config('request.jwt.claims', $1, true)`), never by string formatting.
- PostgreSQL 17. `db` port bound to `127.0.0.1` only in compose.
- Rust is not deployed and not called by Next in these phases (spec *Transition*). Rust never connects to Supabase's database.
- Never log claims, emails, names or row data (R-29); log only error codes.
- Dates: `Asia/Ho_Chi_Minh` (CLAUDE.md invariant 5) — unchanged code paths keep `domain/dates.rs`.
- Commits: Conventional Commits, English, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do not push.

## Review Focus

1. **A transaction reused across users from the pool** — `set local` must not leak role/claims to the next request on the same connection. Pinned in Task 4 (`claims_do_not_leak_across_pooled_connections`).
2. **No/garbage token** — must run as `anon` (empty claims), never as `authenticated` with a null `sub`. Pinned in Task 4 (`anon_has_no_uid`) and Task 5 (`rejects_*`).
3. **Token signed with `alg: none` or HS256 using the public key as secret** — must be rejected. Pinned in Task 5.
4. **The API role accidentally able to bypass RLS** (superuser URL in `DATABASE_URL`, owner role, `BYPASSRLS`) — startup must refuse. Pinned in Task 4 (`refuses_role_that_bypasses_rls`).
5. **Manager sees a member outside their scope / member sees another member's record through a new SQL query** — pinned in Task 7 role matrix tests.

---

### Task 1: Self-hosted database image, bootstrap and reset script

**Files:**
- Create: `backend/db/Dockerfile` — `FROM postgres:17`, installs `postgresql-17-pgtap` and `libtap-parser-sourcehandler-pgtap-perl` (for `pg_prove`).
- Create: `backend/db/compose.yml` — service `db` built from the Dockerfile, `POSTGRES_PASSWORD=postgres`, port `127.0.0.1:54329:5432`, healthcheck `pg_isready`.
- Create: `backend/db/bootstrap.sql` — the platform shim (spec *Phase 1 → Bootstrap*).
- Create: `backend/db/reset.sh` — `bash`, `set -euo pipefail`.
- Create: `backend/db/README.md` — how to start, reset, test.

**Interfaces:**
- Produces: a database `certtracker` reachable at `postgres://certtracker_api:certtracker_api@127.0.0.1:54329/certtracker` (API) and `postgres://certtracker_owner:certtracker_owner@127.0.0.1:54329/certtracker` (owner), migrated and seeded. Passwords are local-dev only; `reset.sh` reads `DB_API_PASSWORD`/`DB_OWNER_PASSWORD` with those defaults.
- Produces: `backend/db/reset.sh [--no-seed]`.

- [ ] **Step 1:** Write `bootstrap.sql`. It creates, each guarded so a second run is a no-op:
  - roles `anon`, `authenticated` (NOLOGIN), `service_role` (NOLOGIN BYPASSRLS), `certtracker_owner` (LOGIN, password from psql variable `:owner_password`), `certtracker_api` (LOGIN NOBYPASSRLS, `:api_password`), `grant anon, authenticated, service_role to certtracker_api`;
  - schema `extensions` (owner `certtracker_owner`) with `citext` and `pgcrypto`;
  - schema `auth` (owner `certtracker_owner`): `auth.users` with `id uuid primary key`, `email text` (as in Supabase; migrations only read it), `last_sign_in_at timestamptz`, and every column `supabase/seed.sql:51-55` inserts (`instance_id uuid`, `aud`, `role`, `encrypted_password`, `email_confirmed_at`, `raw_app_meta_data jsonb`, `raw_user_meta_data jsonb`, `created_at`, `updated_at`, `confirmation_token`, `recovery_token`, `email_change_token_new`, `email_change` as `text`/`timestamptz`), plus `banned_until timestamptz` and `deleted_at timestamptz`, which migration views read (`grep -n 'u\.' supabase/migrations/*`); `auth.identities (id uuid default gen_random_uuid() primary key, user_id uuid references auth.users on delete cascade, provider_id text, identity_data jsonb, provider text, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz)`; functions `auth.uid() returns uuid`, `auth.role() returns text`, `auth.jwt() returns jsonb`, all `language sql stable`, reading `nullif(current_setting('request.jwt.claim.sub', true), '')` first, then `current_setting('request.jwt.claims', true)::jsonb ->> 'sub'` (same for `role`);
  - schema `storage` (owner `certtracker_owner`): `storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[], created_at timestamptz default now())`, `storage.objects (id uuid default gen_random_uuid() primary key, bucket_id text references storage.buckets, name text, owner uuid, created_at timestamptz default now(), metadata jsonb)`, `alter table storage.objects enable row level security`;
  - grants: `usage` on schemas `public`, `auth`, `extensions`, `storage` to `anon, authenticated, service_role`; `execute` on the three `auth.*` functions to the same; `alter default privileges for role certtracker_owner in schema public grant select, insert, update, delete on tables to anon, authenticated, service_role` and the same for sequences (`usage, select`) and functions (`execute`) — matching Supabase's defaults, which the migrations' explicit `revoke`s then narrow.
  - `alter database certtracker set search_path = public, extensions` is NOT added (migrations qualify `extensions.`).
- [ ] **Step 2:** Write `reset.sh`: drop and recreate database `certtracker` as `postgres`; run `bootstrap.sql` as `postgres` with `-v ON_ERROR_STOP=1 -v owner_password=… -v api_password=…`; `alter database certtracker owner to certtracker_owner`; `alter schema public owner to certtracker_owner`; `sqlx migrate run --source ../supabase/migrations --database-url <owner url>`; unless `--no-seed`, run `supabase/seed.sql` as `postgres`.
- [ ] **Step 3:** Run `docker compose -f backend/db/compose.yml up -d --build` then `backend/db/reset.sh`.
  Expected: exits 0; `psql <owner url> -c "select count(*) from _sqlx_migrations"` prints `52`; `select count(*) from auth.users` prints `3`.
  If a migration fails, fix it **in `bootstrap.sql`** (missing column, grant, ownership) — never by editing the migration.
- [ ] **Step 4:** Run `backend/db/reset.sh` a second time. Expected: exits 0 (idempotent bootstrap).
- [ ] **Step 5:** Commit `feat(db): bootstrap self-hosted PostgreSQL that runs the Supabase migrations`.

### Task 2: pgTAP suite green on plain PostgreSQL, plus role guards

**Files:**
- Create: `backend/db/test.sh` — runs `pg_prove` inside the `db` container over `supabase/tests/database/*.sql` and `backend/db/tests/*.sql`, against `certtracker` as `postgres`.
- Create: `backend/db/tests/00_platform_roles.test.sql`.
- Modify: `backend/db/bootstrap.sql` (only to make tests pass).

**Interfaces:**
- Consumes: Task 1 database.
- Produces: `backend/db/test.sh` exit code 0 = all green.

- [ ] **Step 1: Write the failing role test** `backend/db/tests/00_platform_roles.test.sql` (pgTAP, `begin; select plan(N); … select * from finish(); rollback;`) asserting:
  - `select rolbypassrls from pg_roles where rolname = 'certtracker_api'` is `false`; `rolsuper` is `false`;
  - `select rolbypassrls from pg_roles where rolname = 'service_role'` is `true`; `rolcanlogin` is `false`;
  - `select count(*) from pg_tables where tableowner = 'certtracker_api'` is `0`;
  - every table in `public` has `relrowsecurity = true` (`select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity` is `0`);
  - with `set local role authenticated` and claims `{"sub":"5eed0000-0000-0000-0000-00000000f00c","role":"authenticated"}`, `auth.uid()` equals that uuid; with `set local role anon` and claims `''`, `auth.uid()` is null.
- [ ] **Step 2:** Run `backend/db/test.sh`. Expected: the role test passes or fails only on missing bootstrap pieces; note every failing Supabase pgTAP file.
- [ ] **Step 3:** Fix failures by changing `bootstrap.sql` only (missing grants, function signatures, column names). Re-run `reset.sh` + `test.sh` after each change.
- [ ] **Step 4:** Run `backend/db/reset.sh && backend/db/test.sh`. Expected: `All tests successful.`, 44 files.
- [ ] **Step 5:** Commit `test(db): run the pgTAP suite on self-hosted PostgreSQL`.

### Task 3: CI job for the self-hosted database

**Files:**
- Modify: `.github/workflows/ci.yml` — add job `db-selfhost`.

- [ ] **Step 1:** Add job `db-selfhost` (`runs-on: ubuntu-latest`, `paths` not filtered — it is fast): checkout; install `sqlx-cli` (`cargo install sqlx-cli --version ^0.8 --no-default-features --features postgres,rustls` with `actions/cache` on `~/.cargo`); `docker compose -f backend/db/compose.yml up -d --build --wait`; `backend/db/reset.sh`; `backend/db/test.sh`.
- [ ] **Step 2:** Validate locally with `act` if installed; otherwise check YAML with `pnpm exec prettier --check .github/workflows/ci.yml`. Expected: no error. (First real run happens on the PR.)
- [ ] **Step 3:** Commit `ci: run migrations and pgTAP on self-hosted PostgreSQL`.

### Task 4: Pool and per-request transaction in Rust

**Files:**
- Modify: `backend/Cargo.toml` — add `sqlx = { version = "0.8", default-features = false, features = ["postgres", "runtime-tokio", "tls-rustls", "json", "uuid", "chrono", "macros"] }`; add `[features] db-tests = []`; add `[[test]] name = "db" path = "tests/db/main.rs" required-features = ["db-tests"]`.
- Create: `backend/src/db.rs`.
- Modify: `backend/src/lib.rs` (`pub mod db;`), `backend/src/config.rs`.
- Create: `backend/tests/db/main.rs`, `backend/tests/db/support.rs` (helpers: `test_db() -> Db` from `TEST_DATABASE_URL`, panics with a clear message naming `backend/db/reset.sh` when unset).

**Interfaces:**
- Produces:
  ```rust
  pub enum DbRole { Anon, Authenticated, ServiceRole }
  pub struct Db { pool: sqlx::PgPool }
  impl Db {
      pub async fn connect(cfg: &DbConfig) -> Result<Db, AppError>;          // also runs the RLS guard query
      pub async fn begin_as(&self, role: DbRole, claims: Option<&serde_json::Value>)
          -> Result<sqlx::Transaction<'static, sqlx::Postgres>, AppError>;
  }
  pub struct DbConfig { pub url: String, pub pool_size: u32, pub statement_timeout_ms: u64 }
  ```
- Config: `DATABASE_URL` (required when the data gateway is Postgres), `DB_POOL_SIZE` default `10`, `DB_STATEMENT_TIMEOUT_MS` default `10000`. `Config` gets `pub database: Option<DbConfig>`; its `Debug` redacts the URL password.

- [ ] **Step 1: Write failing tests** in `tests/db/main.rs` (module `tx`):
  - `authenticated_sees_own_uid`: `begin_as(Authenticated, {"sub": MEMBER_USER, "role": "authenticated"})` → `select auth.uid()::text` = `"5eed0000-0000-0000-0000-00000000f00c"`, `select current_user` = `"authenticated"`.
  - `anon_has_no_uid`: `begin_as(Anon, None)` → `auth.uid()` is `NULL`, `current_user` = `"anon"`.
  - `claims_do_not_leak_across_pooled_connections`: pool size 1; commit a tx as admin, then `begin_as(Anon, None)` → `auth.uid()` is `NULL` and `current_setting('request.jwt.claims', true)` is `''` or NULL.
  - `claims_are_bound_not_interpolated`: claims `{"sub": "x'); drop table public.members; --"}` → query runs, `public.members` still exists.
  - `refuses_role_that_bypasses_rls`: `Db::connect` with the `postgres` superuser URL returns `Err` with code `db_role_bypasses_rls`.
  - `statement_timeout_applies`: `DB_STATEMENT_TIMEOUT_MS=100`, `select pg_sleep(1)` → error.
- [ ] **Step 2:** Run `TEST_DATABASE_URL=postgres://certtracker_api:certtracker_api@127.0.0.1:54329/certtracker cargo test --features db-tests --test db tx` in `backend/`. Expected: FAIL (no `db` module).
- [ ] **Step 3: Implement `backend/src/db.rs`.** `connect`: `PgPoolOptions::new().max_connections(pool_size)`, then `select rolsuper or rolbypassrls from pg_roles where rolname = current_user` → `true` ⇒ `AppError::internal("db_role_bypasses_rls", …)`. `begin_as` runs, in order:
  ```sql
  set local role <anon|authenticated|service_role>;           -- from the enum, never from input
  select set_config('request.jwt.claims', $1, true);           -- $1 = claims JSON text, or '' when None
  select set_config('statement_timeout', $2, true);            -- $2 = ms as text
  ```
  Errors map to `AppError::internal` with code only (no SQL text, no claims) in `source_detail`.
- [ ] **Step 4:** Run the tests again. Expected: 6 passed. Also `cargo test` (no feature) still passes and `cargo clippy --all-targets --features db-tests -- -D warnings` is clean.
- [ ] **Step 5:** Commit `feat(backend): per-request PostgreSQL transaction with role and JWT claims`.

### Task 5: Local JWT verification with JWKS

**Files:**
- Modify: `backend/Cargo.toml` — add `jsonwebtoken = "9"`.
- Create: `backend/src/auth/mod.rs`, `backend/src/auth/jwt.rs`; `pub mod auth;` in `lib.rs`.
- Modify: `backend/src/config.rs` — `JWT_JWKS_URL` (required with Postgres gateway), `JWT_AUDIENCE` default `authenticated`, `JWT_ISSUER` optional.
- Test: unit tests in `jwt.rs` (no DB, no network: a test JWKS served from memory).

**Interfaces:**
- Produces:
  ```rust
  pub struct VerifiedClaims { pub sub: uuid::Uuid, pub role: String, pub raw: serde_json::Value }
  pub struct JwksVerifier { /* http client, url, cached keys by kid, audience, issuer */ }
  impl JwksVerifier {
      pub fn new(cfg: &JwtConfig, http: reqwest::Client) -> Self;
      pub fn with_static_keys(keys: jsonwebtoken::jwk::JwkSet, cfg: &JwtConfig) -> Self; // tests
      pub async fn verify(&self, token: &str) -> Option<VerifiedClaims>;
  }
  ```
  `verify` returns `None` for every invalid token (no error detail leaves the function).

- [ ] **Step 1: Write failing unit tests** (generate an ES256 key pair in-test; sign with `jsonwebtoken::encode`):
  - `accepts_valid_es256` → `Some`, `sub` and `role == "authenticated"`, `raw` equals the signed claims.
  - `rejects_expired` (exp = now − 60 s, default leeway 0 configured explicitly), `rejects_wrong_audience`, `rejects_unknown_kid` (after one refresh attempt), `rejects_alg_none`, `rejects_hs256_signed_with_public_key_bytes`, `rejects_missing_sub`, `rejects_non_uuid_sub` → all `None`.
  - `refreshes_keys_once_on_unknown_kid` — counter on the fetch closure equals 1 after two lookups of the same unknown kid within 60 s.
- [ ] **Step 2:** Run `cargo test auth::jwt`. Expected: FAIL.
- [ ] **Step 3:** Implement. Allowed algorithms: `ES256`, `RS256` only, chosen from the JWK, never from the token header alone. Cache keys in `tokio::sync::RwLock<HashMap<String, DecodingKey>>`; on unknown `kid`, refetch at most once per 60 s.
- [ ] **Step 4:** Run `cargo test auth::jwt`. Expected: 9 passed.
- [ ] **Step 5:** Commit `feat(backend): verify session JWTs locally against JWKS`.

### Task 6: Split the gateway seam: user context and storage trait

**Files:**
- Modify: `backend/src/clients/supabase.rs` — trait renamed `DataGateway` (file stays for now); user-scoped methods take `user: &CurrentUser` instead of `jwt: &str`; `create_signed_storage_url` moves to a new trait.
- Create: `backend/src/clients/storage.rs` — `pub trait StorageGateway: Send + Sync { async fn signed_url(&self, user: &CurrentUser, bucket: &str, path: &str, expires_in_secs: u32) -> Result<String, AppError>; }` with the existing Supabase implementation moved here unchanged.
- Modify: `backend/src/domain/models.rs` — `CurrentUser` gains `pub claims: serde_json::Value` (verified claims); keep `access_token` (storage still needs it until phase 4).
- Modify: `backend/src/state.rs` — `AppState { data: Arc<dyn DataGateway>, storage: Arc<dyn StorageGateway>, … }`.
- Modify: `backend/src/routes/*.rs`, `backend/src/middleware/auth.rs`, `backend/tests/integration_api.rs` (FakeSupabase implements both traits).

**Interfaces:**
- Consumes: `VerifiedClaims` (Task 5).
- Produces: `DataGateway` with the same method set as today's `SupabaseGateway` (`authenticate_user`, `list_records`, `list_member_careers`, `list_learning_items`, `list_certificates`, `list_courses`, `load_import_lookups`, `create_import_batch`, `insert_import_rows`, `cleanup_import_batch`, `get_member_code`, `get_evidence_ref`, `get_skill_evidence`, `claim_ai_call`, `finish_ai_call`, `load_notification_snapshot`, `claim_notification`, `mark_notification_sent`, `mark_notification_failed`), user-scoped ones taking `&CurrentUser`; `StorageGateway::signed_url`.

- [ ] **Step 1:** Make the refactor (no behaviour change).
- [ ] **Step 2:** Run `cargo fmt && cargo clippy --all-targets -- -D warnings && cargo test`. Expected: same counts as before the task (45 unit + 15 integration + any added), all pass.
- [ ] **Step 3:** Commit `refactor(backend): pass the verified user to the data gateway and split storage`.

### Task 7: `PgGateway` — authentication and reads

**Files:**
- Create: `backend/src/clients/postgres.rs` — `pub struct PgGateway { db: Db, jwt: JwksVerifier }` implementing `DataGateway` read methods.
- Modify: `backend/src/clients/mod.rs`.
- Test: `backend/tests/db/main.rs` (module `reads`), with tokens signed by a test key (`support.rs`: `sign_for(user_id) -> String`, `test_gateway() -> PgGateway` using `JwksVerifier::with_static_keys`).

**Interfaces:**
- Consumes: `Db::begin_as` (Task 4), `JwksVerifier::verify` (Task 5), `DataGateway` (Task 6).
- Produces: `PgGateway::new(db: Db, jwt: JwksVerifier) -> PgGateway`.

- [ ] **Step 1: Write failing tests** (seed ids: admin `…f00a`, manager `…f00b` scoped to Team Cloud `…a001`, member `…f00c`):
  - `authenticate_user_returns_role_and_member`: member token → `CurrentUser { role: Member, member_id: Some(..) }`; admin → `Admin`; garbage token → `None`.
  - `records_role_matrix`: `list_records` row counts — admin = all seeded records; manager = only members of Team Cloud (assert every row's team is `…a001`); member = only own `member_id`.
  - `member_cannot_read_other_member_code`: member asking `get_member_code` for another member → `None`.
  - `evidence_ref_respects_rls`: member asking `get_evidence_ref` for another member's record → `None`.
  - `lists_match_postgrest_shape`: `list_certificates`, `list_courses`, `list_learning_items`, `list_member_careers`, `load_import_lookups` as admin return the same counts as `select count(*)` run as `postgres` on the underlying tables/views (each listed in the method's current PostgREST `select`).
- [ ] **Step 2:** Run `cargo test --features db-tests --test db reads`. Expected: FAIL.
- [ ] **Step 3:** Implement each method as one `begin_as(Authenticated, Some(&user.claims))` transaction with a `sqlx::query_as` whose column list mirrors the PostgREST `select` string of the same method in `clients/supabase.rs` (same table/view, same filters, same order). `authenticate_user(token)`: `verify` → `begin_as(Authenticated, claims)` → `select role, member_id from public.profiles where user_id = $1` → missing profile defaults exactly like the current implementation. Keep the 20 000-row cap and the "truncated" error.
- [ ] **Step 4:** Run the tests. Expected: all `reads` tests pass; `cargo test` (no feature) unchanged.
- [ ] **Step 5:** Commit `feat(backend): read data from PostgreSQL under the user's RLS`.

### Task 8: `PgGateway` — writes, RPCs and service-role paths

**Files:**
- Modify: `backend/src/clients/postgres.rs`.
- Test: `backend/tests/db/main.rs` (module `writes`).

**Interfaces:**
- Consumes: Task 7.
- Produces: the remaining `DataGateway` methods on `PgGateway`.

- [ ] **Step 1: Write failing tests:**
  - `import_batch_round_trip`: admin `create_import_batch` → `insert_import_rows` (3 rows) → rows visible to admin; `cleanup_import_batch` → batch status `discarded` (same as today).
  - `member_cannot_create_import_batch`: member → `Err` mapped to the same `AppError` code the PostgREST path returns for an RLS denial.
  - `ai_claim_and_finish`: with the feature enabled in `ai_feature_flags`, `claim_ai_call` returns a usage id and writes one `ai_usage` row; `finish_ai_call` updates it; with the feature disabled the claim result is `Disabled`.
  - `cron_snapshot_and_claim_use_service_role`: `load_notification_snapshot` returns all members regardless of RLS; `claim_notification` twice with the same idempotency key → second is `AlreadyClaimed`; `mark_notification_sent` updates the log row.
  - `service_role_not_reachable_from_user_path`: a test-only check that no user-scoped method calls `begin_as(ServiceRole, …)` — implement as a grep-style unit test over `postgres.rs` source (`include_str!`) asserting `ServiceRole` appears only inside the five cron/AI methods.
- [ ] **Step 2:** Run `cargo test --features db-tests --test db writes`. Expected: FAIL.
- [ ] **Step 3:** Implement. RPCs become `select public.<fn>($1, …)` with the same argument names as today's `rpc_post` bodies. Cron and AI usage methods use `begin_as(ServiceRole, None)`; all others `Authenticated`. Inserts batch with `UNNEST` or `QueryBuilder::push_values` in chunks of the current chunk size.
- [ ] **Step 4:** Run the tests. Expected: all `writes` tests pass.
- [ ] **Step 5:** Commit `feat(backend): write data and run cron/AI RPCs on PostgreSQL`.

### Task 9: Wire it in, drop PostgREST data access, routes against a real database

**Files:**
- Modify: `backend/src/state.rs` / `backend/src/main.rs` — build `PgGateway` from `DATABASE_URL` + `JWT_JWKS_URL`; refuse to start without them.
- Delete: the `DataGateway` implementation for Supabase in `backend/src/clients/supabase.rs` (keep the file only if anything else remains; otherwise delete it). Keep the storage implementation from Task 6.
- Modify: `backend/src/config.rs` — `NEXT_PUBLIC_SUPABASE_URL`/`ANON_KEY` become optional, used only by the storage gateway; `SUPABASE_SERVICE_ROLE_KEY` removed.
- Modify: `backend/README.md` — new env vars (`DATABASE_URL`, `DB_POOL_SIZE`, `DB_STATEMENT_TIMEOUT_MS`, `JWT_JWKS_URL`, `JWT_AUDIENCE`, `JWT_ISSUER`), local setup via `backend/db/`, and the sentence "Not deployed until phase 5 (decision #83)".
- Create: `backend/tests/db/routes.rs` (module of the `db` test target).
- Modify: `.github/workflows/ci.yml` job `db-selfhost` — after `test.sh`: `cargo test --features db-tests --test db` in `backend/` with `TEST_DATABASE_URL` set.

- [ ] **Step 1: Write failing route tests** using `build_router(state)` with `PgGateway` and a fake `StorageGateway`:
  - `export_records_csv_as_member_contains_only_own_rows` (parse CSV, check member codes).
  - `export_catalogue_requires_admin` (member → 403 text "Only admins can export the catalogue.").
  - `import_parse_creates_batch_as_admin` (201 + `batchId` present in `import_batches`).
  - `record_evidence_of_other_member_is_404`.
  - `cron_expiry_alerts_dry_run_reads_snapshot` (GET with secret, `dryRun=1` → 200, no rows in the notification log).
- [ ] **Step 2:** Run `cargo test --features db-tests --test db routes`. Expected: FAIL.
- [ ] **Step 3:** Wire the state and remove the PostgREST data code.
- [ ] **Step 4:** Run, in `backend/`: `cargo fmt --check`, `cargo clippy --all-targets --features db-tests -- -D warnings`, `cargo test`, `backend/db/reset.sh && cargo test --features db-tests --test db`. Expected: all clean and passing.
- [ ] **Step 5:** Run `graphify update .` from the repo root.
- [ ] **Step 6:** Commit `feat(backend): serve the API from self-hosted PostgreSQL`.

---

## Done when (spec roadmap rows 1–2)

- `backend/db/reset.sh && backend/db/test.sh` → 44 pgTAP files green, no Supabase CLI involved.
- `cargo test --features db-tests --test db` green against the self-hosted image; `cargo test` green without a database.
- No PostgREST data call left in `backend/src`; nothing deployed.
