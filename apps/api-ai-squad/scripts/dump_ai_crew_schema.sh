#!/usr/bin/env bash
# Gera tests/fixtures/ai_crew_schema.sql a partir do banco apontado por DATABASE_URL
# (lida do .env da RAIZ do monorepo). Somente leitura: roda apenas pg_dump --schema-only.
#
# Pós-processamento (único, feito aqui e nunca à mão):
#   - remove as linhas `\restrict <chave>` / `\unrestrict <chave>` que o pg_dump 18 emite.
#     São meta-comandos do psql com chave aleatória: tornariam o arquivo não determinístico
#     e impossível de executar fora do psql (ex.: asyncpg nos testes de integração).
#
# pg_dump: roda dentro do container PG_CONTAINER (padrão aira-postgres) quando ele está
# de pé — mesma versão do servidor, sem risco de pg_dump mais antigo que o PG 18. Sem o
# container, cai no pg_dump local (que precisa ser >= versão do servidor).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
REPO_ROOT="$(cd "${APP_DIR}/../.." && pwd)"
ENV_FILE="${REPO_ROOT}/.env"
OUT_FILE="${APP_DIR}/tests/fixtures/ai_crew_schema.sql"
PG_CONTAINER="${PG_CONTAINER:-aira-postgres}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "error: ${ENV_FILE} not found" >&2
  exit 1
fi

DATABASE_URL="$(grep -E '^DATABASE_URL=' "${ENV_FILE}" | tail -1 | cut -d= -f2- | tr -d '"'"'" || true)"
if [[ -z "${DATABASE_URL}" ]]; then
  echo "error: DATABASE_URL missing in ${ENV_FILE}" >&2
  exit 1
fi

# Host do DATABASE_URL: só aceita banco local (a réplica). Nunca o RDS compartilhado.
DB_HOST="$(sed -E 's#^[a-z+]+://([^@]*@)?([^:/?]+).*#\2#' <<<"${DATABASE_URL}")"
case "${DB_HOST}" in
  localhost|127.0.0.1|host.docker.internal) ;;
  *)
    echo "error: DATABASE_URL host '${DB_HOST}' is not local; refusing to dump" >&2
    exit 1
    ;;
esac

PG_DUMP_ARGS=(--schema-only --schema=ai_crew --no-owner --no-privileges)

if docker inspect -f '{{.State.Running}}' "${PG_CONTAINER}" 2>/dev/null | grep -q true; then
  # Dentro do container, localhost é o próprio servidor Postgres.
  CONTAINER_URL="$(sed -E 's#@(host\.docker\.internal|127\.0\.0\.1)([:/])#@localhost\2#' <<<"${DATABASE_URL}")"
  RUN=(docker exec "${PG_CONTAINER}" pg_dump "${CONTAINER_URL}")
elif command -v pg_dump >/dev/null 2>&1; then
  RUN=(pg_dump "${DATABASE_URL}")
else
  echo "error: neither container '${PG_CONTAINER}' nor a local pg_dump is available" >&2
  exit 1
fi

TMP_FILE="$(mktemp)"
trap 'rm -f "${TMP_FILE}"' EXIT

"${RUN[@]}" "${PG_DUMP_ARGS[@]}" >"${TMP_FILE}"
grep -vE '^\\(un)?restrict ' "${TMP_FILE}" >"${OUT_FILE}"

echo "wrote ${OUT_FILE} ($(grep -c '^CREATE TABLE' "${OUT_FILE}") tables)"
