#!/usr/bin/env bash
# Runs the milestone 1 database acceptance checks against a local Supabase database.
#   supabase start && supabase db reset      # applies migrations + seed.sql
#   scripts/run-db-tests.sh
set -euo pipefail
DB_URL="${DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
cd "$(dirname "$0")/.."
LOG="$(mktemp)"
if psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/milestone1.sql >"$LOG" 2>&1; then STATUS=0; else STATUS=$?; fi
grep -E "ok - |FAIL|ERROR|==|PASSED" "$LOG" || true
echo "----"
echo "passed checks: $(grep -c 'ok - ' "$LOG")"
if [ "$STATUS" -ne 0 ]; then echo "FAILED (psql exit $STATUS); full log: $LOG"; exit "$STATUS"; fi
