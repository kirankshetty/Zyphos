#!/usr/bin/env bash
# Copy the Replit Postgres database into a new Postgres (Neon or Supabase).
#
# Usage:  bash script/migrate-db.sh [env-file]        (default: .env.migrate)
#
# The env file (gitignored by the `.env.*` rule) must define:
#   SOURCE_DATABASE_URL=postgresql://...     # Replit database (the one with your live data)
#   TARGET_DATABASE_URL=postgresql://...     # new database; use the DIRECT (non-pooled) URL
#
# What it does:
#   1. Checks both connections and that the target has no tables yet.
#   2. pg_dump of the source (schema + data, no owners/grants). Login sessions
#      (`session` table) are copied as structure only: everyone logs in again.
#   3. pg_restore into the target in ONE transaction: any error rolls back
#      everything, so the target is never left half-filled.
#   4. Compares exact row counts for every table, source vs target.
#
# Source not reachable from here (e.g. Replit's dev database, host "helium")?
# Make the dump and a row-count list inside Replit's Shell instead, then set
#   SOURCE_DUMP_FILE=backups/<file>.dump       # made with the same pg_dump options as below
#   SOURCE_COUNTS_FILE=backups/<file>.txt      # lines of "table|rowcount"
# in the env file. SOURCE_DATABASE_URL is then not used.
#
# Passwords are never printed. The dump file is written to backups/ (gitignored).

set -euo pipefail

ENV_FILE="${1:-.env.migrate}"
[[ -f "$ENV_FILE" ]] || { echo "Missing $ENV_FILE (see header of this script)"; exit 1; }
set -a; source "$ENV_FILE"; set +a
FILE_MODE=0
if [[ -n "${SOURCE_DUMP_FILE:-}" ]]; then
  FILE_MODE=1
  [[ -f "$SOURCE_DUMP_FILE" ]] || { echo "SOURCE_DUMP_FILE not found: $SOURCE_DUMP_FILE"; exit 1; }
  [[ -f "${SOURCE_COUNTS_FILE:-}" ]] || { echo "SOURCE_COUNTS_FILE not found: ${SOURCE_COUNTS_FILE:-<unset>}"; exit 1; }
else
  : "${SOURCE_DATABASE_URL:?SOURCE_DATABASE_URL not set in $ENV_FILE}"
fi
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL not set in $ENV_FILE}"

# Homebrew installs postgresql@17 "keg-only" (not on PATH); use it if present.
for d in /opt/homebrew/opt/postgresql@17/bin /usr/local/opt/postgresql@17/bin; do
  [[ -d "$d" ]] && PATH="$d:$PATH"
done

for tool in pg_dump pg_restore psql; do
  command -v "$tool" >/dev/null || { echo "$tool not found. Install with: brew install postgresql@17 && brew link --force postgresql@17"; exit 1; }
done

q() { psql "$1" -X -At -v ON_ERROR_STOP=1 -c "$2"; }

echo "== Connections"
echo "client tools: $(pg_dump --version)"
if [[ $FILE_MODE == 1 ]]; then
  echo "source: dump file $SOURCE_DUMP_FILE"
else
  echo "source server: $(q "$SOURCE_DATABASE_URL" 'show server_version')"
fi
echo "target server: $(q "$TARGET_DATABASE_URL" 'show server_version')"

TABLES_SQL="select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1"
existing=$(q "$TARGET_DATABASE_URL" "select count(*) from information_schema.tables where table_schema='public'")
if [[ "$existing" != "0" && "${FORCE:-0}" != "1" ]]; then
  echo "Target already has $existing tables in schema public. Use an empty database (or FORCE=1 to try anyway)."
  exit 1
fi

if [[ $FILE_MODE == 1 ]]; then
  DUMP="$SOURCE_DUMP_FILE"
  pg_restore --list "$DUMP" >/dev/null || { echo "Not a valid pg_dump custom-format file: $DUMP"; exit 1; }
else
  mkdir -p backups
  DUMP="backups/replit-$(date +%Y%m%d-%H%M%S).dump"
  echo "== Dumping source to $DUMP"
  pg_dump "$SOURCE_DATABASE_URL" --format=custom --no-owner --no-acl \
    --exclude-table-data=session --file="$DUMP"
fi
ls -lh "$DUMP" | awk '{print "dump size:", $5}'

echo "== Restoring into target (single transaction)"
pg_restore --dbname="$TARGET_DATABASE_URL" --no-owner --no-acl \
  --single-transaction --exit-on-error "$DUMP"

echo "== Verifying row counts"
mismatches=0
printf "%-45s %12s %12s\n" TABLE SOURCE TARGET
if [[ $FILE_MODE == 1 ]]; then
  source_tables() { cut -d'|' -f1 "$SOURCE_COUNTS_FILE" | tr -d '\r' | sort; }
  source_count() { awk -F'|' -v t="$1" '$1==t {gsub(/\r/,"",$2); print $2}' "$SOURCE_COUNTS_FILE"; }
else
  source_tables() { q "$SOURCE_DATABASE_URL" "$TABLES_SQL"; }
  source_count() { q "$SOURCE_DATABASE_URL" "select count(*) from public.\"$1\""; }
fi
while IFS= read -r t; do
  [[ -z "$t" ]] && continue
  s=$(source_count "$t")
  d=$(q "$TARGET_DATABASE_URL" "select count(*) from public.\"$t\"" 2>/dev/null || echo MISSING)
  flag=""
  if [[ "$s" != "$d" ]]; then
    if [[ "$t" == "session" ]]; then flag="(expected: sessions not copied)"; else flag="<-- MISMATCH"; mismatches=$((mismatches+1)); fi
  fi
  printf "%-45s %12s %12s %s\n" "$t" "$s" "$d" "$flag"
done < <(source_tables)

if [[ $mismatches -gt 0 ]]; then
  echo "FAILED: $mismatches table(s) differ. Rows may have been written to the source during the copy; stop the Replit app and re-run against a fresh empty target."
  exit 1
fi
echo "OK: all tables match. Dump kept at $DUMP"
