#!/usr/bin/env bash
# Local check of the owner-only RLS migration against a throwaway Postgres.
# Never point this at the real database. Uses the standard libpq env vars:
#   PGHOST=localhost PGPORT=5432 PGUSER=postgres scripts/rls-test/run.sh
# It creates a scratch database, stubs Supabase's auth schema, loads today's
# policies (the rollback file), probes access as owner / old login /
# stranger / anon / service, applies the migration, probes again, rolls back.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; root="$here/../.."
db="rls_test_$$"
psql -d postgres -q -c "create database $db"
trap 'psql -d postgres -q -c "drop database if exists $db"' EXIT
P() { psql -d "$db" -q -v ON_ERROR_STOP=1 "$@"; }
P -f "$here/setup.sql"
P -f "$root/supabase/rollback/20261224_rls_owner_only_down.sql" 2>/dev/null
echo "== before"; P -f "$here/checks.sql"
P -f "$root/supabase/migrations/20261224_rls_owner_only.sql" 2>/dev/null
echo "== after";  P -f "$here/checks.sql"
P -f "$root/supabase/rollback/20261224_rls_owner_only_down.sql" 2>/dev/null
echo "== rolled back"; P -f "$here/checks.sql"
