#!/usr/bin/env bash
# Release procedure: verified backup, build, deploy, health check, automatic rollback.
# Usage: scripts/deploy.sh [env-file] [project]
set -euo pipefail
cd "$(dirname "$0")/.."
ENV_FILE=${1:-.env}; PROJECT=${2:-guardedparts}
dc() { docker compose -p "$PROJECT" --env-file "$ENV_FILE" "$@"; }
psql_q() { dc exec -T db psql -U postgres -d guardedparts -tAc "$1" | tr -d '\r'; }

if [ -n "$(dc ps -q db)" ]; then
  echo "1/4 Taking a backup and testing that it restores..."
  psql_q "INSERT INTO \"BackupRun\"(type, \"requestedBy\") VALUES ('full','deploy'), ('restore-test','deploy')" >/dev/null
  for _ in $(seq 60); do
    pending=$(psql_q "SELECT count(*) FROM \"BackupRun\" WHERE \"requestedBy\"='deploy' AND status IN ('queued','running')")
    [ "$pending" = 0 ] && break; sleep 2
  done
  bad=$(psql_q "SELECT count(*) FROM (SELECT status FROM \"BackupRun\" WHERE \"requestedBy\"='deploy' ORDER BY id DESC LIMIT 2) t WHERE status <> 'ok'")
  [ "$bad" = 0 ] || { echo "Backup not verified. Deployment stopped."; exit 1; }
fi

echo "2/4 Keeping the current images for rollback..."
for s in api worker web migrate; do docker tag "guardedparts-$s:latest" "guardedparts-$s:previous" 2>/dev/null || true; done
echo "3/4 Building and deploying..."
dc build
dc up -d
echo "4/4 Health check..."
port=$(grep '^HTTPS_PORT=' "$ENV_FILE" | cut -d= -f2)
for _ in $(seq 30); do
  curl -fsS --cacert certs/ca.crt --ssl-no-revoke "https://localhost:$port/api/health" >/dev/null 2>&1 && { echo " healthy. Deployed."; exit 0; }
  sleep 2
done
echo "Health check failed."
exec scripts/rollback.sh "$ENV_FILE" "$PROJECT"
