#!/usr/bin/env bash
# Run pgTAP (Supabase suite + self-hosted role tests) inside the db container. Needs reset.sh first.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$here"
root="$(cd "$here/../.." && pwd)"
compose="docker compose --project-directory . -f compose.yml"
dc() { MSYS_NO_PATHCONV=1 $compose "$@"; }

dc exec -T db rm -rf /tmp/pgtap
dc exec -T db mkdir -p /tmp/pgtap/supabase /tmp/pgtap/local
tar -C "$root/supabase/tests/database" -c . | dc exec -T db tar -x -C /tmp/pgtap/supabase
tar -C "$here/tests" -c . | dc exec -T db tar -x -C /tmp/pgtap/local
dc exec -T db sh -c 'pg_prove -U postgres -d certtracker /tmp/pgtap/local/*.sql /tmp/pgtap/supabase/*.sql'
