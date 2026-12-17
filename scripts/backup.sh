#!/usr/bin/env bash
# Daily PostgreSQL backup with 14-day retention. Cron: 0 2 * * * /path/scripts/backup.sh
set -euo pipefail
DIR="${BACKUP_DIR:-./backups}"; mkdir -p "$DIR"
pg_dump "${DATABASE_URL:?DATABASE_URL required}" | gzip > "$DIR/app_db_$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
find "$DIR" -name 'app_db_*.sql.gz' -mtime +14 -delete
# Also sync $DIR and the uploads volume to off-site S3-compatible storage (e.g. rclone/aws s3 sync).
