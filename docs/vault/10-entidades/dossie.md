---
tipo: entidade
tags: [entidade, dossie, conhecimento, v4]
aliases: [Dossiê, Dossiês, dossier, pasta de documentos]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py
  - apps/api-ai-squad/app/modules/admin/domain/entities.py (DossierBody, DossierSlice)
  - apps/api-ai-squad/app/modules/admin/domain/scope.py
  - apps/api-ai-squad/app/modules/admin/domain/acervo.py (fontes)
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/v3_router.py
  - apps/api-ai-squad/app/bootstrap/admin_bridge.py (DossierSliceBridge)
  - apps/api-ai-squad/app/modules/dossiers/domain/dossier.py
  - apps/api-ai-squad/app/modules/dossiers/application/use_cases/curated_documents.py
  - apps/api-ai-squad/app/modules/dossiers/application/hybrid_search.py
  - apps/api-ai-squad/app/modules/dossiers/domain/chunking.py
  - apps/api-ai-squad/app/modules/dossiers/infrastructure/persistence/models.py
  - apps/api-ai-squad/app/modules/dossiers/interfaces/http/router.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py
  - apps/api-ai-squad/migrations/versions/20261022_v4_0012_acervo_aditivo.py
  - apps/api-ai-squad/migrations/versions/20261023_v4_0015_dossier_slice_removed.py
  - apps/api-ai-squad/docs/decisions.md (D-4, AD-8, AD-10, AD-18, AD-31, AD-35)
  - apps/api-ai-squad/docs/metodos-e-dossies.md
  - apps/api-ai-squad/docs/rag-do-cliente.md
  - docs/handoff-backend/44-compositor-ficha-e-cliente-no-v4.md (extract-text e leitura da aba do cliente, a criar)
  - apps/web/src/features/aira-squad/studio/lib/dossiers-api.ts
  - apps/web/src/features/aira-squad/studio/lib/dossier-to-knowledge.ts
---
# Dossiê

> [!abstract] Em uma frase
> O dossiê é uma pasta de documentos de referência sobre um assunto (um setor, uma regulação, um cliente) que os agentes consultam para falar com base em fato, e não em generalidade.

## Para que serve

Um agente sem material escreve o que "parece certo". O dossiê dá a ele fatos verificáveis: estrutura de um mercado, números, normas, atores. Cada agente diz no cadastro quais dossiês sabe consultar e para quê. Durante a [[sessao]], ele abre o que a tarefa pede e cita de onde tirou cada número.

O dossiê é o **todo** (a pasta). Cada arquivo dentro dele é um [[recorte]], que na tela se chama **documento**. Quem escreve dossiê é a MJV (o papel mjv-admin), no [[squad-studio]] ou pela API.

Existem dois donos possíveis:

| Dono | Quem vê | Exemplo |
|---|---|---|
| **MJV (compartilhado)** | todo cliente cujo squad usa o dossiê | um dossiê de setor financeiro |
| **Um cliente** | só aquele cliente | um dossiê com material de um banco específico |

## Como funciona

```mermaid
flowchart LR
  A["Studio ou API<br/>mjv-admin edita"] --> B[("Acervo<br/>dossiê + documentos<br/>com versão")]
  B --> C["Agente declara<br/>dossiê + propósito<br/>(+ documentos)"]
  B --> D["Índice de busca<br/>(RAG): cada versão<br/>de documento vira trechos"]
  C --> E["Na fase: a lente vê o catálogo<br/>e abre com abrir_dossie"]
  D --> F["Na fase: a lente busca<br/>com buscar_conhecimento"]
  E --> G["Texto da lente<br/>com [fonte: arquivo.md]"]
  F --> G
```

1. **Cadastro.** O mjv-admin cria o dossiê (nome, descrição, fontes, um texto de índice) e os documentos dele. Cada gravação gera uma versão nova; documento removido sai do acervo sem apagar o histórico.
2. **Repertório do agente.** O agente declara linhas "dossiê + propósito", com ou sem uma lista de documentos. Sem lista, vale o dossiê inteiro. O assento do squad pode restringir o agente a um dossiê só (ver [[assento]]).
3. **Indexação.** Toda versão nova de documento entra no índice de busca: o texto é cortado em trechos pelos títulos do Markdown e cada trecho ganha um vetor (embedding). Isso permite a busca por significado e por palavra.
4. **Uso na fase.** O caminho padrão é a lente receber um **catálogo** dos documentos que pode abrir e abrir só o que precisa (ferramenta `abrir_dossie`). Além disso, a lente pode **buscar** trechos nos dossiês do squad (ferramenta `buscar_conhecimento`, ver [[corpus-do-cliente]]).
5. **Citação.** O que a lente abriu fica registrado. No texto, número tirado de documento leva `[fonte: arquivo.md]`; suposição leva `[premissa: ...]`. A procedência está em [[05-procedencia]].

Quem decide o quê, em três camadas (o admin libera, o orquestrador convoca, o especialista abre), está em `docs/metodos-e-dossies.md` e em [[02-repertorio]].

### Compartilhado e do cliente

A leitura segue a regra D-4: cada cliente vê o acervo compartilhado mais o próprio. Se o cliente tem um dossiê com o mesmo identificador (slug) de um compartilhado, **o do cliente vence**. É assim que um cliente pode ter a sua versão de um dossiê sem mexer no da MJV.

## O que a pessoa vê na tela

- **Squad Studio, aba Dossiês** e **Biblioteca, Dossiês**: a grade de dossiês (cards). O card abre a lista de **documentos**; o documento abre com **Tema**, **Descrição**, **Tags** e o texto. Ações: **Criar dossiê**, **Adicionar documento**, **Enviar arquivo** (PDF, DOCX, PPTX, XLSX, MD, TXT vão virar texto no servidor; a tela existe, a extração no servidor é 🎯), **Renomear**, **Excluir**, **Mover para…**.
- Na ficha do dossiê, **Agentes que usam este dossiê**.
- Dossiê vindo de arquivo do repositório (origem `files`) aparece só para leitura; o escrito no painel (origem `panel`) é editável.
- Na **aba do cliente** do Studio, seção **Dossiês**: os documentos do cliente num card só (**Documentos de {cliente}**) e os dossiês da MJV que os squads dele leem (a tela existe; a rota dessa lista é 🎯). Ver [[camada-do-cliente]].

## Limites de hoje

Legenda: 🎯 = alvo nesta branch, ainda não existe no motor.

| O quê | Estado | Nota |
|---|---|---|
| Criar, editar, versionar dossiê e documento pelo Studio | ✅ | sempre no acervo compartilhado (AD-8, AD-18) |
| Extrair texto de PDF, DOCX, PPTX ou XLSX ao enviar arquivo para o dossiê | 🎯 | a tela existe; o motor é 🎯 (`docs/handoff-backend/44` §3.4) |
| Excluir e mover documento | ✅ | rotas próprias desde 23/10; documento declarado por agente não sai (409) |
| Dossiê de um cliente (`tenant_id` preenchido) | 🟡 | existe no banco e na API de admin com `x-customer-id`; o Studio não cria (as pastas do cliente estão desligadas em `recursos-da-camada.ts`) |
| Fonte estruturada (localizador, tipo, data, evidência) | 🟡 | a coluna `sources_v2` existe, mas a v4 grava só o texto da citação (`{"ref": ...}`); o resto se perde |
| Abrir documento pelo catálogo (`abrir_dossie`) | ✅ | caminho padrão, segue a versão fixada na sessão |
| Busca por trechos nos dossiês (`buscar_conhecimento`) | ✅ | só com `SESSION_SPAWN_TOOLS=true` (padrão) |
| Índice de busca guarda só a versão vigente | 🎯 | hoje cada versão vira um documento próprio no índice, e as antigas ficam até o documento sair do dossiê; a busca pode trazer texto de versão velha |
| Limite de 5 MB por dossiê no índice | 🟡 | conta a soma das versões indexadas; a remoção de documento não desconta (visto no código, não medido) |
| Marca de origem estruturada por afirmação gerada | 🎯 | a afirmação segue marcada em prosa (`[fonte: ...]`) |
| Recusa graciosa quando a busca não acha | 🟡 | a ferramenta responde "Nada relevante… declare premissa explícita"; não há recusa no entregável |

> [!note] Antes da v4
> No motor antigo o dossiê era um diretório em `crew_data/library/knowledge/dossiers/<slug>/` com um `INDEX.md`, e a fase cortava o repertório com `leitura.dossie`. Na v4 o dossiê mora no Postgres (`ai_crew.dossier*`) e o corte `leitura.dossie` não existe: o agente abre o que precisa dentro de um orçamento.

## Relações

- [[recorte]]: a peça do dossiê que o agente abre e cita.
- [[agente]] e [[chaves-do-agente]]: onde o repertório de dossiês é declarado.
- [[assento]]: pode restringir o agente a um dossiê no squad.
- [[corpus-do-cliente]]: o índice de busca onde os dossiês convivem com anexos e entregáveis.
- [[camada-do-cliente]]: o material do cliente que não é dossiê (diretrizes e documentos de contexto).
- [[02-repertorio]], [[04-injecao]], [[05-procedencia]]: as chains em que o dossiê aparece.
- [[chaves-do-dossie]]: os campos, um a um.
- Peça real: [[setor-financeiro]] (nota gerada do acervo antigo em 21/09).

> [!example]- Para devs e agentes de IA
> **Onde mora**
> - Identidade e versões: `ai_crew.dossier` (`slug`, `tenant_id`, `published_version_id`, `archived_at`), `ai_crew.dossier_version` (`name`, `description`, `sources`, `index_body`, `sources_v2`), `ai_crew.dossier_slice` (`filename`, `published_version_id`, `removed_at`), `ai_crew.dossier_slice_version` (`slice`, `sources`, `body`, `ordinal`, `sources_v2`). Tabelas em `admin/infrastructure/persistence/tables.py`.
> - Estado de ingestão no RAG: `ai_crew.orch_dossier_ingestion` (`status` `INGESTING|READY|FAILED`, `total_bytes`), domínio em `dossiers/domain/dossier.py`.
> - Repertório do agente (lido pelo motor): `expert_dossier_line` (`dossier_id`, `purpose`, `ordinal`) e `expert_dossier_line_slice` (sem linha = dossiê inteiro), criadas na `v4_0012`. O admin ainda grava também `expert_dossier`/`expert_dossier_slice` (dual write até a onda C). Restrição do assento: `squad_seat.dossier_id`.
>
> **Rotas**
> - Studio: `/squad/v1/dossiers` (lista nua, `PUT` substitui o dossiê inteiro), `GET|PUT /{slug}/slices/{filename}` (ler-mesclar-salvar, AD-10), `DELETE /{slug}/slices/{filename}`, `POST /{slug}/slices/{filename}/move`. Sempre acervo compartilhado (AD-18).
> - Admin: `/api/v1/admin/dossiers`, com `x-customer-id` age na biblioteca do cliente (`LibraryScope`, A-6).
> - RAG direto: `POST /api/v1/dossiers/{id}/documents` (só o dono escreve; compartilhado é 403), `GET /api/v1/dossiers/{id}`, `POST /api/v1/dossiers/{id}/search` (depuração).
> - Extração de arquivo para texto: `POST /squad/v1/rag/extract-text` (mjv-admin, nada é guardado; item 7.5 do diagnóstico da Flint). 🎯 A rota ainda não existe; spec em `docs/handoff-backend/44` §3.4, R28 e R29.
>
> **Ingestão.** `DossierSliceBridge.slices_changed` chama `AddCuratedDocuments`: um `orch_document` (`kind='dossier'`, `title` = filename) por versão nova, deduplicado por checksum, `reserve_bytes` contra `DOSSIER_MAX_BYTES` (5.242.880). `ForgetCuratedDocuments` apaga todos os documentos com aquele título quando o recorte sai ou muda de dossiê. Chunking por cabeçalho ATX (`split_markdown`, alvo 800 tokens, sobreposição 100, token = chars/4). Embedding Cohere (`SEARCH_PROVIDER=cohere`, `COHERE_EMBED_MODEL`).
>
> **Busca.** `HybridSearch`: vetor (HNSW cosseno, 30 candidatos) + texto (`tsvector` português, `websearch_to_tsquery`, 30 candidatos), RRF k=60 até 40, rerank Cohere até top-k; rerank que falha cai na ordem do RRF. `search` exige ao menos um dossiê (`require_dossier_ids`); `search_scope` exige tenant (`KnowledgeScope`).
>
> **Leitura pelo motor `graph`.** `SqlAlchemySessionMaterial.open_slice` resolve `'<slug>/<arquivo>'` com `visible_to` + `tenant_first` (D-4: o do cliente vence) e lê o corpo da versão fixada em `orch_run_pin` (`kind='dossier_slice'`); sem pin, a publicada. Orçamento: `DOSSIER_AGENT_MAX_CHARS` 100.000 e `DOSSIER_FILE_MAX_CHARS` 45.000.
>
> **Motor `loop`.** O orquestrador escolhe os dossiês da tarefa entre os do `POST /runs`; dossiê pequeno (até `DOSSIER_FULL_CONTEXT_MAX_TOKENS` 30.000) vai inteiro, grande vai em top-k trechos, com `search_dossier`.
>
> **Armadilhas**
> - AD-18 diz que excluir e mover documento "continuam sem rota"; o código tem as duas desde 23/10 (`v3_router.py`, `v4_0015`).
> - `docs/metodos-e-dossies.md` cita `expert_dossier`, `expert_dossier_slice` e `squad_expert.dossier_id`; o motor lê `expert_dossier_line*` e `squad_seat.dossier_id`.
> - O índice de busca não segue o pin da sessão: `abrir_dossie` lê a versão fixada, `buscar_conhecimento` lê todas as versões indexadas.
