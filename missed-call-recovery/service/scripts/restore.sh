#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "Usage: $0 /path/to/backup.sqlite"
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB="$ROOT/data/missed-call-recovery.sqlite"
BACKUP="$1"

if [ ! -f "$BACKUP" ]; then
  echo "Backup not found: $BACKUP"
  exit 1
fi

mkdir -p "$ROOT/data"
cp "$DB" "$DB.before-restore" 2>/dev/null || true
cp "$BACKUP" "$DB"
echo "Restored $BACKUP to $DB"
