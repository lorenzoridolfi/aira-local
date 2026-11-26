FROM python:3.13-alpine

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

# `python:3.13-slim` (Debian trixie) carregava perl/coreutils/util-linux/glibc/sqlite3
# com CVE sem correção publicada (fixedInVersion=NotAvailable) — rebuild/pin/apt upgrade
# não resolvem, só sair do Debian resolve. Alpine não tem esses pacotes. Mesma base já
# validada no api-ai-squad (mesmas dependências psycopg2-binary/asyncpg, ambas com wheel
# musllinux — sem compilação): pip install resolve 100% em binário. `apk upgrade` é
# obrigatório mesmo assim — o Alpine também dessincroniza sem ele. Ver
# .specs/features/inspector-cve-remediacao/.
RUN apk upgrade --no-cache

# Usuário não-root para rodar a aplicação (equivalente Alpine do groupadd/useradd --system)
RUN addgroup -S app && adduser -S -G app app

WORKDIR /app

# Copia todo o código-fonte (pyproject + pacote src/personas_sinteticas_quali + alembic).
# Itens locais como .venv/, __pycache__/, .env, tests/ e .git/ são excluídos via .dockerignore.
# --chown garante que o usuário 'app' seja dono de /app.
COPY --chown=app:app . /app/

# Instala o pacote (deps + personas_sinteticas_quali) a partir do pyproject (hatchling → src/personas_sinteticas_quali).
# Fica no site-packages do sistema: `personas_sinteticas_quali.main:app` (uvicorn) e o
# `from personas_sinteticas_quali...` do alembic/env.py resolvem sem depender de /app/src no PYTHONPATH.
RUN pip install --no-cache-dir . \
    && chmod +x /app/entrypoint.sh

USER app

EXPOSE 5802

ENTRYPOINT ["/app/entrypoint.sh"]
