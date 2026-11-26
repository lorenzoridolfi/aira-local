# api-personas-sinteticas-quali

Personas sintéticas qualitativas — reescrita do `api-personas-sinteticas-quali`
sobre **arquitetura hexagonal** (ports & adapters), 100% assíncrona, como
substituta transparente (mesmo schema Postgres `personas`, mesmo contrato HTTP,
mesmo *gateway trust*).

> Plano da reescrita: `Plataform/.specs/features/reescrita-personas-quali/`
> (spec, design e tasks). Referência do serviço de origem:
> `apps/api-personas-sinteticas-quali/.specs/codebase/CODE_REFERENCE.md`.

## Camadas (dependências apontam sempre para DENTRO)

    adapters/http ───────┐
    adapters/persistence ├──→ application ──→ ports ──→ domain
    adapters/llm         │        (+ geracao/ = motor psicográfico)
    adapters/messaging ──┘

- `domain/` — entidades puras + regras de negócio (zero framework)
- `ports/` — contratos (Protocols): repositórios, UnitOfWork, LLMClient, mensageria
- `application/` — casos de uso; `application/geracao/` = motor psicográfico v3
- `adapters/persistence/` — SQLAlchemy async (único lugar que conhece o banco)
- `adapters/http/` — FastAPI (único lugar que conhece HTTP)
- `adapters/llm/` — OpenAI/Azure async (implementa o port `LLMClient`)
- `dependencies.py` — composition root (amarra implementações aos ports)

## Rodar

    python3.13 -m venv .venv && source .venv/bin/activate
    pip install -e ".[dev]"
    cp .env.example .env   # preencha DATABASE_URL / credenciais LLM
    uvicorn personas_sinteticas_quali.main:app --reload --port 5802
    # docs: http://localhost:5802/docs

## Testes

    pytest                    # todos
    pytest tests/unit         # rápidos, sem I/O (domínio + services com fakes)
    pytest tests/integration  # repositórios contra Postgres
    pytest tests/e2e          # API inteira via ASGITransport
    pytest -m "not pg"        # pula testes que exigem PostgreSQL real

## Migrations (Alembic — drop-in)

As migrations são **copiadas do serviço original sem alterar as revisions** e
rodam com **engine síncrona** (driver `psycopg2`), enquanto o app usa `asyncpg`.

O `pnpm dev` sobe SÓ o uvicorn — o `alembic upgrade head` está no `entrypoint.sh`, que
só roda no container. Em máquina de dev o schema `personas` precisa ser aplicado à parte,
senão o app sobe e quebra no primeiro SELECT (`relation "personas.grupos_persona" does
not exist`). Da raiz do monorepo, em qualquer SO:

    pnpm --filter api-personas-sinteticas-quali migrate                    # upgrade head
    pnpm --filter api-personas-sinteticas-quali migrate -- current         # revisão aplicada
    pnpm --filter api-personas-sinteticas-quali migrate -- downgrade base  # reverte

Ou direto pelo alembic, de dentro de `apps/api-personas-sinteticas-quali`:

    alembic upgrade head      # aplica o schema `personas`
    alembic current           # deve reportar a head

## Estado da reescrita

Entrega **incremental por fatias** (ver `.specs/features/reescrita-personas-quali/tasks.md`):

- **CORE** ✅ — esqueleto hexagonal, config (pydantic-settings + Secret Manager),
  engine async, models/migrations drop-in no schema `personas`, domínio, ports,
  health, auth gateway-trust.
- **P1** ✅ — personas + grupos CRUD, motor de geração v3 (async), services e
  **rotas HTTP** (CRUD, preview, geração via SSE, bulk). Fatia vertical
  demonstrável: o app sobe e serve `/personas/*`.
- **P2** ⬜ — entrevistas + síntese + PDF.
- **P3** ⬜ — orquestração assíncrona + SSE tempo-real de grupos + settings.

**Diferido dentro da P1** (a detalhar): rotas de geração por arquivo
(`/gerar-de-arquivo`, `/interpretar-pesquisa`) e a publicação em tempo real dos
grupos (`/grupos/stream/ticket` + `publicar_mudanca`, que pertence à P3).

### Testes e banco descartável

Os testes marcados `pg` exigem um Postgres **descartável** em
`PERSONAS_QUALI_TEST_DB` (a suíte recria o schema `personas`; a conftest recusa
hosts `rds.amazonaws.com`). Exemplo:

    docker run -d --name pq-test-pg -e POSTGRES_USER=aira -e POSTGRES_PASSWORD=aira \
      -e POSTGRES_DB=airatest -p 55432:5432 postgres:16
    PERSONAS_QUALI_TEST_DB=postgresql://aira:aira@localhost:55432/airatest pytest
    pytest -m "not pg"   # suíte rápida, sem banco
