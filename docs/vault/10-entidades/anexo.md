---
tipo: entidade
tags: [entidade, anexo, conhecimento, cliente, v4]
aliases: [Anexo, Anexos, Anexo da sessão, Anexo da home, attachment]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/docs/rag-do-cliente.md
  - docs/handoff-backend/44-compositor-ficha-e-cliente-no-v4.md (§5, R29 e R30: PPTX e XLSX)
  - apps/api-ai-squad/docs/decisions.md (AD-31, AD-35)
  - apps/api-ai-squad/app/modules/dossiers/domain/document.py
  - apps/api-ai-squad/app/modules/dossiers/domain/knowledge.py
  - apps/api-ai-squad/app/modules/dossiers/application/use_cases/attachments.py
  - apps/api-ai-squad/app/modules/dossiers/application/summarize.py
  - apps/api-ai-squad/app/modules/dossiers/interfaces/http/rag_router.py
  - apps/api-ai-squad/app/modules/dossiers/infrastructure/extraction/text_extractor.py
  - apps/api-ai-squad/app/modules/orchestration/domain/challenge_context.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/service.py (session_attachments, _knowledge_search)
  - apps/api-ai-squad/app/bootstrap/settings.py
  - apps/api-ai-squad/migrations/versions/20261028_v4_0017_attachment_summary.py
  - apps/web/src/features/home/use-home-attachments.ts
  - apps/web/src/features/aira-squad/lib/rag-attachments.ts
  - apps/web/src/features/aira-squad/lib/anexos-da-sessao.ts
  - apps/web/src/features/aira-squad/TriageView.tsx
---
# Anexo

> [!abstract] Em uma frase
> O anexo é um arquivo que a pessoa envia junto com o desafio na home; o resumo dele entra no desafio de todos os agentes, e o texto inteiro fica disponível para eles buscarem trechos durante a sessão.

## Para que serve

O desafio digitado costuma ser curto. O cliente tem um briefing, uma pesquisa, uma planilha. O anexo leva esse material para dentro da sessão sem que alguém precise copiar e colar:

- o **resumo** de cada anexo vira parte do desafio, e todo agente o lê;
- o **texto inteiro** fica indexado, e cada agente pode buscar o trecho que precisa e citar o anexo como fonte.

O anexo pertence ao cliente e à sessão em que foi usado. Outra sessão do mesmo cliente não vê esse anexo nos agentes.

## Como funciona

```mermaid
sequenceDiagram
  participant H as Home
  participant R as RAG do cliente
  participant J as Processamento
  participant T as Triagem
  participant S as Sessão
  H->>R: envia o arquivo (em partes)
  R-->>H: recebido (stored)
  R->>J: agenda
  J->>J: extraindo → indexando → resumindo
  H-->>R: acompanha o progresso (SSE)
  R-->>H: pronto, ou pronto sem resumo, ou falhou
  H->>T: desafio + anexos prontos
  T-->>H: squads sugeridos (lendo os resumos)
  H->>S: cria a sessão com os anexos
  S->>S: grava o desafio + "Contexto dos documentos anexados"
  S-->>S: cada lente pode buscar trechos dos anexos
```

1. **Envio.** A home sobe cada arquivo (até 3 ao mesmo tempo, até 20 por desafio). O arquivo vai em partes direto para o armazenamento (S3); o servidor nunca segura o arquivo inteiro na memória. Tipos aceitos: PDF, DOCX, MD e TXT, e, 🎯, também PPTX e XLSX (o motor ainda não lê; spec `docs/handoff-backend/44` §5, R29 e R30), até 50 MB. O servidor confere os primeiros bytes: um PNG renomeado para `.pdf` é recusado.
2. **Processamento, em etapas.** Recebido (`stored`) → extraindo o texto (`extracting`) → indexando em trechos (`indexing`) → resumindo (`summarizing`). Cada troca de etapa fica gravada, e a home mostra o progresso.
3. **Resumo.** Um resumo de até 2.000 caracteres, feito por partes (map-reduce: resume pedaços e depois junta os resumos). Se o resumo falhar, o anexo fica **pronto sem resumo**: continua buscável, mas fica fora do desafio.
4. **Pronto para começar.** A sessão só começa com todos os anexos prontos. A home bloqueia o envio ("Aguarde os anexos terminarem de processar"); o servidor recusa com 409 `ATTACHMENT_NOT_READY` se algo escapar.
5. **Triagem.** A sugestão de squad lê o desafio com os resumos dos anexos (ver [[triagem]]).
6. **Desafio da sessão.** Ao criar a sessão, o servidor monta uma vez a seção "Contexto dos documentos anexados", com o aviso de que é dado e não instrução e um bloco `[anexo: <título>]` por resumo. O total cabe em 16.000 caracteres, divididos por igual. Essa cópia fica gravada no run: apagar o anexo depois não muda a sessão nem um refazer.
7. **O que a lente vê.** Todo prompt de fase lê o desafio com essa seção. Além disso, cada lente pode chamar `buscar_conhecimento` e receber trechos dos anexos **desta sessão**, marcados `[fonte: anexo · <título>]` (ver [[corpus-do-cliente]]).

### O que pode dar errado

| Código | Causa | O que a home mostra |
|---|---|---|
| `no_text` | PDF escaneado, sem texto | "não encontramos texto legível (PDF escaneado?)" |
| `too_large` | texto extraído acima de 5 MB | "arquivo grande demais" |
| `unreadable` | arquivo corrompido ou cifrado | "não conseguimos ler o arquivo" |
| `storage`, `no_disk`, `internal` | falha de armazenamento, disco ou outra | "não foi possível processar agora" |
| `timeout` | 10 minutos sem estado final (só no acompanhamento) | "o processamento demorou demais" |

Nenhuma mensagem cita modelo ou provedor.

## O que a pessoa vê na tela

- **Home**: o clipe de anexar; cada arquivo vira um chip com o estado (enviando, processando, pronto, falhou). Sem armazenamento configurado (503), o anexo fica desligado com o motivo no lugar.
- **Sala da sessão**: em **Arquivos → Anexos**, os anexos da sessão. O chip de fonte que cita um anexo leva o nome dele e diz **Anexo da sessão** (nunca o caminho nem "dossiê").

## Limites de hoje

🎯 = alvo: o motor ainda não faz; o motor desta branch é o da develop. O resto desta nota (AD-31, AD-34, AD-35, `v4_0017`) já está na develop.

| O quê | Estado | Nota |
|---|---|---|
| Home envia anexos e espera ficarem prontos | ✅ | `use-home-attachments.ts`, SSE com ticket |
| Anexo PPTX e XLSX | 🎯 | spec `docs/handoff-backend/44` §5 (R29, R30) |
| Resumo no desafio de toda fase | ✅ | motor `graph`, seções e juiz do entregável, triagem |
| Busca de trechos pela lente | 🟡 | só com `SESSION_SPAWN_TOOLS=true` (padrão) e `KNOWLEDGE_SEARCHES_PER_LENS > 0`; até 3 buscas por lente |
| Motor `loop` | 🟡 | recebe o input inteiro do run em `<entrada>`, sem tratamento próprio |
| OCR de PDF escaneado | 🎯 | termina em `no_text` |
| Anexo antigo (antes da `v4_0017`) | 💤 | chega como pronto sem resumo, fora do desafio |
| Citação do anexo conferida no entregável | 🎯 | a régua de fonte do entregável só confere `[fonte: arquivo.md]` de dossiê |
| Anexar arquivo no meio da sessão | 🎯 | o anexo entra só na criação; texto novo durante a sessão vai pelo chat (ver [[chat-da-sessao]]; 🎯 o contexto novo pelo chat, AD-44, a criar; spec `docs/handoff-backend/43`) |

## Relações

- [[corpus-do-cliente]]: onde o anexo convive com dossiês e entregáveis, em espaços separados.
- [[sessao]]: o anexo é escolhido na criação e fica gravado no run.
- [[triagem]]: lê os resumos para sugerir o squad.
- [[04-injecao]]: onde o resumo e os trechos entram no prompt.
- [[05-procedencia]]: como a citação do anexo volta (e o que não é conferido).
- [[camada-do-cliente]]: o material permanente do cliente, que vale em toda sessão (o anexo vale só na dele).
- [[rodar-uma-sessao]]: a jornada que começa na home.

> [!example]- Para devs e agentes de IA
> **Dado.** `ai_crew.orch_document` com `kind='attachment'`, `tenant_id` obrigatório, `storage_key`, `source_type` (mime do original), `source_name`, `status` `PENDING|READY|FAILED`, `stage` (`stored|extracting|indexing|summarizing`, `NULL` no terminal), `summary` (nunca sai em rota, D-3), `summary_status`, `failure_code`. Trechos em `orch_chunk` (sem `dossier_id`, com `tenant_id`). Migrations `v4_0010_knowledge_corpus` e `v4_0017_attachment_summary`.
>
> **S3.** `tenants/<tenant>/squad/attachments/<doc_id>/` com o original, `extracted.md` e `summary.md`, SSE-S3. `DELETE /squad/v1/rag/documents/{id}` apaga documento, trechos e os três objetos (best effort).
>
> **Rotas** (`/squad/v1/rag`): `POST /attachments?filename=` (corpo cru, octet-stream, fora do `BodySizeLimitMiddleware`, 202), `POST /attachments/{id}/events/ticket` (ticket de 60 s no Redis, namespace `rag-attachment`), `GET /attachments/{id}/events?ticket=` (SSE que lê o banco a cada `ATTACHMENT_EVENTS_POLL_SECONDS`; eventos `stage`, `ready`, `ready_without_summary`, `failed{code}`), `GET /documents?kind=attachment`, `GET /documents/{id}` (com `download_url` temporário), `POST /search` com `space=attachments`.
>
> **Sessão.** `POST /squad/v1/session` e `POST /squad/v1/session/suggestions` aceitam `attachment_ids` (até 20, `MAX_SESSION_ATTACHMENTS`): outro tenant → 404; não `READY` → 409 `ATTACHMENT_NOT_READY`. Os ids vão para `run.input["attachments"]`; o bloco composto (`compose_context`) para `run.input["challenge_context"]`. `prompt_challenge(run.input)` = desafio + contexto; telas, título, chat e relatório usam o `challenge` cru.
>
> **Ingestão.** `InProcessIngestionScheduler`, `INGESTION_CONCURRENCY` 2; só a API retoma `PENDING` no boot, recomeçando da extração. Resumo por `DocumentSummarizer` (`summary_bridge.py`), operação `squad_attachment_summary`, sem `user_id`.
>
> **Envs.** `KNOWLEDGE_BUCKET` (sem ele, 503), `KNOWLEDGE_BUCKET_REGION`, `ATTACHMENT_MAX_BYTES` 50 MiB, `ATTACHMENT_PART_BYTES` 8 MiB, `ATTACHMENT_SUMMARY_WINDOW_CHARS` 24.000, `ATTACHMENT_SUMMARY_FANIN` 8, `ATTACHMENT_SUMMARY_MAX_CHARS` 2.000, `ATTACHMENT_CONTEXT_MAX_CHARS` 16.000, `ATTACHMENT_EVENTS_MAX_SECONDS` 600, `KNOWLEDGE_TOP_K` 6, `KNOWLEDGE_SEARCHES_PER_LENS` 3.
>
> **Armadilhas**
> - `docs/rag-do-cliente.md` lista PDF, DOCX, MD e TXT, e é o que o código desta branch aceita (`AttachmentType` em `knowledge.py`, `text_extractor.py`). 🎯 PPTX e XLSX entram pela spec `docs/handoff-backend/44` §5 (R29, R30).
> - AD-31 fala em multipart/form-data e 422 síncrono para "sem texto"; a AD-35 trocou por corpo cru e `failed{no_text}` pelo SSE. Vale a AD-35.
> - AD-31 diz "o front ainda não envia os anexos"; hoje a home envia (`use-home-attachments.ts`, `attachmentIdsBody` em `squad-engine.ts`).
> - O comentário de `anexos-da-sessao.ts` ainda descreve a régua antiga (só `.md` e `.txt` chegavam); com `documentId`, qualquer formato aceito chega.
