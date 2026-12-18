#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR=/var/backups/taxi-max
RETENTION_DAYS=14

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

STAMP=$(date -u +%Y-%m-%d_%H%M%S)
sudo -u postgres pg_dump -Fc taxi_max > "$BACKUP_DIR/taxi_max_${STAMP}.dump"
chmod 600 "$BACKUP_DIR/taxi_max_${STAMP}.dump"

find "$BACKUP_DIR" -maxdepth 1 -name 'taxi_max_*.dump' -mtime +"$RETENTION_DAYS" -delete
