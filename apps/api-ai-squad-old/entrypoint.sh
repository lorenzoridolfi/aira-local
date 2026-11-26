#!/bin/sh
set -eu
# Crew Engine: persistência é PostgreSQL/RDS (schema `crew`, default), via SQLAlchemy
# async. O schema é criado/versionado por Alembic FORA do boot do ASGI — rode
# `alembic upgrade head` como passo separado (init container / job de deploy) ANTES
# de o serviço subir; o entrypoint só sobe o servidor. O código vive em `src/`
# (src layout): rodar `src/main.py` põe /app/src no sys.path (equivalente ao
# `--app-dir src` da CLI do uvicorn); o WORKDIR continua /app, onde ficam os assets
# (crew_data/, data/, static/).
#
# ⚠ ESTE SCRIPT NÃO LÊ NENHUMA ENV — de propósito.
#
# TODA a config do serviço vive no AWS Secret Manager e em mais nenhum lugar; a única
# coisa que o container recebe de fora é o PONTEIRO para o secret
# (AWS_SECRET_ARN/AWS_SECRET_NAME), que não pode morar dentro dele. O secret é lido por
# `import config`, dentro do Python — e é aí que estava a armadilha deste arquivo:
# enquanto aqui havia `--host "${CREW_API_HOST}" --port "${CREW_API_PORT}"`, o shell
# precisava dessas envs antes de o Python existir. Com `set -eu`, a expansão de uma env
# indefinida aborta o container:
#
#   /app/entrypoint.sh: 27: CREW_API_HOST: parameter not set   (exit 2)
#
# Foi exatamente assim que o deploy da task definition rev 7 entrou em crash loop em
# 2026-07-25, com CREW_API_HOST=0.0.0.0 e CREW_API_PORT=5802 presentes no secret todo o
# tempo: a task definition não os declarava, e o secret é lido tarde demais para o
# shell. Qualquer `${...}` de env reintroduzido aqui traz o bug de volta — há um teste
# (`tests/test_entrypoint_env.py`) que falha se isso acontecer.
#
# ⚠ A PORTA É CONTRATO DE INFRA e o contrato agora vive no secret: a task definition do
# ECS mapeia `containerPort: 5802` e o target group do ALB (regra `/squad`, `/squad/*`)
# faz o health check `GET /health` nessa porta. `CREW_API_PORT` no secret PRECISA valer
# 5802 — divergir não produz erro nomeado, produz deploy preso em `IN_PROGRESS` até o
# ECS matar a task (foi o bug da rev 5). No dev local a porta é 5803 (o api-personas
# ocupa a 5802 na máquina do dev); `scripts/dev.mjs`/`scripts/start.mjs` fixam a porta
# na CLI do uvicorn e não passam por aqui.
#
# O fail-loud não se perdeu: mudou de lugar e melhorou. `config.py` agrega TODAS as envs
# faltantes e falha uma vez com a lista completa, em vez de o shell nomear uma por
# tentativa de deploy. O `set -eu` acima fica pelo `-e` (falha do exec aborta).
exec python /app/src/main.py
