FROM python:3.13-alpine

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

# `python:3.13-slim` (Debian trixie) carregava perl/coreutils/util-linux/glibc/sqlite3
# com CVE sem correção publicada (fixedInVersion=NotAvailable) — rebuild/pin/apt upgrade
# não resolvem, só sair do Debian resolve. Alpine não tem esses pacotes. Investigado antes
# de trocar (DD-6b): psycopg2-binary, asyncpg e pydantic-core JÁ publicam wheel musllinux
# — pip install resolve 100% em binário, sem gcc/musl-dev/postgresql-dev, sem compilar
# nada. `apk upgrade` é obrigatório mesmo assim: o Alpine também dessincroniza sem ele
# (foi o que causou os CVEs do curl no frontend — ver .specs/features/inspector-cve-remediacao/).
RUN apk upgrade --no-cache

# Usuário não-root para rodar a aplicação (equivalente Alpine do groupadd/useradd --system)
RUN addgroup -S app && adduser -S -G app app

WORKDIR /app

# Instala as dependências primeiro (camada cacheável) — só o requirements.txt
# invalida esta layer. O código muda com mais frequência que as deps.
COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# Copia o código-fonte (src layout: o código Python vive em src/ — main.py,
# config.py, store.py, db.py, models.py, events.py, engine/, routes/, llm/,
# adapters/). Os ASSETS ficam na raiz do app: static/, data/, crew_data/, e
# alembic/ + alembic.ini. Itens locais como .venv/, __pycache__/, .env, tests/,
# scripts/ e .git/ são excluídos via .dockerignore. `alembic/` + `alembic.ini`
# FICAM na imagem para o operador rodar `alembic upgrade head` (init container /
# job) contra o RDS. O entrypoint sobe o ASGI com `python /app/src/main.py` — e não com
# a CLI do uvicorn — porque host/porta vêm do Secret Manager, que só é lido dentro do
# Python (ver o ⚠ do entrypoint.sh); rodar o script põe src/ no sys.path e o WORKDIR
# /app fica com os assets. --chown dá posse ao 'app'.
COPY --chown=app:app . /app/

# A persistência é Postgres/RDS (sem arquivo local). O chown de /app é só higiene de
# posse (o nó do diretório é criado por WORKDIR como root; os arquivos copiados já vêm
# com --chown). O schema NÃO é criado no boot — ver entrypoint.sh (Alembic fora do boot).
RUN chmod +x /app/entrypoint.sh && chown app:app /app

USER app

# Porta do serviço NO CONTAINER: 5802, a mesma do `containerPort` da task definition e
# do target group do ALB (ver o ⚠ do entrypoint.sh). Não confundir com a porta do dev
# local, que é 5803 (scripts/dev.mjs) para não colidir com o api-personas.
EXPOSE 5802

ENTRYPOINT ["/app/entrypoint.sh"]
