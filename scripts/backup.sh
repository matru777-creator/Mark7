#!/usr/bin/env bash
# Nightly backup of all three databases + inbox uploads. Cron: 30 2 * * * /opt/mark7/scripts/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DEST=${BACKUP_DIR:-/var/backups/mark7}/$(date +%F)
mkdir -p "$DEST"
docker compose exec -T inbox-db pg_dump -U postgres -Fc chatwoot_production > "$DEST/inbox.dump"
docker compose exec -T flows-db pg_dump -U postgres -Fc activepieces > "$DEST/flows.dump"
docker compose exec -T portal-db pg_dump -U postgres -Fc mark7_portal > "$DEST/portal.dump"
docker compose run --rm -v "$DEST:/backup" --entrypoint tar inbox -czf /backup/inbox-storage.tgz -C /app storage
find "$(dirname "$DEST")" -maxdepth 1 -type d -mtime +14 -exec rm -rf {} +
echo "Backup written to $DEST"
