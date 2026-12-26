#!/usr/bin/env bash
# Server-side database setup: create (if missing), bootstrap, migrate. Never drops data, never seeds.
# Runs in the `migrate` image (backend/Dockerfile). Safe to run on every deploy.
# Env: PGHOST, PGPORT (default 5432), POSTGRES_PASSWORD (superuser `postgres`),
#      DB_OWNER_PASSWORD, DB_API_PASSWORD, MIGRATIONS_DIR (default /app/migrations).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
db=certtracker # bootstrap.sql grants on this name
port="${PGPORT:-5432}"
migrations="${MIGRATIONS_DIR:-/app/migrations}"

for name in POSTGRES_PASSWORD DB_OWNER_PASSWORD DB_API_PASSWORD; do
  value="${!name:-}"
  # Used inside connection URLs; only URL-safe characters (e.g. `openssl rand -hex 24`).
  if [[ ! "$value" =~ ^[A-Za-z0-9._~-]{16,}$ ]]; then
    echo "migrate: $name must be at least 16 URL-safe characters [A-Za-z0-9._~-]" >&2
    exit 1
  fi
done

export PGUSER=postgres PGPASSWORD="$POSTGRES_PASSWORD" PGPORT="$port"
psql_su() { psql -v ON_ERROR_STOP=1 -q "$@"; }

psql_su -d postgres <<SQL
select 'create database $db' where not exists (select from pg_database where datname = '$db') \gexec
SQL
psql_su -d "$db" -v owner_password="$DB_OWNER_PASSWORD" -v api_password="$DB_API_PASSWORD" < "$here/bootstrap.sql"
# bootstrap.sql only sets passwords when it creates the roles; keep them in step with the env.
psql_su -d "$db" -v owner_password="$DB_OWNER_PASSWORD" -v api_password="$DB_API_PASSWORD" <<'SQL'
alter role certtracker_owner password :'owner_password';
alter role certtracker_api password :'api_password';
SQL
psql_su -d postgres -c "alter database $db owner to certtracker_owner"
psql_su -d "$db" -c "alter schema public owner to certtracker_owner"

sqlx migrate run --source "$migrations" \
  --database-url "postgres://certtracker_owner:$DB_OWNER_PASSWORD@$PGHOST:$port/$db"

psql_su -d "$db" -c "revoke all on public._sqlx_migrations from anon, authenticated, service_role"
echo "migrate: done"
