#!/bin/sh
# Aplica as migrations Alembic do Crew Engine (schema `crew` por default) FORA do boot
# do ASGI. Este é o passo que o JOB DE DEPLOY / CI (ou o operador) roda ANTES de o
# serviço subir — o `entrypoint.sh` só sobe o uvicorn e a IMAGEM NÃO roda alembic.
# Por isso o script vive em `scripts/` (excluído da imagem via .dockerignore): é
# tooling de deploy/dev, executado a partir do checkout, não de dentro do container.
#
# A DATABASE_URL vem do AWS Secret Manager (AWS_SECRET_ARN) — a MESMA fonte do app;
# falha alto se não resolver, sem ecoar a credencial. O schema alvo é `crew` por
# default, overridável por CREW_DB_SCHEMA (o `crew.alembic_version` fica isolado do
# `ai_squad` do api-ai-squad-legacy, que coexiste no mesmo RDS).
#
# Uso (da raiz do app ou de qualquer lugar):
#   scripts/migrate.sh                 # alembic upgrade head (default)
#   scripts/migrate.sh current         # inspeciona a revisão aplicada
#   scripts/migrate.sh downgrade base  # reverte
set -e

# Raiz do app (onde vivem alembic.ini + alembic/), independente do cwd de chamada.
APP_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$APP_ROOT"

# Prefere o alembic da venv local (dev/checkout); cai no alembic do PATH (CI que
# instalou as deps globalmente). Sem nenhum dos dois, aborta com instrução.
#
# Os DOIS layouts de venv entram aqui: `bin/` no Linux/macOS e `Scripts/*.exe` no
# Windows (Git Bash / WSL sobre um checkout Windows). Só o `bin/` era testado, então no
# Windows o script caía no `command -v alembic` — que não acha nada, porque a venv não
# está ativada — e abortava com "alembic não encontrado" mesmo com a venv pronta ao lado.
# Quem quiser evitar o shell: `pnpm --filter api-ai-squad-old migrate` (scripts/migrate.mjs).
if [ -x ".venv/bin/alembic" ]; then
  ALEMBIC=".venv/bin/alembic"
elif [ -x ".venv/Scripts/alembic.exe" ]; then
  ALEMBIC=".venv/Scripts/alembic.exe"
elif command -v alembic >/dev/null 2>&1; then
  ALEMBIC="alembic"
else
  echo "migrate.sh: alembic não encontrado. Crie a venv (\`node scripts/setup.mjs\` ou" >&2
  echo "  \`python3.13 -m venv .venv && .venv/bin/pip install -r requirements.txt\`)" >&2
  echo "  ou instale as deps no runner de CI." >&2
  exit 1
fi

# Default: upgrade head. Args extras passam direto pro alembic (current, downgrade, ...).
if [ "$#" -eq 0 ]; then
  set -- upgrade head
fi

echo "migrate.sh: $ALEMBIC $* (cwd=$APP_ROOT)"
exec "$ALEMBIC" "$@"
