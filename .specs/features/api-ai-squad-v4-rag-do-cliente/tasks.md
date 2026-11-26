# Tasks: RAG do cliente

Gate de cada task: `uv run pytest <testes da task> -q` + `uv run ruff check <arquivos>` +
`uv run mypy --strict <arquivos>`. A suíte inteira não roda (lição de método).

| # | Task | Onde | Depende | Req |
|---|---|---|---|---|
| T1 | Domínio: `DocumentKind`, `Document`/`Chunk` com dono, `KnowledgeScope`, `AttachmentType`, `attachment_storage_key` + testes unit | `dossiers/domain` | — | RAG-07 |
| T2 | Migration `v4_0010_knowledge_corpus` + models (colunas, checks, índices, backfill) | `migrations`, `dossiers/infrastructure/persistence/models.py` | T1 | RAG-03, RAG-07 |
| T3 | Repositórios: colunas novas, `search_*_in(scope)`, `visible_ids`, CRUD do tenant + teste de integração (isolamento entre tenants) | `persistence/repositories.py` | T2 | RAG-07 |
| T4 | Ingestão: `IngestDocument`/curated com `tenant_id`, dossiê só quando há `dossier_id` | `use_cases/ingest_document.py`, `curated_documents.py` | T1 | RAG-03 |
| T5 | `HybridSearch.search_scope` (3º ranking da sessão) + testes unit | `application/hybrid_search.py` | T1 | RAG-05, RAG-06 |
| T6 | Ports `TextExtractor`/`ObjectStorage`; adapters pypdf/docx e S3; fakes; deps uv | `ports/providers.py`, `infrastructure/{extraction,storage}`, `tests/fakes` | T1 | RAG-01 |
| T7 | Casos de uso do conhecimento (upload, list, get, delete, search, index_deliverable, resolve) + `KnowledgeFacade` + testes unit | `use_cases/knowledge.py`, `facade.py` | T3–T6 | RAG-01,04,08,09 |
| T8 | Rotas `/squad/v1/rag/*` + guard de cliente + testes de rota | `interfaces/http/rag_router.py`, `schemas.py` | T7 | RAG-01,08,09,10,11 |
| T9 | Orquestração: port `KnowledgeBase`; `attachment_ids` na sessão | `ports/outbound/knowledge.py`, `start_session.py`, `compat_session_run_router.py` | T7 | RAG-02 |
| T10 | Lente: `buscar_conhecimento` no `LensToolbox` + textos `tools.v1.json` + escopo pelo plano/run | `phases/toolbox.py`, `prompts.py`, `service.py` | T9 | RAG-05, RAG-12 |
| T11 | Fim da sessão: `SessionKnowledgeIndexer` + `html_text` | `engine/phases/knowledge_indexer.py`, `domain/html_text.py`, `service.py` | T9 | RAG-04 |
| T12 | Bootstrap: settings, bridge, container, `compat_routers` | `app/bootstrap`, `app/main.py` | T7–T11 | RAG-11 |
| T13 | Docs: `docs/rag-do-cliente.md` + `decisions.md` | `apps/api-ai-squad/docs` | T12 | — |

## Status (21/10/2026)

T1–T13 **concluídas** na worktree `feat/api-ai-squad-v4-rag-do-cliente`, sem commit.

- Gates:
  - `ruff check` e `ruff format --check` limpos;
  - `mypy --strict app tests/fakes scripts`: 381 arquivos, 0 erro;
  - `lint-imports`: 13 contratos mantidos, incluindo o novo `RAG-01`.
- Unit: 2326 passam e 2 falham. As 2 falhas já existiam na `develop` e foram conferidas com
  `git stash`: `test_run_engine_default_is_loop_and_accepts_graph` e
  `test_fake_catalog_applies_tenant_visibility`.
- Integration (Postgres pgvector:pg18):
  - `tests/integration/dossiers`: o arquivo novo `test_knowledge_corpus.py` cobre o isolamento
    no SQL e as constraints;
  - `tests/integration/test_migrations.py`: o round-trip da 0010 com backfill e o autogenerate
    sem diff;
  - 35 passam.
- E2E: 268 + 3 (`test_rag_corpus.py`) passam. As 9 falhas restantes já existiam na `develop`,
  conferidas com `git stash`: motor `loop`, `test_the_feature_adds_no_migration` e
  `test_studio_compat` v3.
- Cobertura: `dossiers/application/use_cases/knowledge.py` 95%, `domain/knowledge.py` 100%,
  `hybrid_search.py` 98%.

SPEC_DEVIATION:

- Rotas em `/squad/v1/rag/*`, não em `/squad/v1/knowledge/*`, porque
  `/squad/v1/knowledge/{dossie}/{arquivo}` já existe e engoliria `knowledge/documents/{id}`.
- A busca sozinha não força a primeira rodada da lente (`LensToolbox.has_catalog`), para que uma
  lente sem material não pague uma chamada de LLM a mais.
- A ingestão passa a rodar também no worker, que indexa os entregáveis. Antes era só na API.
- A decisão é a AD-31 e não a AD-30, que a branch `metodos-escolha-da-lente` já usa.
