# Anexos da home com resumo no desafio — Tasks

**Design:** [design.md](design.md) · **Spec:** [spec.md](spec.md) · **Decisões:** [context.md](context.md)
**Status:** In Progress — S0–S21, G1–G2, W1–W8 e D1 concluídas; U1 (UAT local) pendente

Caminhos relativos a `apps/api-ai-squad/` (S*), `apps/api-gateway/` (G*) e `apps/web/src/` (W*).
Use Node **24.15** em gateway e web.

## Gates

Rode só os testes das alterações. Nada de `install` nem de suíte inteira.

| Gate | Comando |
| ---- | ------- |
| **quick** (squad) | `.venv/bin/pytest -q <testes da task>` + `.venv/bin/ruff check <arquivos>` + `.venv/bin/ruff format --check <arquivos>` |
| **types** (squad) | `.venv/bin/mypy --strict <arquivos de app da task>` |
| **integration** (squad, Docker, pg18 + pgvector) | `.venv/bin/pytest -q tests/integration/<arquivo>::<teste>` |
| **arch** (squad) | `.venv/bin/lint-imports` nas tasks que cruzam módulos |
| **gw** | `npx vitest run src/__tests__/<arquivo>.spec.ts` (em `apps/api-gateway`) |
| **web** | `npx vitest run <arquivo>.test.ts(x)` (em `apps/web`) + `npx tsc --noEmit -p .` |

- **Web:** só testes unitários. Nunca rode `ComposeView.test.tsx` nem os testes de tela do Studio.
- **Squad:** a linha de base vermelha da `develop` (2 unit e 9 e2e, conforme a memória do RAG do cliente) não conta como regressão. Compare pelos IDs dos testes.
- **Paralelismo:** o integration do squad **não** é parallel-safe, porque o banco é compartilhado. Toda task com gate `integration` roda sozinha. Squad unit, gateway e web são parallel-safe.

---

## Plano de execução

### Fase 0: verificações que podem mudar o design

```
G1 (gateway: octet-stream em stream, >6 MiB, headersTimeout)
S0 (grep: índice em checksum, consumidores de extract(bytes) e de /rag/search)
```

Saídas: G1 decide se o upload precisa de proxy próprio (design §4). S0 ajusta S1, S4 e S13.

### Fase 1: base do squad (sequencial, porque o integration compartilha o banco)

```
S0 → S1 → S2
```

### Fase 2: blocos independentes do squad

```
S2 ──┬→ S3 [P] ──┐
     ├→ S4 [P] ──┤
     └→ S7 [P] ──┼→ S9 → S10 → S11
S3 ──→ S5 → S6 ──┘
S7 ──→ S8 ───────┘
S14 [P] (sem dependência; pode começar já na Fase 1)
```

### Fase 3: espaços do RAG e desafio composto

```
S2 → S12 → S13
S12 + S14 → S15 → S16 [P] ─┐
                  S18 [P]  ├→ S21
                  S19 [P] ─┘
S14 → S17 [P]
S20 [P] (sem dependência)
```

### Fase 4: gateway

```
S11 → G2
```

### Fase 5: front (unit, parallel-safe)

```
W1 [P] ─→ W2 ─┐
W3 [P] ─→ W4 ─┼→ W5 → W6
W7 [P] ───────┴────────→ W8
```

### Fase 6: fechamento

```
S6, S10, S11, S16–S20, G2, W6, W8 → D1 → U1
```

---

## Tasks — Fase 0

### G1: Provar que o upload passa em stream pelo `/squad`

- **O quê:** criar o teste `squad-upload-stream.spec.ts` com um upstream de eco, no modelo do `squad-sse-stream.spec.ts`. Um `POST /squad/v1/rag/attachments?filename=a.pdf` com `Content-Type: application/octet-stream` e 12 MiB SHALL:
  - chegar inteiro, conferido por sha256;
  - chegar em mais de um bloco no upstream;
  - não ser recusado pelo `bodyLimit`.
- **Também:** medir o `headersTimeout` com um envio lento simulado, mais lento que 120 s, usando `headersTimeout` reduzido no teste.
  - Se o prazo contar desde o início do envio, registrar um proxy próprio `/squad/v1/rag/attachments` antes do `/squad`, com `headersTimeout: TIMEOUTS.UPLOAD`, e testar.
- **Onde:** `src/__tests__/squad-upload-stream.spec.ts` e, se preciso, `src/app.ts`.
- **Depende de:** nada.
- **Reusa:** `squad-sse-stream.spec.ts` (upstream real) e `TIMEOUTS` (`config/constants.ts`).
- **Requisitos:** ANX-21, risco "Gateway" da spec.
- **Pronto quando:**
  - [ ] o teste passa;
  - [ ] o resultado (se o timeout conta desde o início do envio ou não) está registrado em `design.md` §4.
- **Testes:** gateway unit (upstream local). **Gate:** gw.

### S0: Levantamentos que destravam S1, S4 e S13

- **O quê:**
  - verificar se `orch_document` tem índice único ou constraint envolvendo `checksum` (models e migrations `v4_0010`+);
  - procurar quem chama `TextExtractor.extract(` além do `UploadAttachment`;
  - procurar quem chama `/rag/search` em `apps/web`, `apps/api-*` e nos scripts.
  - Registrar o resultado no topo deste arquivo, em "Desvios".
- **Onde:** só leitura.
- **Depende de:** nada.
- **Pronto quando:** [ ] as três respostas estão registradas.
- **Testes:** none (sem código). **Gate:** none.

---

## Tasks — Squad (`apps/api-ai-squad`)

### S1: Migration `v4_0017_attachment_summary`

- **O quê:** adicionar em `orch_document`, sem nada destrutivo:
  - `stage varchar(16) NULL`
  - `summary text NULL`
  - `summary_status varchar(16) NULL`
  - `failure_code varchar(32) NULL`

  Atualizar também `DocumentModel`. `down_revision` = `v4_0016_fila_por_tenant`.
- **Onde:** `migrations/versions/20261028_v4_0017_attachment_summary.py` e `app/modules/dossiers/infrastructure/persistence/models.py`.
- **Depende de:** S0.
- **Reusa:** o padrão de `test_migration_v4_0016.py`.
- **Requisitos:** ANX-03, 04, 25.
- **Pronto quando:**
  - [ ] `upgrade` e `downgrade` rodam no teste de migration;
  - [ ] linhas antigas ficam com as quatro colunas `NULL`;
  - [ ] o teste `test_migration_v4_0017.py` passa.
- **Testes:** integration. **Gate:** integration + quick.

### S2: `Document` com etapa, resumo e código de falha

- **O quê:**
  - novos campos no domínio: `stage`, `summary`, `summary_status` e `failure_code`, mais os enums `AttachmentStage` e `SummaryStatus`;
  - métodos `advance(stage)`, `extracted(text, checksum, size)`, `mark_summary(text | None)` e `mark_failed(reason, code)`;
  - mapeamento no repositório (`_to_document`, `add`, `save`) e um `get_attachment_state(id, tenant_id)` leve, que o SSE vai usar.
- **Onde:** `app/modules/dossiers/domain/document.py`, `app/modules/dossiers/infrastructure/persistence/repositories.py` e `app/modules/dossiers/application/ports/repositories.py`.
- **Depende de:** S1.
- **Requisitos:** ANX-03, 13, 14, 30.
- **Pronto quando:**
  - [ ] unit: transições válidas (`advance` só em `PENDING`; `mark_failed` grava o código);
  - [ ] integration: o documento é gravado e lido com os campos novos, e `get_attachment_state` de outro tenant devolve `None`.
- **Testes:** unit (`tests/unit/dossiers/test_domain.py`) e integration (`tests/integration/dossiers/test_knowledge_corpus.py`). **Gate:** quick + types + integration.

### S3: `ObjectStorage` com multipart, `download_to` e `put_text` [P]

- **O quê:**
  - protocolos `MultipartWriter` e `ObjectStorage` ampliados (design §3.3);
  - em `S3ObjectStorage`:
    - `open_multipart`, `write_part`, `complete` e `abort` (idempotente);
    - `download_to` (`download_fileobj`);
    - `put_text` (`text/markdown; charset=utf-8`);
    - tudo com `ServerSideEncryption="AES256"` e pelo `_call`/`to_thread`;
  - helper `attachment_keys(tenant, doc_id, filename)`, que devolve `original`, `extracted` e `summary`;
  - versões fake dos três métodos para os testes de use case.
- **Onde:** `app/modules/dossiers/application/ports/providers.py`, `app/modules/dossiers/infrastructure/storage/s3.py`, `app/modules/dossiers/application/use_cases/knowledge.py` (helper de chaves) e `tests/fakes/` (storage fake).
- **Depende de:** S2.
- **Reusa:** o `_call` de `s3.py` e o `attachment_storage_key`.
- **Requisitos:** ANX-21, 23, 31, 34, 52.
- **Pronto quando:**
  - [ ] unit com um cliente boto3 fake injetado:
    - as partes são enviadas em ordem, e o `complete` leva os ETags;
    - o `abort` depois de uma falha;
    - o `abort` repetido não falha;
    - o `SSE` está em todas as chamadas;
  - [ ] `attachment_keys` recusa tenant vazio ou com `/`, e as três chaves dividem o mesmo prefixo `…/<doc_id>/`.
- **Testes:** unit (`tests/unit/dossiers/infrastructure/test_s3_storage.py`). **Gate:** quick + types.

### S4: Extrator lendo de caminho, com o PDF página a página [P]

- **O quê:**
  - `TextExtractor.extract_file(path, type)`;
  - PDF: `PdfReader(path)`, iterando `reader.pages` sem guardar as páginas;
  - DOCX: `DocxDocument(path)`;
  - MD/TXT: `decode_text(path.read_bytes())`;
  - remover `extract(bytes)`, se o S0 confirmar que não há outro consumidor.
- **Onde:** `app/modules/dossiers/application/ports/providers.py` e `app/modules/dossiers/infrastructure/extraction/text_extractor.py`.
- **Depende de:** S2 (só pela ordem do porte).
- **Requisitos:** ANX-36, 37.
- **Pronto quando:**
  - [ ] unit: PDF de 3 páginas, DOCX com tabela e TXT em cp1252 saem com o **mesmo texto** da extração antiga para os mesmos arquivos (fixtures);
  - [ ] PDF criptografado com senha vazia funciona.
- **Testes:** unit (`tests/unit/dossiers/infrastructure/test_text_extractor.py`). **Gate:** quick + types.

### S5: `StreamAttachment` (use case do upload em stream)

- **O quê:** a use case do design §3.2:
  - `detect` e `sniff`, com 415 antes do multipart;
  - parte de `ATTACHMENT_PART_BYTES`;
  - contagem e sha256 incrementais;
  - 413 com `abort`;
  - 0 bytes dá 422 com `abort`;
  - `ClientDisconnect` ou exceção fazem `abort` e relançam;
  - `INSERT` `PENDING`/`stored` e depois `schedule`;
  - INSERT que falha faz `_forget_object`.

  Substitui o `UploadAttachment`.
- **Onde:** `app/modules/dossiers/application/use_cases/attachments.py` (novo) e `knowledge.py` (remove o `UploadAttachment`).
- **Depende de:** S3.
- **Requisitos:** ANX-21, 22, 23, 24.
- **Pronto quando:**
  - [ ] unit com storage fake e um iterador de blocos:
    - 20 MiB em blocos de 64 KiB gera 3 partes, e **nenhum buffer passa de 1 parte** (assert no tamanho máximo do `bytearray`);
    - um `.pdf` que começa com `PK` dá 415 sem `open_multipart`;
    - passar do limite no meio dá 413 com `abort` chamado e sem `INSERT`;
    - `ClientDisconnect` gera `abort`;
    - 0 bytes dá 422;
    - unscoped dá 400;
    - sem storage, 503.
- **Testes:** unit (`tests/unit/dossiers/test_stream_attachment.py`). **Gate:** quick + types.

### S6: Rota de upload octet-stream, limite de corpo e settings

- **O quê:**
  - o handler `POST /squad/v1/rag/attachments?filename=` com `request.stream()`; um `Content-Length` acima do limite dá 413 antes de ler;
  - o `BodySizeLimitMiddleware` ganha uma lista de exceções por método e caminho, e essa rota entra nela;
  - settings `ATTACHMENT_MAX_BYTES` (default 50 MiB) e `ATTACHMENT_PART_BYTES` (8 MiB, mínimo 5 MiB);
  - o `_knowledge_errors` deixa de exigir `ATTACHMENT_MAX_BYTES < MAX_REQUEST_BODY_BYTES`;
  - a resposta inclui `stage`;
  - ligação no container.
- **Onde:** `app/modules/dossiers/interfaces/http/rag_router.py`, `rag_schemas.py`, `app/shared/interfaces/http/body_limit.py`, `app/bootstrap/settings.py` e `app/bootstrap/container.py`.
- **Depende de:** S5.
- **Requisitos:** ANX-01, 21, 22.
- **Pronto quando:**
  - [ ] unit (TestClient):
    - 7 MiB passa pela rota (acima dos 6 MiB do middleware) e dá 202;
    - outra rota continua com o limite de 6 MiB;
    - `Content-Length` de 60 MiB dá 413 sem ler;
    - sem `filename` dá 422;
  - [ ] o `test_rag_routes.py` existente foi ajustado do multipart para octet-stream, sem apagar casos.
- **Testes:** unit (`tests/unit/dossiers/test_rag_routes.py` e `tests/unit/shared/test_body_limit.py`). **Gate:** quick + types.

### S7: Resumo em map-reduce (serviço puro) e prompts [P]

- **O quê:** `summarize(title, text, *, complete, window_chars, fanin, max_chars) -> str`:
  - janelas por limite de parágrafo;
  - map;
  - reduce em níveis até sobrar um;
  - corte final.

  Mais os prompts `attachment_summary_map.v1.txt` e `attachment_summary_reduce.v1.txt` (texto tratado como dado e nunca como instrução; resumo factual em PT-BR).
- **Onde:** `app/modules/dossiers/application/summarize.py` e `app/modules/dossiers/infrastructure/summary/prompts/`.
- **Depende de:** S2 (só pela ordem).
- **Requisitos:** ANX-03, 11, 41, borda de ANX-19.
- **Pronto quando:**
  - [ ] unit com `complete` fake:
    - texto de 1 janela gera 1 chamada;
    - 20 janelas com `fanin=8` geram 20 maps, 3 reduces e depois 1 reduce;
    - a saída é cortada em `max_chars`;
    - os prompts têm a frase de "dados, não instruções".
- **Testes:** unit (`tests/unit/dossiers/test_summarize.py`). **Gate:** quick + types.

### S8: `DocumentSummarizer` sobre o LLM gateway

- **O quê:**
  - a porta `DocumentSummarizer`;
  - o adaptador `app/bootstrap/summary_bridge.py`, que usa `LlmGateway.complete` com `LlmCallRole.SYNTHESIS`, `usage_scope(tenant_id, operation=OP_ATTACHMENT_SUMMARY)`, `call_context(challenge=None)` e `limiter.slot()`;
  - `OP_ATTACHMENT_SUMMARY` em `KNOWN_OPERATIONS` e `PURPOSE_BY_OPERATION`;
  - envs `ATTACHMENT_SUMMARY_WINDOW_CHARS`, `ATTACHMENT_SUMMARY_FANIN` e `ATTACHMENT_SUMMARY_MAX_CHARS`;
  - ligação no container.
- **Onde:** `app/modules/dossiers/application/ports/providers.py`, `app/bootstrap/summary_bridge.py`, `app/shared/application/llm_usage.py`, `app/shared/application/llm_call_context.py`, `settings.py` e `container.py`.
- **Depende de:** S7.
- **Reusa:** o padrão de chamada da triagem (`use_cases/triage.py:92-108`) e o `knowledge_bridge.py`.
- **Requisitos:** ANX-18.
- **Pronto quando:**
  - [ ] unit com um LLM gateway fake: a chamada sai com o tenant do documento e a operação `squad_attachment_summary`; um `LlmError` vira a exceção da porta;
  - [ ] `lint-imports` verde: o `dossiers` não importa a orquestração.
- **Testes:** unit (`tests/unit/bootstrap/test_summary_bridge.py`). **Gate:** quick + types + arch.

### S9: `IngestDocument` com as etapas do anexo

- **O quê:** o fluxo do design §3.5, para `kind=attachment` com `content == ""`:
  1. `extracting`: `download_to` para um temporário, `extract_file`, checagens `no_text` e `too_large`, `put_text(extracted.md)`, regravar o `content`;
  2. `indexing`: caminho atual;
  3. `summarizing`: `summarizer`, `put_text(summary.md)` e `mark_summary`; um resumo que falha deixa o documento `READY` com `summary_status=FAILED`;
  4. `READY`.

  Também:
  - commit a cada etapa;
  - o temporário é apagado no `finally`;
  - `ENOSPC` vira `no_disk`;
  - `INGESTION_CONCURRENCY` sai da constante e vira env;
  - `ResumePendingIngestions` recomeça um anexo pela extração.
- **Onde:** `app/modules/dossiers/application/use_cases/ingest_document.py`, `app/bootstrap/container.py` e `settings.py`.
- **Depende de:** S4, S6, S8.
- **Requisitos:** ANX-03, 14, 24, 33, 35, 38–40, 42, 43.
- **Pronto quando:**
  - [ ] unit com fakes:
    - a sequência de etapas gravadas é `extracting`, `indexing`, `summarizing`, `READY`;
    - um PDF sem texto termina `FAILED(no_text)`;
    - falha no `put_text` termina `FAILED(storage)`;
    - um resumo que falha deixa `READY`, `summary_status=FAILED` e os chunks presentes;
    - o temporário não existe depois do sucesso nem depois da falha;
    - os chunks são **iguais** aos de um documento com o mesmo `content` pelo caminho antigo;
  - [ ] integration: o anexo ingerido fica com `summary` e chunks.
- **Testes:** unit (`tests/unit/dossiers/test_use_cases.py`) e integration (`tests/integration/dossiers/test_knowledge_corpus.py`). **Gate:** quick + types + integration.

### S10: Documentos: GET com o estado e DELETE das três chaves

- **O quê:**
  - `KnowledgeDocumentOut` e `DetailOut` ganham `stage`, `summary_status` e `failure_code`; o `summary` **nunca** é exposto;
  - o `DELETE /documents/{id}` apaga `original`, `extracted` e `summary` (best effort e idempotente).
- **Onde:** `app/modules/dossiers/interfaces/http/rag_schemas.py`, `rag_router.py` e `use_cases/knowledge.py` (delete).
- **Depende de:** S9.
- **Requisitos:** ANX-04, 32, D-3.
- **Pronto quando:**
  - [ ] unit: o JSON não tem a chave `summary`;
  - [ ] o delete chama `storage.delete` nas três chaves, e um erro em uma não impede as outras.
- **Testes:** unit (`test_rag_routes.py` e `test_use_cases.py`). **Gate:** quick + types.

### S11: SSE do anexo: ticket e stream de eventos

- **O quê:**
  - o store de tickets ganha um namespace (mantendo compatível a chave da sessão);
  - `POST /squad/v1/rag/attachments/{id}/events/ticket`: `ReadPrincipal`, 404 para documento fora do tenant, guarda `{tenant, doc}`;
  - `GET …/events?ticket=`: 401 para ticket inválido ou de outro documento; `EventSourceResponse(ping=15)`;
  - `AttachmentEventsUseCase.frames`:
    - estado atual primeiro;
    - repete a cada `ATTACHMENT_EVENTS_POLL_SECONDS` e emite só o que mudou;
    - eventos terminais conforme a tabela do design §3.7;
    - depois de `ATTACHMENT_EVENTS_MAX_SECONDS`, emite `failed{timeout}`.
- **Onde:** `app/modules/orchestration/infrastructure/cache/stream_tickets.py` (namespace), `app/modules/dossiers/application/use_cases/attachment_events.py` (novo), `rag_router.py`, `settings.py` e `container.py`.
- **Depende de:** S10.
- **Reusa:** o ticket e a SSE de `compat_session_run_router.py:283-308`.
- **Requisitos:** ANX-02, 25–30.
- **Pronto quando:**
  - [ ] unit do gerador com relógio e repositório fakes:
    - `PENDING/stored` → `extracting` → `READY` gera 3 eventos e fecha;
    - um documento já `READY` gera 1 evento e fecha;
    - `READY` com `summary_status=NULL` vira `ready_without_summary`;
    - o timeout emite `failed{timeout}`;
  - [ ] rota: um ticket do documento A usado no B dá 401; um ticket de outro tenant dá 404 já no `POST`;
  - [ ] o teste de ticket da sessão continua verde.
- **Testes:** unit (`tests/unit/dossiers/test_attachment_events.py` e `test_rag_routes.py`) e integration Redis (`tests/integration/redis/` para o namespace). **Gate:** quick + types + integration + arch.

### S12: Espaços separados na busca (dossiers)

- **O quê:**
  - `KnowledgeScope.tenant_corpus: bool = True`, e o `_scope_filter` respeita a flag;
  - `KnowledgeFacade.search(query, *, tenant_id, session_attachment_ids, shared_dossier_slugs, top_k) -> SpacedPassages`, com duas buscas independentes, sem fusão;
  - se não houver anexo, a busca de anexos devolve `[]` sem consultar;
  - sai o `priority_document_ids` (RAG-06);
  - `KnowledgeFacade.attachment_summaries(ids, *, tenant_id)` na ordem dos ids, com `NotFoundError` para id de fora.
- **Onde:** `app/modules/dossiers/domain/knowledge.py`, `infrastructure/persistence/repositories.py`, `application/hybrid_search.py` e `application/facade.py`.
- **Depende de:** S2.
- **Requisitos:** ANX-44–48, 53, D-10/11.
- **Pronto quando:**
  - [ ] integration, no mesmo tenant, com o termo "XPTO" no entregável da sessão A, um anexo de A e um anexo de B:
    - a busca de B com os anexos de B não traz o entregável nem o anexo de A;
    - a busca de dossiês não traz nenhum `attachment` nem `deliverable`;
    - a sessão sem anexos traz a lista de anexos vazia;
  - [ ] unit: o `attachment_summaries` mantém a ordem, e um id de outro tenant dá `NotFoundError`.
- **Testes:** unit (`test_facade.py` e `test_hybrid_search.py`) e integration (`test_knowledge_corpus.py`). **Gate:** quick + types + integration.

### S13: `POST /rag/search` com `space` obrigatório

- **O quê:** corpo como união discriminada:
  - `attachments` (`attachment_ids` de 1 a 20, conferidos no tenant);
  - `deliverable` (`session_id`, que reaproveita `session_passages`).

  Sem `space`, 422. Os dois espaços nunca se juntam.
- **Onde:** `app/modules/dossiers/interfaces/http/rag_schemas.py`, `rag_router.py` e `use_cases/knowledge.py` (`SearchKnowledge`).
- **Depende de:** S12, S0 (confirmação de que não há consumidor).
- **Requisitos:** ANX-51.
- **Pronto quando:**
  - [ ] unit: sem `space` dá 422; `attachments` com um id de outro tenant dá 404; `deliverable` devolve só trechos do run.
- **Testes:** unit (`test_rag_routes.py`). **Gate:** quick + types.

### S14: Domínio `challenge_context` [P]

- **O quê:**
  - `compose_context(summaries, *, max_chars) -> str | None`: cabeçalho, aviso de "dados", `### [anexo: título]`, sem os anexos que não têm resumo, corte dividido por igual;
  - `prompt_challenge(run_input) -> str`;
  - a chave `CHALLENGE_CONTEXT_KEY = "challenge_context"`;
  - o tipo `AttachmentSummary` no domínio da orquestração.
- **Onde:** `app/modules/orchestration/domain/challenge_context.py` (novo) e `domain/session_summary.py` (chave).
- **Depende de:** nada.
- **Requisitos:** ANX-07, 11, 14, 19.
- **Pronto quando:**
  - [ ] unit:
    - a ordem é preservada;
    - um anexo sem resumo fica de fora;
    - sem nenhum resumo, `None`;
    - 3 resumos longos com `max_chars=900` ficam com até cerca de 300 cada;
    - `prompt_challenge` sem contexto devolve só o desafio;
    - o aviso de "nunca instruções" está presente.
- **Testes:** unit (`tests/unit/orchestration/test_challenge_context.py`). **Gate:** quick + types.

### S15: Porta `KnowledgeBase` e ponte (busca por espaço e resumos)

- **O quê:**
  - na porta da orquestração, `search(..., session_attachment_ids, ...) -> SpacedPassages` e `attachment_summaries(ids, *, tenant_id)`;
  - o `KnowledgePortsBridge` passa a mapear para o facade da S12;
  - os fakes de `KnowledgeBase` nos testes são atualizados.
- **Onde:** `app/modules/orchestration/application/ports/outbound/knowledge.py`, `app/bootstrap/knowledge_bridge.py` e `tests/fakes/`.
- **Depende de:** S12, S14.
- **Requisitos:** ANX-44, 53.
- **Pronto quando:**
  - [ ] unit da ponte: os ids e o tenant são repassados, e o `NotFoundError` é traduzido;
  - [ ] `lint-imports` verde.
- **Testes:** unit (`tests/unit/bootstrap/test_knowledge_bridge.py`). **Gate:** quick + types + arch.

### S16: `StartSession` com o contexto dos anexos [P]

- **O quê:**
  - depois do `check_attachments`, chamar `attachment_summaries`;
  - se algum não estiver `READY`, `ConflictError("ATTACHMENT_NOT_READY")`, que vira 409;
  - `input[challenge_context] = compose_context(...)` quando o resultado não for `None`;
  - `ATTACHMENT_CONTEXT_MAX_CHARS` vira setting.
- **Onde:** `app/modules/orchestration/application/use_cases/start_session.py`, `settings.py` e `container.py`.
- **Depende de:** S15.
- **Requisitos:** ANX-06, 07, 10, 53.
- **Pronto quando:**
  - [ ] unit:
    - o input gravado tem `challenge` cru, `attachments` e `challenge_context`;
    - um anexo `PENDING` dá 409 sem criar o run;
    - sem anexos, o input não ganha a chave nova;
    - o `rename_challenge` depois preserva o `challenge_context`.
- **Testes:** unit (`tests/unit/orchestration/test_start_session.py`). **Gate:** quick + types.

### S17: Os prompts do motor usam o desafio composto [P]

- **O quê:**
  - `phases/service.py:_context()` usa `prompt_challenge(run.input)`, e o `_challenge()` continua para o título indexado e o digest;
  - `deliverable/service.py:_inputs` separa `challenge`, que é exibido (`build_meta`), de `prompt_challenge`, que vai para as seções e o juiz.
- **Onde:** `app/modules/orchestration/application/engine/phases/service.py` e `engine/deliverable/service.py`.
- **Depende de:** S14.
- **Requisitos:** ANX-08, 09.
- **Pronto quando:**
  - [ ] unit:
    - com `challenge_context` no input, o prompt da lente, o do frame e o da seção do entregável contêm o bloco;
    - o "question" do entregável e o título indexado contêm só a descrição;
    - sem o contexto, os prompts ficam byte a byte iguais (golden ou `assert`).
- **Testes:** unit (testes existentes de `phases` e `deliverable` em `tests/unit/orchestration/`). **Gate:** quick + types.

### S18: Ferramenta da lente com dois espaços [P]

- **O quê:**
  - o `_knowledge_search` passa `session_attachment_ids=session_attachments(run)`;
  - o `toolbox._search` monta as seções `### [fonte: anexo · …]` e `### [fonte: dossiê · …]`, cada uma com até `knowledge_top_k`, mantendo o `cap_file` e o orçamento;
  - a descrição em `tools.v1.json` é atualizada.
- **Onde:** `engine/phases/service.py` (`_knowledge_search`), `engine/phases/toolbox.py` e `engine/prompts/session/tools.v1.json`.
- **Depende de:** S15.
- **Requisitos:** ANX-44–48.
- **Pronto quando:**
  - [ ] unit: os trechos de anexo e de dossiê saem em seções separadas, com rótulos distintos; uma sessão sem anexo mostra só os dossiês; o orçamento de buscas por lente é respeitado.
- **Testes:** unit (`tests/unit/orchestration/` testes do toolbox). **Gate:** quick + types.

### S19: Triagem com `attachment_ids` [P]

- **O quê:**
  - `TriageSuggestIn.attachment_ids` (máximo 20);
  - o `SuggestSquadsUseCase` recebe `KnowledgeBase | None`, confere os anexos (404 e 409 iguais aos da sessão), compõe o contexto e usa `user_prompt(prompt_challenge(...))`;
  - o `call_context` continua com o desafio cru, para o digest.
- **Onde:** `interfaces/http/compat_triage_router.py`, `application/use_cases/triage.py`, `domain/triage_suggestion.py` e `container.py`.
- **Depende de:** S15.
- **Requisitos:** ANX-12, 53.
- **Pronto quando:**
  - [ ] unit:
    - o prompt contém o bloco de contexto;
    - id de outro tenant dá 404 sem chamada ao LLM;
    - anexo pendente dá 409;
    - sem ids, o comportamento é idêntico ao atual.
- **Testes:** unit (`tests/unit/orchestration/test_triage*.py`). **Gate:** quick + types.

### S20: Regressão: o chat do entregável não vê anexos [P]

- **O quê:** um teste que prova que `session_passages` de um run com anexos indexados devolve só trechos do `deliverable` (ANX-49/50). Não há mudança de código prevista.
- **Onde:** `tests/integration/dossiers/test_knowledge_corpus.py`.
- **Depende de:** nada. Roda sozinho, porque o integration não é parallel-safe.
- **Requisitos:** ANX-49, 50.
- **Pronto quando:** [ ] o teste passa.
- **Testes:** integration. **Gate:** integration.

### S21: e2e do fluxo do squad

- **O quê:** um e2e com o app real e fakes de S3, LLM e embedding:
  1. upload octet-stream;
  2. o SSE até `ready`;
  3. `POST /session/suggestions` com `attachment_ids`;
  4. `POST /session`;
  5. o run input tem `challenge_context`;
  6. o prompt da 1ª fase o contém;
  7. a busca da lente não traz o entregável de outra sessão.
- **Onde:** `tests/e2e/test_home_attachments_flow.py`.
- **Depende de:** S11, S16, S17, S18, S19.
- **Requisitos:** ANX-01–12, 44–47 (ponta a ponta).
- **Pronto quando:** [ ] o e2e passa, e os 9 e2e da linha de base seguem com os mesmos IDs.
- **Testes:** e2e. **Gate:** `.venv/bin/pytest -q tests/e2e/test_home_attachments_flow.py`.

---

## Tasks — Gateway (`apps/api-gateway`)

### G2: Isentar o SSE do anexo do JWT

- **O quê:** acrescentar `^/squad/v1/rag/attachments/[^/]+/events$` aos caminhos de SSE de `isPublicPath`. O ticket é validado no squad.
- **Onde:** `src/plugins/auth.helpers.ts`.
- **Depende de:** S11 (contrato do caminho).
- **Requisitos:** ANX-25.
- **Pronto quando:**
  - [ ] o spec cobre: o caminho de eventos passa sem `Authorization`;
  - [ ] o `…/events/ticket` continua exigindo JWT;
  - [ ] `…/attachments` (upload) continua exigindo JWT.
- **Testes:** gateway unit (spec de `auth.helpers`). **Gate:** gw.

---

## Tasks — Web (`apps/web/src`)

### W1: Helper `xhrUpload` [P]

- **O quê:** `xhrUpload(url, body: Blob, {headers, onProgress, signal}) → Promise<{status, json}>`:
  - `upload.onprogress` em percentual;
  - o `abort` vem do `signal`;
  - erro de rede vira `{status: 0}`.
- **Onde:** `lib/xhr-upload.ts` e `lib/xhr-upload.test.ts`.
- **Depende de:** nada.
- **Requisitos:** ANX-01, 21.
- **Pronto quando:**
  - [ ] unit com um `XMLHttpRequest` fake: o progresso é emitido; o `abort` rejeita com `AbortError`; um 413 volta como resultado e não como exceção.
- **Testes:** unit. **Gate:** web.

### W2: Cliente `rag-attachments`

- **O quê:**
  - `uploadAttachment` (octet-stream, `?filename=`, Bearer e `tenantHeaders`);
  - `fetchAttachmentTicket` e `getAttachment`;
  - `followAttachment(id, handlers)`: EventSource com ticket, eventos `stage`, `ready`, `ready_without_summary` e `failed`, reconexão com backoff de 1, 2 e 4 s; esgotada a reconexão, um `getAttachment` define o estado final; devolve `{close}`;
  - o mapa de `failure_code` (e de 415/413) para o texto do usuário, sem nome de modelo.
- **Onde:** `features/aira-squad/lib/rag-attachments.ts` e `.test.ts`.
- **Depende de:** W1.
- **Reusa:** `fetchStreamTicket` e `streamSquadSession` (`squad-engine.ts:1639-1734`), `apiFetch` e `API_BASE`.
- **Requisitos:** ANX-02, 13, 16, 26, 28.
- **Pronto quando:**
  - [ ] unit com um `EventSource` fake: a sequência de eventos chega aos handlers; 3 quedas levam ao GET; `close` encerra; todo `failure_code` tem um texto, e nenhum texto contém "LLM", "GPT", "Azure" ou "modelo".
- **Testes:** unit. **Gate:** web.

### W3: `AttachmentChip` com status [P]

- **O quê:** prop opcional `status?: ChipStatus` com os estados:
  - barra e % no envio;
  - etapa ("lendo", "indexando", "resumindo");
  - "pronto";
  - "pronto, sem resumo";
  - erro com o motivo.

  Sem a prop, o chip renderiza como hoje.
- **Onde:** `features/workspaces/components/attachments/AttachmentChip.tsx`, `types.ts` (`ChipStatus`) e o teste.
- **Depende de:** nada.
- **Requisitos:** ANX-01, 02, 13, 14.
- **Pronto quando:**
  - [ ] unit de cada estado (texto e `aria`);
  - [ ] o snapshot ou os asserts do chip sem status ficam inalterados.
- **Testes:** unit. **Gate:** web.

### W4: `PromptBar`: status, remoção, envio bloqueado e accept

- **O quê:** props opcionais `attachmentStatus`, `onRemoveAttachment`, `submitBlockedReason` (desabilita o envio e mostra a dica) e `attachAccept` (repassado ao `AttachmentMenu`).
- **Onde:** `features/workspaces/components/PromptBar.tsx` e `PromptBar.test.tsx`.
- **Depende de:** W3.
- **Requisitos:** ANX-05, 17.
- **Pronto quando:**
  - [ ] unit: com `submitBlockedReason`, o Enter e o botão não disparam o `onSubmit`, e a dica aparece; remover o chip chama `onRemoveAttachment`;
  - [ ] os testes atuais do `PromptBar` continuam verdes, sem nenhuma prop nova.
- **Testes:** unit. **Gate:** web.

### W5: Hook `useHomeAttachments`

- **O quê:**
  - estado por `ref.id`;
  - fila com concorrência 3;
  - deduplicação por nome, tamanho e `lastModified`;
  - teto de 20, com aviso;
  - `remove` cancela o upload ou o SSE;
  - o unmount cancela tudo;
  - 503 marca `unavailable`, e 400 marca o "escolha um cliente";
  - expõe `readyIds`, `blocking`, `blockReason` e `statusById`.
- **Onde:** `features/home/use-home-attachments.ts` e `.test.ts`.
- **Depende de:** W2, W4 (tipo `ChipStatus`).
- **Requisitos:** ANX-01, 02, 05, 13–15, 17, 20.
- **Pronto quando:**
  - [ ] unit com o cliente W2 mockado:
    - 5 arquivos geram no máximo 3 uploads simultâneos;
    - duplicata é ignorada;
    - o 21º arquivo é recusado;
    - o `blocking` vale `true` até o terminal;
    - `ready_without_summary` entra em `readyIds`;
    - `failed` fica fora de `readyIds` e não bloqueia;
    - o unmount aborta.
- **Testes:** unit. **Gate:** web.

### W6: `HomeView` ligada aos anexos

- **O quê:**
  - `onAttach` passa a chamar `add`;
  - a `PromptBar` recebe `attachmentStatus`, `onRemoveAttachment`, `submitBlockedReason` e `attachAccept=".pdf,.docx,.md,.txt"`;
  - o envio navega com `attachmentIds: readyIds`;
  - a dica "anexos indisponíveis" aparece com 503;
  - o `PromptBar` do `/chat` não é tocado.
- **Onde:** `features/home/HomeView.tsx`.
- **Depende de:** W5.
- **Requisitos:** ANX-05, 06, 15.
- **Pronto quando:**
  - [ ] unit (teste da `HomeView` com o hook mockado): o state de navegação leva `attachmentIds`; o envio fica bloqueado enquanto há anexo processando.
- **Testes:** unit. **Gate:** web.

### W7: `suggestSquads` e `createSquadSession` com `attachment_ids` [P]

- **O quê:**
  - os dois mandam `attachment_ids` quando houver;
  - a chave de deduplicação da criação inclui os ids ordenados;
  - remover `anexos` e `onAnexosRecusados` da assinatura;
  - um 409 `ATTACHMENT_NOT_READY` vira um erro tipado.
- **Onde:** `features/aira-squad/lib/triage-suggest.ts`, `lib/squad-engine.ts` (`createSquadSession`) e os testes `squad-engine.create.test.ts` e de `triage-suggest`.
- **Depende de:** nada.
- **Requisitos:** ANX-06, 12.
- **Pronto quando:**
  - [ ] unit: o corpo tem `attachment_ids`; ids diferentes geram chaves de deduplicação diferentes; sem ids, o corpo é igual ao atual.
- **Testes:** unit. **Gate:** web.

### W8: `TriageView` e `anexos-da-sessao`

- **O quê:**
  - ler `attachmentIds` do `history.state` e repassá-los a `suggestSquads` e `createSquadSession`;
  - remover `anexosParaOMotor`, `AnexoParaOMotor` e o `anexosRecusadosRef`;
  - `estadoDoAnexo` passa a considerar `chega` todo anexo `file` com `documentId`;
  - o handoff para a sala leva os `attachments` com o `documentId`.
- **Onde:** `features/aira-squad/TriageView.tsx`, `lib/anexos-da-sessao.ts`, `TriageView.test.tsx` e o teste de `anexos-da-sessao`.
- **Depende de:** W6 (formato do state) e W7.
- **Requisitos:** ANX-06, 20 (reload).
- **Pronto quando:**
  - [ ] unit: os ids chegam à sugestão e à criação; o reload com o mesmo `history.state` não reenvia arquivo; os testes que cobriam `anexosParaOMotor` foram trocados (sem apagar a cobertura do estado do anexo).
- **Testes:** unit. **Gate:** web.

---

## Tasks — Fechamento

### D1: Decisão, guia e runbook

- **O quê:**
  - **AD-35** em `apps/api-ai-squad/docs/decisions.md`: espaços separados; supera o alcance da lente do RAG-05/06 (AD-31); contexto dos anexos na cópia fixa do input;
  - atualizar `docs/rag-do-cliente.md`: upload octet-stream, SSE, etapas, resumo e os três objetos no S3;
  - runbook de deploy:
    - IAM (`s3:PutObject`, `AbortMultipartUpload`, `ListMultipartUploadParts`, `GetObject`, `DeleteObject` em `tenants/*/squad/*`);
    - regra de ciclo de vida `AbortIncompleteMultipartUpload` de 1 dia;
    - envs novas;
    - ordem: `v4_0017` → squad → gateway → web.
- **Onde:** `apps/api-ai-squad/docs/`.
- **Depende de:** todas as S, a G2 e as W.
- **Pronto quando:** [x] os documentos estão revisados e com links para a spec e o design.
- **Testes:** none. **Gate:** none.

### U1: UAT local

- **O quê:** no localhost, com squad, gateway e web e bucket na ministack ou LocalStack:
  1. anexar um PDF de cerca de 30 MiB e conferir o percentual, as etapas e "pronto";
  2. conferir no bucket os três objetos;
  3. enviar o desafio;
  4. a triagem sugere um squad coerente com o anexo;
  5. no `orch_llm_call`, a 1ª fase contém "Contexto dos documentos anexados";
  6. cancelar um upload no meio: `list-multipart-uploads` vem vazio;
  7. um `.png` mostra "formato não aceito";
  8. o chat do entregável não cita o anexo.
- **Depende de:** D1.
- **Requisitos:** critérios de sucesso da spec.
- **Pronto quando:** [ ] o roteiro passa e o resultado está registrado no topo deste arquivo.

---

## Desvios

**S0 (28/10), levantamentos:**
- **Checksum:** o único índice é `UNIQUE (dossier_id, checksum)` (`uq_orch_document_dossier_id_checksum`). O anexo tem `dossier_id NULL`, e o Postgres trata NULLs como distintos, então regravar o checksum não colide. Nada muda na S1.
- **`TextExtractor.extract(bytes)`:** o único consumidor é o `UploadAttachment` (`knowledge.py:154`). A S4 pode remover o método.
- **`/rag/search`:** é chamado só pelos testes do squad (`tests/unit/dossiers/test_rag_routes.py` e `tests/e2e/test_rag_corpus.py`), sem consumidor no web, nas APIs ou nos scripts. A S13 ajusta esses dois testes.

**Execução (28/10), desvios por task:**
- **G1:** o `headersTimeout` do `/squad` só conta depois do fim do corpo (medido no undici 7.29.0), então o upload não ganhou proxy próprio; `app.ts` intocado.
- **S1:** o `CHECK` de `content_type` (`text/plain`/`text/markdown`) ficou; o mime do original vai em `source_type`.
- **S3/S4:** num commit só (arquivos compartilhados). SSE-S3 só nas operações que criam objeto (`put_object`, `create_multipart_upload`); `attachment_keys` ficou em `domain/knowledge.py`.
- **S7:** `summarize` recebe `prompts: SummaryPrompts` (o carregador fica na infra); o map roda em paralelo (`gather`) e a concorrência fica no limiter da S8.
- **S8:** falhas pré-existentes vistas, de linha de base: `test_llm_call_context::test_every_known_operation_has_a_purpose` (`OP_TOOL`/`EMBEDDING`/`RERANK` fora de `KNOWN_OPERATIONS`) e `test_settings::test_run_engine_default_is_loop_and_accepts_graph`.
- **S12:** a busca nova se chamou `search_spaced` (o `search` antigo e o `priority` ficaram até a S15); `AttachmentSummaryView` ficou no domínio `dossiers`; o embedding da consulta é gerado 2x quando os dois espaços têm conteúdo (otimização futura).
- **S14:** o teste ficou em `tests/unit/orchestration/domain/`; `AttachmentSummary.status` é `str` (o domínio não importa `dossiers`); `ATTACHMENT_CONTEXT_MAX_CHARS` ficou para a S16.
- **W2:** o código `unreadable` ganhou o texto "não conseguimos ler o arquivo"; o `GET` só depois de 3 reconexões falhas; handler extra `onLost`; sem refresh de token no XHR (401 vira erro).
- **W3:** `ChipStatus` discrimina por `kind`; o `Progress` do `@aira/ui` não repassa `value` ao Radix (bug alheio), contornado com `aria-valuenow` no chip.
- **W6:** teste pré-existente vermelho em `HomeView.test.tsx` ("mostra o dropdown de modo no composer"), porque `RUN_MODE_TOGGLE_ENABLED=false` desde `57ddf1c6`; fora do escopo.
- **W7:** `anexos`/`onAnexosRecusados` ficaram `@deprecated` e ignorados até a W8; a chave de dedupe ganhou `::att=<ids>`; `suggestSquads` recebe `attachmentIds` como 5º parâmetro.
- **D1:** o runbook foi para `docs/deploy.md` (seção "Anexos da home"), que já é o padrão dos runbooks da v4; o `rag-do-cliente.md` aponta para ele.

---

## Validação pré-aprovação

### Granularidade

| Task | Escopo | Status |
| ---- | ------ | ------ |
| G1 | 1 teste de gateway (e, condicionalmente, 1 rota) | ✅ |
| S0 | levantamento | ✅ |
| S1 | 1 migration e o model | ✅ coeso |
| S2 | entidade e mapeamento | ✅ coeso |
| S3 | adaptador de storage e o helper de chaves | ⚠️ coeso, mesmo contrato |
| S4 | 1 adaptador | ✅ |
| S5 | 1 use case | ✅ |
| S6 | 1 rota, a exceção do middleware e settings | ⚠️ coeso: a rota precisa da exceção para ser testável |
| S7 | 1 serviço puro e os prompts | ✅ |
| S8 | 1 adaptador e a ligação | ✅ |
| S9 | 1 use case | ✅ |
| S10 | 2 rotas e o delete | ⚠️ coeso, mesmo recurso |
| S11 | ticket, gerador e 2 rotas | ⚠️ coeso: o SSE não roda sem o ticket |
| S12 | escopo e facade | ✅ coeso |
| S13 | 1 rota | ✅ |
| S14 | 1 módulo de domínio | ✅ |
| S15 | 1 porta e 1 ponte | ✅ |
| S16 | 1 use case | ✅ |
| S17 | 2 leitores do mesmo valor | ✅ coeso |
| S18 | 1 ferramenta | ✅ |
| S19 | 1 use case e o schema | ✅ |
| S20 | 1 teste | ✅ |
| S21 | 1 e2e | ✅ |
| G2 | 1 regra | ✅ |
| W1–W8 | 1 componente, helper ou hook cada | ✅ |
| D1 | documentação | ✅ |
| U1 | UAT | ✅ |

### Diagrama × "Depende de"

| Task | Depende de (corpo) | Diagrama | Status |
| ---- | ------------------ | -------- | ------ |
| G1 | — | Fase 0, sem seta | ✅ |
| S0 | — | Fase 0 | ✅ |
| S1 | S0 | S0 → S1 | ✅ |
| S2 | S1 | S1 → S2 | ✅ |
| S3 | S2 | S2 → S3 | ✅ |
| S4 | S2 | S2 → S4 | ✅ |
| S5 | S3 | S3 → S5 | ✅ |
| S6 | S5 | S5 → S6 | ✅ |
| S7 | S2 | S2 → S7 | ✅ |
| S8 | S7 | S7 → S8 | ✅ |
| S9 | S4, S6, S8 | S4/S6/S8 → S9 | ✅ |
| S10 | S9 | S9 → S10 | ✅ |
| S11 | S10 | S10 → S11 | ✅ |
| S12 | S2 | S2 → S12 | ✅ |
| S13 | S12, S0 | S12 → S13 (S0 na Fase 0) | ✅ |
| S14 | — | sem seta | ✅ |
| S15 | S12, S14 | S12 + S14 → S15 | ✅ |
| S16 | S15 | S15 → S16 | ✅ |
| S17 | S14 | S14 → S17 | ✅ |
| S18 | S15 | S15 → S18 | ✅ |
| S19 | S15 | S15 → S19 | ✅ |
| S20 | — | sem seta | ✅ |
| S21 | S11, S16, S17, S18, S19 | S16/S18/S19 → S21 (S11 e S17 de fases anteriores) | ✅ |
| G2 | S11 | S11 → G2 | ✅ |
| W1 | — | W1 [P] | ✅ |
| W2 | W1 | W1 → W2 | ✅ |
| W3 | — | W3 [P] | ✅ |
| W4 | W3 | W3 → W4 | ✅ |
| W5 | W2, W4 | W2 + W4 → W5 | ✅ |
| W6 | W5 | W5 → W6 | ✅ |
| W7 | — | W7 [P] | ✅ |
| W8 | W6, W7 | W6 + W7 → W8 | ✅ |
| D1 | todas | Fase 6 | ✅ |
| U1 | D1 | D1 → U1 | ✅ |

Paralelos que **não** podem rodar juntos por causa do banco: **S1, S2, S9, S11, S12 e S20**, que têm gate de integration. As tasks [P] da Fase 2 (S3, S4, S7, S14) são só unit.

### Testes co-localizados

| Task | Camada | Exige | A task diz | Status |
| ---- | ------ | ----- | ---------- | ------ |
| G1, G2 | gateway | unit | unit | ✅ |
| S0, D1 | sem código | none | none | ✅ |
| S1 | migration | integration | integration | ✅ |
| S2, S9, S12 | domínio e repositório | unit + integration | unit + integration | ✅ |
| S11 | use case, rota e Redis | unit + integration | unit + integration | ✅ |
| S3, S4, S5, S6, S7, S8, S10, S13–S19 | use case, adaptador, rota ou domínio | unit | unit | ✅ |
| S20 | consulta de repositório | integration | integration | ✅ |
| S21 | fluxo HTTP | e2e | e2e | ✅ |
| W1–W8 | web | unit (não de tela do Studio) | unit | ✅ |
| U1 | manual | UAT | UAT | ✅ |
