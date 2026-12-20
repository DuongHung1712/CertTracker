# Self-hosted database (local dev)

Plain `postgres:17` + pgTAP that runs the `supabase/migrations/` unchanged, via `bootstrap.sql` (a shim for Supabase's `auth`, `storage`, roles). Never run `bootstrap.sql` against Supabase.

```bash
docker compose -f backend/db/compose.yml up -d --build   # db on 127.0.0.1:54329
backend/db/reset.sh              # drop, bootstrap, migrate, seed (--no-seed to skip seed)
```

Needs `sqlx-cli` on the host (`cargo install sqlx-cli --version '^0.8' --no-default-features --features postgres,rustls`).

URLs (local-dev passwords, override with `DB_API_PASSWORD` / `DB_OWNER_PASSWORD`):
- API: `postgres://certtracker_api:certtracker_api@127.0.0.1:54329/certtracker`
- Owner: `postgres://certtracker_owner:certtracker_owner@127.0.0.1:54329/certtracker`

pgTAP: `docker compose -f backend/db/compose.yml exec db pg_prove` (or backend/db/test.sh).
