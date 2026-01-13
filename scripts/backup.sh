#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="${PROJECT_ROOT:-$(cd "$SCRIPT_DIR/.." && pwd)}"
COMPOSE_FILE="${COMPOSE_FILE:-$PROJECT_ROOT/infrastructure/docker-compose.dev.yml}"
COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-acbim-crm}"
DB_SERVICE="${DB_SERVICE:-postgres}"
DB_USER="${DB_USER:-postgres}"
DB_NAME="${DB_NAME:-acbim_crm}"
BACKUP_DIR="${BACKUP_DIR:-$PROJECT_ROOT/backups}"

if [ ! -f "$COMPOSE_FILE" ]; then
  echo "COMPOSE_FILE not found: $COMPOSE_FILE"
  exit 1
fi

mkdir -p "$BACKUP_DIR"
TIMESTAMP="$(date +"%Y%m%d-%H%M%S")"
OUT_FILE="$BACKUP_DIR/backup-$TIMESTAMP.dump"

docker compose -f "$COMPOSE_FILE" -p "$COMPOSE_PROJECT_NAME" exec -T "$DB_SERVICE" \
  pg_dump -U "$DB_USER" -d "$DB_NAME" -F c > "$OUT_FILE"

echo "Backup saved: $OUT_FILE"
