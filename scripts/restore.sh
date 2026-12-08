#!/usr/bin/env bash
# Disaster recovery: rebuild the database from the offsite copy. Usage: scripts/restore.sh [env-file] [project]
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
ENV_FILE=${1:-.env}; PROJECT=${2:-guardedparts}
dc() { docker compose -p "$PROJECT" --env-file "$ENV_FILE" "$@"; }

echo "Stopping the application..."
dc stop web api worker db
# Keep the damaged data for investigation before replacing it.
docker run --rm -v "${PROJECT}_dbdata:/from:ro" -v "${PROJECT}_dbdata_before_restore:/to" postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7 sh -c 'rm -rf /to/* && cp -a /from/. /to/'
dc rm -f db
docker volume rm "${PROJECT}_dbdata" >/dev/null
dc create db >/dev/null
echo "Rebuilding the database from the offsite copy..."
dc up -d offsite
dc run --rm --no-deps -T --user root --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER \
  -v "${PROJECT}_dbdata:/restore" worker sh -c 'node dist/restore.js /restore && chown -R postgres:postgres /restore && chmod 700 /restore'
dc up -d
echo "Done. Verify with the Check integrity button and a stock count."
