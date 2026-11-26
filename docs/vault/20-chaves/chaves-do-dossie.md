---
tipo: chaves
tags: [chaves, dossie, conhecimento, v4]
aliases: [Chaves do dossiê, Campos do dossiê, Campos do documento]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py
  - apps/api-ai-squad/app/modules/admin/domain/entities.py (DossierBody, DossierSlice)
  - apps/api-ai-squad/app/modules/admin/domain/acervo.py (fontes)
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/v3_router.py
  - apps/api-ai-squad/app/modules/dossiers/infrastructure/persistence/models.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/own_models.py (expert_dossier_line*, orch_run_pin)
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py
  - apps/api-ai-squad/app/bootstrap/settings.py
  - apps/api-ai-squad/migrations/versions/20261022_v4_0012_acervo_aditivo.py
  - apps/api-ai-squad/migrations/versions/20261023_v4_0015_dossier_slice_removed.py
  - apps/api-ai-squad/docs/decisions.md (D-4, AD-10, AD-18)
  - apps/web/src/features/aira-squad/studio/lib/dossier-to-knowledge.ts
  - apps/web/src/features/aira-squad/studio/knowledge/KnowledgeDocPanel.tsx
---
# Chaves do dossiê

O [[dossie]] é uma pasta de documentos de referência; cada documento é um [[recorte]]. Tudo fica no acervo do Postgres (schema `ai_crew`), com versão por gravação. Edita-se no [[squad-studio]] e na Biblioteca, seção **Dossiês** (papel mjv-admin), ou pela API de admin. O motor lê o que o agente declarou no repertório dele e o que o assento permite.

Legenda: ✅ funciona · 🟡 parcial · 💤 existe e ninguém usa · 🎯 alvo · 🪦 saiu.

## O dossiê (a pasta)

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (identificador, não editável) | `dossier.slug` | motor, Studio, busca | ✅ | Endereço do dossiê e prefixo da citação (`slug/arquivo.md`). Em colisão com um do cliente, o do cliente vence (D-4) |
| **Nome do dossiê** | `dossier_version.name` | Studio | ✅ | Rótulo do card. Obrigatório na criação |
| **Descrição** | `dossier_version.description` | Studio | ✅ | Texto livre. Ausente é `null` |
| (fontes do dossiê) | `dossier_version.sources` (texto) e `sources_v2` (JSON) | Studio | 🟡 | Lista de citações. `sources_v2` guarda só `{"ref": ...}`: localizador, tipo, data e evidência se perdem |
| (texto de índice) | `dossier_version.index_body` | API | 💤 | Sumário em prosa. Nenhum consumidor no motor da v4 foi encontrado |
| (dono) | `dossier.tenant_id` | motor, busca | ✅ | `NULL` = compartilhado da MJV; preenchido = do cliente. O Studio cria só compartilhado |
| **Excluir** | `dossier.archived_at` | Studio, motor | ✅ | Dossiê arquivado some da leitura. Em uso por agente: 409 com `referenciado_por` |
| (estado da ingestão) | `orch_dossier_ingestion.status`, `total_bytes` | Studio, busca | ✅ | `INGESTING`, `READY` ou `FAILED`. Teto de `DOSSIER_MAX_BYTES` (5.242.880 bytes) na soma do que foi indexado |

## O documento (o recorte)

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| **Nome do documento** | `dossier_slice.filename` e `dossier_slice_version.slice` | motor, Studio, busca | ✅ | O que o agente declara e cita. É também o `title` do documento no índice de busca |
| **Tema** | (o dossiê do documento) | Studio | ✅ | Mostra a que dossiê o documento pertence; não é campo próprio |
| **Tags** | `dossier_slice_version.sources` | Studio | 🟡 | Na tela, cada fonte vira uma tag. Estruturada em `sources_v2`, só com `ref` |
| **Descrição** | (derivada) | Studio | ✅ | "Fontes: …" quando há fontes; senão "Fatia de {dossiê}". Não é gravada |
| texto (Preview ou Código) | `dossier_slice_version.body` | motor (`abrir_dossie`), busca, entregável | ✅ | O conteúdo. Até 45.000 caracteres por abertura (`DOSSIER_FILE_MAX_CHARS`), o resto chega cortado com `[…]` |
| (ordem) | `dossier_slice_version.ordinal` | Studio, motor | ✅ | Ordem na lista. Documento novo recebe o próximo (AD-10) |
| **Excluir** | `dossier_slice.removed_at` | motor, Studio | ✅ | Sai do acervo, o histórico fica (`v4_0015`). Declarado por agente: 409 |
| **Mover para…** | `dossier_slice.dossier_id` | Studio, motor | ✅ | Muda de pasta; 409 se o destino tem um documento com o mesmo nome |
| (versão publicada) | `dossier_slice.published_version_id` | motor | ✅ | O que uma sessão nova lê. A sessão em curso lê a versão fixada em `orch_run_pin` |

## Onde o agente e o squad apontam para o dossiê

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| Ficha do agente, linha de dossiê | `expert_dossier_line` (`dossier_id`, `purpose`, `ordinal`) | motor | ✅ | O que o agente **sabe consultar** e para quê. O propósito aparece no catálogo da lente |
| Ficha do agente, documentos da linha | `expert_dossier_line_slice` | motor | ✅ | Sem linha = o dossiê inteiro (todos os documentos publicados) |
| Agente usa dossiês | `expert_version.uses_dossiers` | motor | ✅ | Desligado, o agente não recebe catálogo de dossiê. Ver [[chaves-do-agente]] |
| Dossiê do assento | `squad_seat.dossier_id` | motor | ✅ | Restringe o agente às linhas daquele dossiê neste squad. Ver [[chaves-do-assento]] |
| (fixação na sessão) | `orch_run_pin` (`kind` `dossier` ou `dossier_slice`) | motor | ✅ | A versão que a sessão leu; a retomada lê a mesma |

## Limites de leitura (ambiente)

| Variável | Default | Para que serve |
|---|---|---|
| `DOSSIER_FILE_MAX_CHARS` | 45.000 | teto de uma abertura |
| `DOSSIER_AGENT_MAX_CHARS` | 100.000 | teto da soma das aberturas de uma lente |
| `DOSSIER_MAX_BYTES` | 5.242.880 | teto do dossiê no índice de busca e do texto extraído de um anexo |
| `SESSION_SPAWN_TOOLS` | `true` | `false` troca o catálogo pela pré-injeção do texto |
| `SESSION_TOOL_ROUNDS` | 4 | rodadas de ferramenta por lente |
| `DOSSIER_FULL_CONTEXT_MAX_TOKENS` | 30.000 | só no motor `loop`: até aqui o dossiê vai inteiro |

## O que o alvo prevê e não tem chave

| Peça | Estado | Nota |
|---|---|---|
| Fonte estruturada viajando até a citação | 🟡 | a coluna existe e é gravada só com `ref` |
| Índice de busca só com a versão vigente | 🎯 | hoje toda versão indexada fica até o documento sair |
| Estado de validação e âmbito por dossiê | 🎯 | só há `draft`/`published` por versão |
| Assistente que transforma documento em recorte canônico | 🎯 | a tela chama a extração de PDF/DOCX/PPTX/XLSX para texto (`/squad/v1/rag/extract-text`), que é 🎯 (`docs/handoff-backend/44` §3.4); não há corte em recortes |

🎯 = alvo nesta branch, ainda não existe no motor.

> [!example]- Para devs e agentes de IA
> - Corpo de escrita: `DossierBody(slug, name, description, sources, index_body, slices)` e `DossierSlice(filename, slice, ordinal, sources, body)` em `admin/domain/entities.py`. Versão nova de recorte quando `slice`, `sources`, `body` ou `ordinal` mudam (`content_differs`).
> - `sources_v2` = `acervo.fontes(sources)` = `[{"ref": s}]` (`admin/domain/acervo.py`); a `Fonte` completa do motor antigo (`localizador`, `tipo`, `data`, `capturado_em`, `evidencia_id`) não tem caminho de escrita na v4.
> - `PUT /squad/v1/dossiers/{slug}` substitui tudo e exige toda fatia existente presente; o domínio proíbe omitir fatia (por isso excluir e mover têm rota própria).
> - Studio ignora `x-customer-id` na lista de dossiês (AD-18); `/api/v1/admin/dossiers` com `x-customer-id` age na biblioteca do cliente.
> - Mapeamento tela ↔ dado: `dossier-to-knowledge.ts` (`dossierDocs`: `name = slice`, `category = pasta`, `tags = sources`).
