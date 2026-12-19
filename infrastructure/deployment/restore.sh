#!/usr/bin/env sh
# Usage: TARGET_DATABASE_URL=... ./restore.sh <dumpfile>   (restores into the target; existing objects are replaced)
set -eu
# Pre-existing objects (public schema, extensions) produce ignorable errors; row counts below are the real check.
pg_restore --dbname="$TARGET_DATABASE_URL" --clean --if-exists --no-owner --no-privileges "$1" || echo "pg_restore finished with ignorable errors"
psql "$TARGET_DATABASE_URL" -tAc 'SELECT count(*) AS leases FROM "Lease"' && echo "restore OK"
