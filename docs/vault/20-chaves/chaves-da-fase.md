---
tipo: chaves
tags: [composicao, fase, chaves, v4]
aliases: [Chaves da fase, Campos da fase, squad_phase, orch_phase_settings]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/domain/entities.py (SquadPhase, HumanReview)
  - apps/api-ai-squad/app/modules/admin/domain/acervo.py (phase_vault_columns, convene)
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py (squad_phase, squad_phase_seat)
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/writer.py (_squad_edges)
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/schemas.py (PanelPhaseIn)
  - apps/api-ai-squad/app/modules/orchestration/domain/session_plan.py (PhaseSpec)
  - apps/api-ai-squad/app/modules/orchestration/domain/session_text.py (phase_word_cap)
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py (_phase)
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/mappers_catalog.py (to_step)
  - apps/api-ai-squad/migrations/versions/20261021_v4_0009_phase_inject_methods.py
  - apps/api-ai-squad/docs/schema-mapping.md (3.2, MAP-1, MAP-2, MAP-4)
  - apps/web/src/features/aira-squad/studio/compose/sections/PhaseSection.tsx
  - apps/web/src/features/aira-squad/studio/compose/sections/HumanInteractionChoice.tsx
  - apps/web/src/features/aira-squad/studio/lib/squad-ficha-v3.ts (faseParaFicha)
  - apps/web/src/features/aira-squad/studio/lib/salvar-fases-v3.ts (comOQueATelaNaoEdita)
---

# Chaves da fase

A [[fase]] é uma etapa do processo do squad. Cada fase é uma linha de `squad_phase` dentro de uma versão do squad, mais os assentos que ela convoca (`squad_phase_seat`) e uma extensão da v4 (`orch_phase_settings`). Edita-se no bloco 3 do plano, **O processo**: a fila de fases à esquerda, o formulário da fase aberta à direita, e o **Continuar** grava.

Legenda: ✅ funciona · 🟡 parcial · 💤 existe e ninguém usa · 🎯 alvo, ainda não existe · 🪦 saiu (só no motor antigo).

## Identidade e forma

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (a posição na fila) | `squad_phase.phase_id`, `ordinal` | motor, roteiro de chat 🎯 | ✅ | `phase_id` é a identidade; `ordinal` a ordem. O roteiro de chat vai citar fases pelo `phase_id` (🎯, AD-39, `docs/handoff-backend/41`) |
| Nome da fase | `squad_phase.name` | motor, sala | ✅ | Vazio: o motor usa o `phase_id` |
| **Forma de interação** | `squad_phase.primitive` | motor `graph` | ✅ | Ver [[forma-de-interacao]]. `frame-challenge` aparece como **Triagem** |
| (sem tela) | `squad_phase.rounds`, `variant` | motor `graph` | 🟡 | Rodadas e variante da forma; só pela vista Code |
| (sem tela) | `squad_phase.consolidate` | motor `graph` | ✅ | Como o resultado se consolida; vazio = o orquestrador sintetiza |
| (sem tela) | `squad_phase.artifact` | entregável (âncora de fonte) | 🟡 | Nome do rastro da fase |
| (sem tela) | `squad_phase.slots` | ninguém na v4 | 💤 | Semântica do motor antigo |

## Tarefa e participantes

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| **Tarefa da fase** | `squad_phase.task` | motor (objetivo da fase) | ✅ | Vazio: o objetivo vira o nome da fase |
| **Definir tarefa** → **Tarefa específica** (por pessoa) | `squad_phase.tasks[<slug ou assento>]` | lente daquele assento | ✅ | Procura primeiro pelo agente, depois pelo assento |
| **Definir condução** → **Condução específica** (linha do orquestrador) | `squad_phase.tasks["orchestrator"]` | orquestrador | ✅ | A condução nesta fase |
| (sem tela) | `squad_phase.tasks["orchestrator_auto"]` | orquestrador | 💤 | Condução sem a pessoa; o modo Auto saiu da sala |
| **Quem participa** | `squad_phase_seat`, `squad_phase.participants_all`, `includes_synthesizer` | motor (convocação) | ✅ | Assentos por número, ou todos, ou o sintetizador. Vazio = fase só do orquestrador |
| (forma antiga, derivada) | `squad_phase.participants` | motor `loop` | 🟡 | Lista por papel; escrita a partir dos assentos |
| **Métodos que as lentes recebem** | `orch_phase_settings.inject_methods` | motor `graph` | ✅ | `null` = todos, `0` = nenhum, N = até N, escolhidos pela lente |

## Validação humana

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| **A fase tem validação humana (HITL)?** | `squad_phase.hitl` (`nunca` · `manual` · `sempre`) | motor, sala | ✅ | Desligado = `nunca`. Ligado = `manual`: a sessão para depois da fase. Comportamento em [[validacao-humana]] |
| **A validação é obrigatória para o usuário** | `squad_phase.hitl = sempre`, `gate_required` | motor | 💤 | Escondido na V1; para igual a `manual` |
| **Ligar validação** (sugestão) | (grava `hitl`) | Studio | ✅ | Aparece quando alguém da fase pode usar um [[metodo]] com validação do usuário |
| (espelho) | `squad_phase.participation`, `checkpoint` | ninguém | 💤 | Forma do vault: `none`/`gate` e o rótulo do `gate` |
| (sem tela) | `squad_phase.gate` | motor (condução da fase com parada) | 🟡 | Rótulo curto do ponto de decisão (`framing`, `winner`) |

## Teto, escrita e conclusão

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| **Teto (palavras)** | `squad_phase.budget` (e `budget_words`) | motor `loop`, como teto de **delegações** | 🟡 | O motor `graph`, o padrão, ignora; o teto de palavras vem da configuração `SPAWN_WORD_CAP`. Vazio, o campo mostra um traço |
| **Quem escreve** | `squad_phase.writer` | ninguém como instrução | 🟡 | O motor deriva quem escreve; o campo é rastro |
| (sem tela; só admin) | `orch_phase_settings.completion_criteria` | motor `loop` | 🟡 | Critério de conclusão; vazio cai no `gate`. A tela preserva ao salvar |
| (sem tela) | `orch_phase_settings.max_delegations` | motor `loop` | 💤 | Ninguém grava |

## O que a tela mostra e a v4 não guarda

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| **Recebe da fase anterior** | colunas `inject_*` (só backfill) | ninguém | 🎯 | A gravação da v4 não escreve as torneiras de leitura; o motor aplica os padrões |
| **O que esta fase produz** | colunas `field_notes`, `example`, `per_unit`, `phase_level`, `deliverable_blocks` (só backfill) | ninguém | 🎯 | Campos do contrato; ver [[contrato-de-fase]] |
| Globo da linha (**Definir busca na web**) | não existe | ninguém | 🎯 | Busca na web por pessoa e fase |
| Modelo de fase | `squad_phase.copied_from` | ninguém | 🎯 | Sem biblioteca de fases |

> [!example]- Para devs e agentes de IA
> **Gravação** (`writer._squad_edges`): por fase, `squad_phase` com `participants = acervo.legacy_participants(p, seats)` e `**acervo.phase_vault_columns(p)` (`participants_all`, `includes_synthesizer`, `participation`, `gate_required`, `checkpoint = gate`, `budget_words = budget`); `orch_phase_settings` só quando `completion_criteria` ou `inject_methods` não é nulo; `squad_phase_seat` por `seat_ordinals`. As demais colunas da `v4_0012` não são escritas pela gravação.
>
> **Tela → corpo** (`PanelPhaseIn.merged_into`): `hitl: bool` + `gate_required` → `HumanReview`; `seat_ordinals` ausente → `acervo.convene(phase, participants, seats)` traduz nomes em assentos (por slug de agente ou por papel); `inject_methods` só substitui quando a chave vem (`null` explícito volta a "todos").
>
> **Caminho que a tela usa hoje**: `PUT /squad/v1/squads/{slug}` com a ficha inteira (`faseParaFicha`), depois de um `GET` fresco; `comOQueATelaNaoEdita` mescla por `phase_id` o que a tela não edita (`completion_criteria` e outros) para não gravar nulo. `budget` é arredondado para inteiro.
>
> **Leitura**: motor `graph` em `session_catalog._phase` → `PhaseSpec` (sem `budget`, sem `writer`, sem `completion_criteria`); motor `loop` em `mappers_catalog.to_step` (`goal = task → name → phase_id`, `completion_criteria → gate`, `max_delegations → budget → DEFAULT_MAX_DELEGATIONS_PER_STEP`, `hitl` como sinal, MAP-4).
>
> **Regras**: `phase_id` único na versão; fase não convoca assento fora do elenco; `budget ≥ 0`; `inject_methods ≥ 0`. Publicar exige ao menos uma fase. 🎯 A linha do roteiro de chat com `fase` vai aceitar só `phase_id` do próprio squad (`chat_script_problems`, AD-39, `docs/handoff-backend/41`).
>
> **Front**: forma da fase em `compose/primitives.ts` e `FormaChoice.tsx`; HITL em `HumanInteractionChoice.tsx` (o checkbox de obrigatória atrás de `RUN_MODE_TOGGLE_ENABLED`); sugestão de validação em `lib/validacao-humana.ts`.
