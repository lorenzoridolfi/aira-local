"""
Crew Engine — FastAPI wrapper do motor de fases. Protótipo local e isolado.
Serve também uma UI mínima em "/" que consome o streaming (SSE) das fases.
"""

import asyncio
import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse

import config
import db
import store
from llm.usage import close_usage_sink, init_usage_sink
from routes import (
    catalog,
    health,
    sessions,
    squads,
    studio,
    studio_dossiers,
    studio_methods,
    triage,
    triage_v2,
)
from v2.routes import knowledge as v2_knowledge
from v2.routes import sessions as v2_sessions
from v3.routes import agents as v3_agents
from v3.routes import dossiers as v3_dossiers
from v3.routes import methods as v3_methods
from v3.routes import participants as v3_participants
from v3.routes import squads as v3_squads

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
    force=True,
)


# Teto do dreno da fila de usage no shutdown. Curto de propósito: o Fargate manda
# SIGTERM e conta segundos, então a alternativa a perder a cauda da fila é a task ser
# morta no meio do dreno — que perde a cauda do mesmo jeito, e sem log.
_USAGE_CLOSE_TIMEOUT = 3.0


def _sobe_coleta_de_usage(log: logging.Logger) -> None:
    """Sobe o sink de consumo de LLM e diz no log o que aconteceu.

    Sem condição de entrada: a coleta não tem mais chave de ligar/desligar (ver o bloco
    `llm_usage` em `config.py`). O único jeito de este processo não medir é o `init`
    falhar — e aí a linha do log diz `falhou`, não some.

    ⚠ O log reporta o estado REAL, não o que a config pediu. É a mesma disciplina do
    `corpus=%s` logado abaixo: um log de boot que mente é pior que nenhum, porque é a
    única superfície em que o operador lê se a coleta está de pé e para onde aponta.
    Por isso a linha de sucesso sai DEPOIS do `init`, e um `init` que falhe loga
    `falhou`, não `on`. Com a URL agora tendo default, essa linha ganhou peso: é nela
    que se vê um ambiente publicando para `localhost` porque ninguém configurou o
    destino.

    Falha aqui NÃO derruba o boot. A troca é explícita: sem coleta o serviço perde a
    medição de custo; sem boot ele perde tudo. Uma URL malformada no secret não pode
    tirar o motor do ar por causa da telemetria.
    """
    try:
        init_usage_sink(config.API_APP_INTERNAL_URL)
    # Exceção ampla proposital: telemetria não derruba boot.
    except Exception as exc:  # noqa: BLE001
        log.error(
            "[Crew] llm_usage=falhou url=%s erro=%s: %s — o serviço segue SEM coleta de "
            "consumo; as sessões deste processo não aparecerão no ledger de custo",
            config.API_APP_INTERNAL_URL,
            type(exc).__name__,
            exc,
        )
        return

    log.info("[Crew] llm_usage=on url=%s", config.API_APP_INTERNAL_URL)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Boot do serviço. Captura o event loop do ASGI (dono do pool asyncpg) para a
    ponte `db.db_call` usada pelo worker/SSE síncronos, e reconcilia sessões órfãs.

    O schema é criado/versionado FORA daqui, pelo Alembic (`alembic upgrade head`) —
    não há mais `store.init_db()`. `config.get_settings()` valida a `DATABASE_URL`
    (fail-loud) na primeira chamada.

    O primeiro acesso ao banco vai sob `db.with_boot_retry`: é ele que abre a primeira
    conexão do pool, e um blip transiente aí derrubava a task inteira (ver o bloco de
    retry em `db.py`). Erro permanente continua matando o boot — o retry só absorve o
    que é passageiro."""
    log = logging.getLogger(__name__)
    settings = config.get_settings()  # fail-loud se a DATABASE_URL não resolver
    db.set_app_loop(asyncio.get_running_loop())
    interrupted = await db.with_boot_retry(store.reconcile_interrupted)
    log.info("[Crew] provider=%s db=%s", config.LLM_PROVIDER, settings.database_backend_log)
    # De onde o corpus (agentes/receitas/manifestos/dossiês) vem NESTE ambiente. A linha
    # era fixa em "corpus=banco"; com `CREW_CORPUS_SOURCE` ela passaria a mentir metade
    # das vezes, e um log de boot que mente sobre a origem do dado é pior do que nenhum:
    # é ele que o operador lê para saber se está olhando o corpus que acha que está.
    log.info("[Crew] corpus=%s", config.corpus_backend_log())
    # ANTES do yield: a primeira requisição atendida já tem de encontrar o sink de pé,
    # senão a coleta perde as sessões da janela entre o boot e o primeiro POST.
    _sobe_coleta_de_usage(log)
    if interrupted:
        log.info("[Crew] %d sessão(ões) órfã(s) marcada(s) como interrompida(s)", interrupted)
    try:
        yield
    finally:
        # `finally`, e não uma linha depois do `yield`: um erro no shutdown de outro
        # componente deixaria a thread despachante viva e o socket aberto. Idempotente e
        # no-op quando o `init` do boot falhou, então não precisa de guarda nenhuma.
        try:
            close_usage_sink(timeout=_USAGE_CLOSE_TIMEOUT)
        # Exceção ampla proposital: telemetria não pode transformar um shutdown limpo
        # em erro de shutdown.
        except Exception:  # noqa: BLE001
            log.warning("[Crew] llm_usage: falha ao fechar o sink", exc_info=True)


app = FastAPI(title="Crew Engine (protótipo)", version="0.2", lifespan=lifespan)

# Lab local: o frontend (Vite em outra porta) chama este serviço cross-origin.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Prefixo externo do serviço. O gateway e o ALB roteiam `/squad/*` ÍNTEGRO ao
# api-ai-squad (o proxy do gateway usa rewritePrefix:'/squad', que PRESERVA o
# prefixo — mesma convenção do api-personas, que serve sob `/personas`). Por isso
# as rotas de negócio vivem sob `/squad`, não `/api`.
API_PREFIX = "/squad"

# Liveness "pelada" em `/health` (health-check do container/ALB, sem prefixo) +
# a mesma rota também sob `/squad/health` para quem chega pelo gateway.
app.include_router(health.router)
app.include_router(health.router, prefix=API_PREFIX)
app.include_router(sessions.router, prefix=API_PREFIX)
app.include_router(squads.router, prefix=API_PREFIX)
app.include_router(catalog.router, prefix=API_PREFIX)
app.include_router(triage.router, prefix=API_PREFIX)
app.include_router(triage_v2.router, prefix=API_PREFIX)
# Squad Studio: a PRIMEIRA rota de escrita de corpus do serviço (23/09/2026). Até aqui o
# painel de autoria era um reducer em memória — "nada daqui persiste além da aba".
app.include_router(studio.router, prefix=API_PREFIX)
# O acervo de dossiês, em módulo próprio: `studio.py` já carrega dois assuntos, e as
# nove rotas de dossiê fariam três. Mesmo prefixo, mesma família.
app.include_router(studio_dossiers.router, prefix=API_PREFIX)
# Os métodos do Estúdio: gravam no tenant resolvido, não no acervo compartilhado da v3.
app.include_router(studio_methods.router, prefix=API_PREFIX)

# v2: o motor portado do `aira-demo-febraban`, em `src/v2/` (pacote isolado — os nomes
# `config`, `store`, `engine`, `llm` colidem com os daqui, e um processo Python não comporta
# dois módulos homônimos). Três rotas de sessão — criação, ticket e stream. Todo o resto do
# ciclo de vida continua nas rotas acima, porque a v2 grava nas MESMAS tabelas.
# Ver `.specs/features/squad-endpoints-v2/`.
app.include_router(v2_sessions.router, prefix=f"{API_PREFIX}/v2")

# A quarta: leitura de slice de dossiê, para o chip de procedência do entregável ter destino.
# Fora do escopo daquela spec, e por isso registrada à parte.
# Ver `.specs/features/readout-do-febraban/` (R-12).
app.include_router(v2_knowledge.router, prefix=f"{API_PREFIX}/v2")

# v3: CRUD do acervo compartilhado do schema `ai_crew` — squads, agentes, métodos e
# dossiês, seis rotas cada. Ver `src/v3/__init__.py` e `.specs/features/squad-v3-crud-ai-crew/`.
# Mais a lista de participantes (agentes + personas, só leitura, escopada por quem chama). Ver
# `.specs/features/squad-studio-participants/`.
for _v3 in (v3_squads, v3_agents, v3_methods, v3_dossiers, v3_participants):
    app.include_router(_v3.router, prefix=f"{API_PREFIX}/v3")

# `static/` fica na raiz do app (pai de `src/`, onde este main.py vive).
_APP_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_INDEX = os.path.join(_APP_ROOT, "static", "index.html")


@app.get("/", response_class=HTMLResponse)
def index():
    with open(_INDEX, encoding="utf-8") as f:
        return HTMLResponse(f.read())


if __name__ == "__main__":
    # Este bloco é o ENTRYPOINT DO CONTAINER (`entrypoint.sh` faz
    # `exec python /app/src/main.py`), não só uma conveniência de dev.
    #
    # O motivo é ordem de leitura: host e porta vêm do AWS Secret Manager, que é lido
    # por `import config` — dentro do Python. Enquanto o entrypoint chamava a CLI do
    # uvicorn com `--host "${CREW_API_HOST}"`, o shell precisava dessas envs ANTES de o
    # Python existir e, com `set -eu`, o container morria em
    # `CREW_API_HOST: parameter not set` (exit 2) mesmo com o valor correto no secret.
    # Aqui a config já está carregada, então a única env que precisa vir de fora do
    # secret é o ponteiro para ele.
    #
    # `proxy_headers`/`forwarded_allow_ips` reproduzem os `--proxy-headers
    # --forwarded-allow-ips='*'` que a CLI passava: o serviço fica atrás do ALB e do
    # gateway, e sem isso a URL externa (esquema/host) se perde nos redirects.
    import uvicorn

    uvicorn.run(
        app,
        host=config.CREW_API_HOST,
        port=config.CREW_API_PORT,
        proxy_headers=True,
        forwarded_allow_ips="*",
    )
