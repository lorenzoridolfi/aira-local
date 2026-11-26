#!/usr/bin/env bash
set -euo pipefail

create_db_if_missing() {
  local db="$1"
  echo "==> ensuring database '$db' exists"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "postgres" -t -c "SELECT 1 FROM pg_database WHERE datname = '$db'" | grep -q 1 || psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "postgres" -c "CREATE DATABASE \"$db\""
}

create_db_if_missing "aira_app"
create_db_if_missing "aira_ai_squad"
create_db_if_missing "aira_ai_squad_test"