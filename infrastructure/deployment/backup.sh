#!/usr/bin/env sh
# Usage: DATABASE_URL=... SCHEMA=propertysphere ./backup.sh [outfile]
set -eu
OUT="${1:-propertysphere-$(date -u +%Y%m%dT%H%M%SZ).dump}"
pg_dump "$DATABASE_URL" --schema="${SCHEMA:-public}" --format=custom --no-owner --no-privileges --file="$OUT"
echo "backup written: $OUT ($(wc -c < "$OUT") bytes)"
