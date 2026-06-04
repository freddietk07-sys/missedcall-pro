#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB="$ROOT/data/missed-call-recovery.sqlite"
BACKUP_DIR="$ROOT/backups"
STAMP="$(date +%Y%m%d-%H%M%S)"

mkdir -p "$BACKUP_DIR"

if [ ! -f "$DB" ]; then
  echo "No database found at $DB"
  exit 1
fi

sqlite3 "$DB" ".backup '$BACKUP_DIR/missed-call-recovery-$STAMP.sqlite'"
echo "$BACKUP_DIR/missed-call-recovery-$STAMP.sqlite"
