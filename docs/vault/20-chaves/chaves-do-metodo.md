---
tipo: chaves
tags: [repertorio, v4]
aliases: [Chaves do método, Campos do método, method_version, MethodIn]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/domain/entities.py
  - apps/api-ai-squad/app/modules/admin/domain/rules.py
  - apps/api-ai-squad/app/modules/admin/domain/acervo.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/schemas.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/reader.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/deliverable_catalog.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/mappers_catalog.py
  - apps/api-ai-squad/migrations/versions/20261021_v4_0009_phase_inject_methods.py
  - apps/api-ai-squad/migrations/versions/20261022_v4_0012_acervo_aditivo.py
  - apps/api-ai-squad/docs/decisions.md (C-4, AD-3, AD-17, AD-30)
  - docs/handoff-backend/40-estrutura-do-entregavel.md (AD-37, a criar: `generates` na lista)
  - docs/handoff-backend/44-compositor-ficha-e-cliente-no-v4.md (AD-42, a criar)
  - apps/web/src/features/aira-squad/studio/shelf/MethodDetailPanel.tsx
  - apps/web/src/features/aira-squad/studio/compose/sections/MethodsCutChoice.tsx
  - apps/web/src/features/aira-squad/studio/lib/studio-fixture.ts
  - apps/web/src/mocks/modulos-corpus.json
---

# Chaves do método

O [[metodo]] é a ficha de uma técnica de trabalho que um agente abre quando julga útil. Ele se edita no Squad Studio, aba **Métodos**: o detalhe tem **Tipo**, **Modos**, **Descrição** e o card inteiro na vista **Código**, onde o frontmatter e o corpo se editam juntos. Gravar cria versão nova publicada no acervo compartilhado; a sessão em andamento continua com a versão em que começou.

Legenda: ✅ funciona · 🟡 parcial · 💤 existe e ninguém usa · 🎯 alvo, ainda não existe · 🪦 saiu.

## A ficha

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (o slug, no card) | `method.slug` | todos; o repertório do agente e o cardápio da lente usam o slug | ✅ | Obrigatório, kebab. Com `x-customer-id`, a cópia do cliente vence no mesmo slug |
| Nome | `method_version.name` | Studio | ✅ | Obrigatório |
| Tipo | `method_version.kind` | Studio; o motor só usa a rubrica | ✅ | Obrigatório: `technique` (técnica), `framework`, `rubric` (rubrica da verificação) |
| Descrição | `method_version.description` | convocação (ao lado do "para quê"), Studio, motor `loop` | ✅ | Opcional |
| Modos | `method_version.modes` | Studio (a estante agrupa por modo); convocação como informação | 🟡 | `opening`, `inquiry`, `divergence`, `convergence`, `critique`, `synthesis`, `sequence`, `verification`. Não filtram nada no motor |
| Fontes | `method_version.sources` e `sources_v2` | Studio | ✅ | A string vira `{ref}` em `sources_v2` |
| Corpo do card (vista Código) | `method_version.body` | o agente, ao abrir o método; o juiz, quando é rubrica | ✅ | As instruções. O motor tira o frontmatter antes de entregar e corta em 6.500 caracteres por método |
| Aba Componentes · N | `method_version.gera` | Studio ("Trazidos por" na Estrutura, aba Componentes; a lista do banco ainda não traz o `generates`, que é 🎯, nota 40 §3.3), [[compositor]] 🎯 | 🟡 | Os componentes do entregável que a técnica sabe preencher. O motor não lê |
| (sem campo na estante) | `method_version.human_validation` (`{grau, motivo}`) | ninguém, na prática | 💤 | `sugerida` ou `obrigatoria`, com motivo não vazio. O Studio sugeriria a pausa na fase, mas lê a chave de `mocks/modulos-corpus.json`, que hoje não a tem. O motor nunca leu |
| (sem campo) | `method_visual_artifact` (pelo `visual_artifact_path`) | ninguém | 💤 | O artefato visual da técnica |
| (sem campo) | `orch_method_settings.output_schema` | motor `loop` | 🟡 | JSON Schema do resultado, `type: object`; vazio = `{"text": string}` |
| (sem campo) | `orch_method_settings.instructions` | motor `loop` | 💤 | Se existir, substitui o corpo no `loop`. O `graph` lê só o corpo |
| (sem campo) | `method_version.status`, `version`, `content_hash` | admin | ✅ | Conteúdo igual não cria versão |
| Arquivar | `method.archived_at` | listas, motor | ✅ | Não arquiva se um agente ou squad vigente o usa (409). Não existe excluir de vez |

## O vínculo com o agente

O método não sabe quem o usa. Quem liga é o repertório do [[agente]] ([[chaves-do-agente]]): `expert_method` com `purpose` (o "para quê" que a lente lê), `modes` e `ordinal`.

## O corte por fase

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| Métodos que as lentes recebem: **Todos** | `orch_phase_settings.inject_methods = NULL` (ou fase sem linha) | motor `graph` | ✅ | O padrão: o repertório inteiro no cardápio |
| **Nenhum** | `inject_methods = 0` | motor `graph` | ✅ | Sem a ferramenta de abrir método e sem bloco de métodos |
| **Até N** | `inject_methods = N` | motor `graph` | ✅ | Com ferramentas: o cardápio inteiro, até N aberturas. Na pré-injeção: os N primeiros pela ordem do repertório |

Detalhe em [[chaves-da-fase]] e [[04-injecao]].

## A rubrica

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| **Critério** (no bloco da verificação do squad) | `squad_method` com `link_kind='quality_gate_rubric'` → método de tipo `rubric` | juiz da [[verificacao]] | ✅ | O corpo publicado vai cru ao juiz. Ver [[chaves-da-verificacao]] |

> [!example]- Para devs e agentes de IA
> **Corpo de gravação** (`MethodIn`): `slug`, `name`, `kind`, `description`, `sources[]`, `modes[]`, `body`, `visual_artifact_path`, `generates[]`, `human_validation{degree, reason}`, `output_schema`. Regras em `admin/domain/rules.py` (`_method_problems`). Conversões em `admin/domain/acervo.py` (`fontes`, `human_validation_block`).
>
> **Rotas.** `/api/v1/admin/methods`; `/squad/v1/methods` (AD-17, lista nua; `generates` no item da lista é 🎯, AD-37, nota 40 R7); `GET /squad/v1/methods/{slug}/usage`. A ficha procura primeiro no cliente do `x-customer-id`; as escritas agem no compartilhado.
>
> **Leitura no motor.** `graph`: `session_catalog.py` (`SeatMethod`, `open_method`) e `phases/toolbox.py` (`abrir_metodo`, `method_limit_reached`). Rubrica: `deliverable_catalog.py` (`_rubric`). `loop`: `mappers_catalog.py`.
>
> **Divergências.** A skill de UX writing (`knowledge/library.md`, entrada de 18/09) ainda diz que o Salvar do método vale só na sessão do navegador; o front de hoje grava no banco (`use-studio-methods.ts`, toast "Método salvo"). O grafo antigo recusava modo do vínculo fora dos modos do método; a v4 não confere.
