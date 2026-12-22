#!/bin/sh
# Postgres 16 local pour les tests du serveur : bash tools/serveur/pg-local.sh [dossier] [port]
set -e
DIR=${1:-/tmp/liloword-pg}
PORT=${2:-55433}
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
if [ ! -f "$DIR/PG_VERSION" ]; then
  mkdir -p "$DIR"
  chown postgres "$DIR" 2>/dev/null || true
  su postgres -c "$BIN/initdb -D $DIR -A trust -U postgres" >/dev/null
fi
su postgres -c "$BIN/pg_ctl -D $DIR -o '-p $PORT -k /tmp' -l $DIR/log.txt start" >/dev/null || true
sleep 1
URL="postgres://postgres@127.0.0.1:$PORT/postgres"
psql "$URL" -q -c "drop schema if exists liloword cascade" -f "$(dirname "$0")/bootstrap.sql"
for f in $(dirname "$0")/../../supabase/migrations/*.sql; do psql "$URL" -q -v ON_ERROR_STOP=1 -f "$f"; done
echo "$URL"
