# Design: RAG do cliente

## Ideia central

O módulo `dossiers` já é o RAG da v4: `orch_document` → `orch_chunk` (pgvector HNSW +
`tsv portuguese`), busca híbrida com RRF e rerank Cohere, e ingestão em segundo plano. Ele hoje
só conhece documentos **de dossiê** (`dossier_id NOT NULL`). Esta entrega o transforma num
**corpus por cliente** com três tipos de documento, sem criar um segundo RAG:

| `kind` | origem | `dossier_id` | `tenant_id` | extra |
|---|---|---|---|---|
| `dossier` | slice do acervo (ponte do admin) | obrigatório | do dossiê (`NULL` = acervo compartilhado) | — |
| `attachment` | upload do usuário (RAG-01) | `NULL` | **obrigatório** | `storage_key`, `source_type`, `source_name` |
| `deliverable` | sessão concluída (RAG-04) | `NULL` | **obrigatório** | `run_id` (único por run) |

```mermaid
flowchart LR
  U[Usuário] -->|multipart| R[/squad/v1/rag/attachments/]
  R --> X[TextExtractor<br/>pypdf · python-docx · utf-8]
  R --> S[(S3<br/>tenants/&lt;t&gt;/squad/attachments/…)]
  X --> D[(orch_document<br/>kind=attachment)]
  A[Admin: slices] --> D2[(orch_document<br/>kind=dossier)]
  F[Sessão concluída] -->|SessionKnowledgeIndexer| D3[(orch_document<br/>kind=deliverable)]
  D & D2 & D3 --> I[IngestDocument<br/>chunk · embed Cohere] --> C[(orch_chunk<br/>tenant_id · dossier_id?)]
  L[Lente da fase] -->|buscar_conhecimento| K[KnowledgeFacade.search]
  K -->|escopo do tenant| H[HybridSearch.search_scope<br/>vetor + texto + anexos da sessão → RRF → rerank]
  H --> C
```

## Escopo de busca (RAG-05, RAG-06, RAG-07)

`KnowledgeScope(tenant_id, dossier_ids, priority_document_ids)`, montado **só** pela fachada:

- `tenant_id` sempre vem do run (motor) ou do principal (rotas). Nunca vem do modelo nem do corpo.
- `dossier_ids` = dossiês **visíveis** ao tenant: os próprios não arquivados e os compartilhados
  que o squad da sessão usa (slugs dos `dossier_slices` do plano). São resolvidos no SQL com a
  mesma regra `visible_to` (D-4).
- `priority_document_ids` = os anexos da sessão (`run.input.attachments`), já filtrados pelo
  tenant.

O filtro SQL de todo chunk:

```sql
embedding_model = :m AND (
  (dossier_id IS NULL AND tenant_id = :t)   -- anexos e entregáveis do cliente
  OR dossier_id = ANY(:visible_dossier_ids)  -- dossiês próprios e compartilhados do squad
)
```

A constraint `ck_orch_chunk_owner` (`dossier_id IS NOT NULL OR tenant_id IS NOT NULL`) garante que
nenhuma linha sem dossiê escape do filtro por tenant. A prioridade da sessão é um **terceiro
ranking** no RRF (busca vetorial restrita a `document_id = ANY(:priority)`). O resto do pipeline é o
mesmo: candidatos fundidos, rerank e corte em `top_k`.

## Modelo de dados — migration `v4_0010_knowledge_corpus`

`down_revision = v4_0009_phase_inject_methods` (corte de métodos por fase, já na `develop`).

- `orch_document`:
  - `dossier_id` passa a aceitar NULL;
  - novas colunas `tenant_id text`, `kind text NOT NULL DEFAULT 'dossier'`, `run_id uuid`,
    `storage_key text`, `source_type text`, `source_name text`;
  - checks `kind IN (...)`, `(kind = 'dossier') = (dossier_id IS NOT NULL)` e
    `kind = 'dossier' OR tenant_id IS NOT NULL`;
  - índice `(tenant_id, kind, created_at)` e único parcial `(run_id) WHERE kind = 'deliverable'`.
- `orch_chunk`:
  - `dossier_id` passa a aceitar NULL;
  - nova coluna `tenant_id text`, com o check de dono;
  - índice `(tenant_id) WHERE dossier_id IS NULL`.
- Backfill: `tenant_id` dos documentos e chunks existentes ← `ai_crew.dossier.tenant_id`.

## Componentes

### dossiers.domain

- `document.py`:
  - `DocumentKind`;
  - `Document` ganha `tenant_id`, `kind`, `run_id`, `storage_key`, `source_type`, `source_name`,
    e `dossier_id: int | None`;
  - `Document.check_owner()` aplica as mesmas regras do banco.
- `chunk.py`: `Chunk` ganha `tenant_id`; `dossier_id: int | None`.
- `knowledge.py` (novo):
  - `KnowledgeScope`;
  - `AttachmentType` (pdf/docx/md/txt, por MIME ou extensão);
  - `attachment_storage_key(tenant, doc_id, filename)`, com o nome higienizado;
  - `MAX_SESSION_ATTACHMENTS = 20`.

### dossiers.application

- `ports/providers.py`: `TextExtractor.extract(data, kind) -> str` e `ObjectStorage`
  (`put`/`delete`/`presigned_url`). Erros: `ExtractionError` e `StorageError`.
- `ports/repositories.py`:
  - `DocumentRepository`: `get_for_tenant`, `list_for_tenant(kind)`, `delete`,
    `get_deliverable(run_id)` e `attachment_ids_of(tenant, ids)`;
  - `ChunkRepository`: `search_vector_in(scope)`, `search_text_in(scope)`, `delete_for_document`;
  - `DossierRepository`: `visible_ids(tenant, shared_slugs)`.
- `hybrid_search.py`: `search_scope(query, scope, top_k)` reaproveita a fusão e o rerank de
  `search` (método privado em comum).
- `use_cases/knowledge.py`:
  - `UploadAttachment` — valida, extrai, grava no S3 e depois o documento; se o banco falhar,
    apaga o objeto;
  - `ListKnowledgeDocuments`, `GetKnowledgeDocument` (com presigned) e `DeleteKnowledgeDocument`;
  - `SearchKnowledge` — a rota de diagnóstico;
  - `IndexDeliverable` — idempotente por `run_id`;
  - `ResolveAttachments` — os ids do tenant, ou `NotFoundError`.
- `facade.py`: `KnowledgeFacade.search / index_deliverable / check_attachments` devolvem
  `KnowledgePassage(document_id, title, kind, content, score)`, espelhado no port da orquestração.
- `ingest_document.py` e `curated_documents.py`:
  - os chunks herdam `tenant_id`;
  - o status do dossiê só é recalculado quando há `dossier_id`;
  - o curated grava `tenant_id` do dossiê.

### dossiers.infrastructure

- `extraction/text_extractor.py`: `pypdf` (texto das páginas), `python-docx` (parágrafos e
  tabelas), UTF-8 com fallback cp1252. Roda em `asyncio.to_thread`.
- `storage/s3.py`: `S3ObjectStorage(bucket, region, endpoint_url)` via boto3 em
  `asyncio.to_thread`, mais o fake em memória em `tests/fakes`.
- `persistence`: as colunas novas e os métodos acima.

### dossiers.interfaces.http — `rag_router.py` (compat, raiz, fora do OpenAPI)

| Rota | Escopo | Resposta |
|---|---|---|
| `POST /squad/v1/rag/attachments` | `runs:write` | 202 `{id,title,kind,status,source_type,size_bytes,created_at}` |
| `GET /squad/v1/rag/documents?kind=attachment\|deliverable` | `runs:read` | lista |
| `GET /squad/v1/rag/documents/{id}` | `runs:read` | detalhe + `download_url` (anexo) |
| `DELETE /squad/v1/rag/documents/{id}` | `runs:write` | 204 |
| `POST /squad/v1/rag/search` | `runs:read` | `[{document_id,title,kind,content,score}]` |

O guard `require_customer(principal)` devolve 400 para um principal `unscoped` (RAG-10). Um id de
outro tenant dá 404, nunca 403, para não confirmar que o id existe.

### orchestration

- `ports/outbound/knowledge.py`: `KnowledgeBase` (`search`, `index_session`, `check_attachments`)
  e `KnowledgePassage`.
- `StartSessionCommand.attachment_ids`: o `StartSessionUseCase` chama `check_attachments` antes
  de criar o run e grava `input.attachments`. `SessionRunIn` ganha `attachment_ids: list[UUID]`
  (`max_length=20`).
- Lente (`phases/toolbox.py` e `service.py`):
  - `LensToolbox` recebe `search_knowledge: KnowledgeSearchFn | None` e oferece
    `buscar_conhecimento(consulta)` com orçamento `KNOWLEDGE_SEARCHES_PER_LENS`;
  - os trechos voltam como blocos `### [fonte: <título>]` e entram em `inventory.knowledge`, que
    alimenta as citações;
  - com a busca ligada, o toolbox existe mesmo sem catálogo de dossiê ou método.
- Fim da sessão (`PhaseService.finish`):
  - depois de `complete`, o `SessionKnowledgeIndexer` monta o markdown (`# <squad>`, desafio,
    `## <fase>` + texto, entregável HTML→texto) e chama `KnowledgeBase.index_session`;
  - falha só gera log (RAG-04).
- `domain/html_text.py`: HTML→texto com `html.parser`, sem dependência nova.

### bootstrap

- `settings.py`: `KNOWLEDGE_BUCKET`, `KNOWLEDGE_BUCKET_REGION`, `KNOWLEDGE_S3_ENDPOINT_URL`,
  `ATTACHMENT_MAX_BYTES` (5 MiB, ≤ `MAX_REQUEST_BODY_BYTES`), `ATTACHMENT_URL_TTL_SECONDS`
  (300), `KNOWLEDGE_TOP_K` (6) e `KNOWLEDGE_SEARCHES_PER_LENS` (3).
- `knowledge_bridge.py`: `KnowledgeFacade` → `KnowledgeBase`.
- `container.py`: liga a fachada, o storage (ou `None` → 503) e os casos de uso em
  `app.state.dossiers`.
- `main.py`: `rag_router` em `compat_routers()`.

## Dependências novas (uv)

`python-multipart` (o `UploadFile` do FastAPI exige), `pypdf` e `python-docx`.

## Riscos

- **Conflito com a branch `metodos-escolha-da-lente`.** Ela mexe em `phases/service.py`,
  `prompts.py` e na migration 0009. As mudanças aqui na lente ficam pequenas e localizadas.
- **Texto do anexo no banco.** O `content` fica em `orch_document`, como já acontece com os
  dossiês, e é apagado junto no DELETE.
- **Custo.** Cada anexo e cada entregável passa por embedding Cohere: são as mesmas chamadas que
  o dossiê já faz, e não há LLM na ingestão (diferente do LightRAG).
