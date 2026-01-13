#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: restore.sh /path/to/backup.dump"
  exit 1
fi

DUMP_FILE="$1"

if [ ! -f "$DUMP_FILE" ]; then
  echo "Backup file not found: $DUMP_FILE"
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="${PROJECT_ROOT:-$(cd "$SCRIPT_DIR/.." && pwd)}"
COMPOSE_FILE="${COMPOSE_FILE:-$PROJECT_ROOT/infrastructure/docker-compose.dev.yml}"
COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-acbim-crm}"
DB_SERVICE="${DB_SERVICE:-postgres}"
DB_USER="${DB_USER:-postgres}"
DB_NAME="${DB_NAME:-acbim_crm}"

if [ ! -f "$COMPOSE_FILE" ]; then
  echo "COMPOSE_FILE not found: $COMPOSE_FILE"
  exit 1
fi

docker compose -f "$COMPOSE_FILE" -p "$COMPOSE_PROJECT_NAME" exec -T "$DB_SERVICE" \
  dropdb -U "$DB_USER" "$DB_NAME" || true

docker compose -f "$COMPOSE_FILE" -p "$COMPOSE_PROJECT_NAME" exec -T "$DB_SERVICE" \
  createdb -U "$DB_USER" "$DB_NAME"

cat "$DUMP_FILE" | docker compose -f "$COMPOSE_FILE" -p "$COMPOSE_PROJECT_NAME" exec -T "$DB_SERVICE" \
  pg_restore -U "$DB_USER" -d "$DB_NAME" --clean --if-exists --no-owner --no-privileges

echo "Restore complete: $DUMP_FILE"
