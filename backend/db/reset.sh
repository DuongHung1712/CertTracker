#!/usr/bin/env bash
# Drop + recreate the local database, bootstrap, migrate, seed. Usage: reset.sh [--no-seed]
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$here"
root="$(cd "$here/../.." && pwd)"
compose="docker compose --project-directory . -f compose.yml"
api_pw="${DB_API_PASSWORD:-certtracker_api}"
owner_pw="${DB_OWNER_PASSWORD:-certtracker_owner}"
psql_pg() { MSYS_NO_PATHCONV=1 $compose exec -T db psql -U postgres -v ON_ERROR_STOP=1 "$@"; }

psql_pg -d postgres -c "drop database if exists certtracker with (force)" -c "create database certtracker"
psql_pg -d certtracker -v owner_password="$owner_pw" -v api_password="$api_pw" < "$here/bootstrap.sql"
psql_pg -d postgres -c "alter database certtracker owner to certtracker_owner"
psql_pg -d certtracker -c "alter schema public owner to certtracker_owner"

sqlx migrate run --source "$root/supabase/migrations" \
  --database-url "postgres://certtracker_owner:$owner_pw@127.0.0.1:54329/certtracker"

psql_pg -d certtracker -c "revoke all on public._sqlx_migrations from anon, authenticated, service_role"

if [ "${1:-}" != "--no-seed" ]; then
  psql_pg -d certtracker < "$root/supabase/seed.sql"
  psql_pg -d certtracker < "$here/fixtures.sql"
fi
