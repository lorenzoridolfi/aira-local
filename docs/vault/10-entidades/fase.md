---
tipo: entidade
tags: [composicao, fase, v4]
aliases: [Fase, Fases, Processo, O processo, squad_phase, Etapa, WorkflowStep]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/domain/entities.py (SquadPhase, HumanReview)
  - apps/api-ai-squad/app/modules/admin/domain/acervo.py (convene, phase_vault_columns)
  - apps/api-ai-squad/app/modules/admin/domain/rules.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py (squad_phase, squad_phase_seat)
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/writer.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/schemas.py (PanelPhaseIn)
  - apps/api-ai-squad/app/modules/orchestration/domain/session_plan.py (PhaseSpec)
  - apps/api-ai-squad/app/modules/orchestration/domain/session_text.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/mappers_catalog.py
  - apps/api-ai-squad/docs/schema-mapping.md (3.2, MAP-1, MAP-2, MAP-4)
  - apps/api-ai-squad/docs/decisions.md (AD-3, AD-16)
  - apps/web/src/features/aira-squad/studio/compose/sections/PhaseSection.tsx
  - apps/web/src/features/aira-squad/studio/compose/sections/HumanInteractionChoice.tsx
  - apps/web/src/features/aira-squad/studio/plan/PlanContent.tsx
  - apps/web/src/features/aira-squad/studio/plan/ProcessDoors.tsx
  - apps/web/src/features/aira-squad/studio/lib/squad-ficha-v3.ts (faseParaFicha)
---

# Fase

> [!abstract] Em uma frase
> A fase é uma etapa do processo do squad: tem um nome, uma forma de interação, uma tarefa, os assentos do elenco que ela convoca e, se for o caso, uma parada para a validação humana.

## Para que serve

O processo de um squad é uma lista ordenada de fases. Cada fase responde quatro perguntas: **o que se faz** (a tarefa), **como** (a [[forma-de-interacao]]), **quem participa** (os assentos do elenco) e **se a pessoa valida antes de seguir** (a validação humana).

A fase pertence ao squad. Não existe fase solta numa biblioteca: quando o autor escolhe "Usar um processo que já existe", as fases daquele squad são copiadas para dentro deste, e editar a cópia não muda o original.

A fase chama **assentos**, não agentes nem papéis. Entre a fase e o elenco não há camada no meio: trocar quem senta num assento muda todas as fases que convocam aquele assento.

## Como funciona

```mermaid
flowchart LR
  F[["Fase"]]
  F --> N["Nome e ordem"]
  F --> T["Tarefa da fase<br/>e tarefa por assento"]
  F --> P["Quem participa<br/>assentos, todos, sintetizador ou ninguém"]
  F --> FI["Forma de interação"]
  F --> H["Validação humana<br/>nunca, manual, sempre"]
  F --> M["Métodos que as lentes recebem"]
```

| Peça | O que decide |
|---|---|
| Nome e ordem | a posição no processo. No [[opportunity-committee\|Comitê de Oportunidades]], "Clustering de Ideias" é a 4ª de 7 fases |
| Tarefa da fase | o pedido a quem participa; também é o objetivo que o orquestrador persegue na fase |
| Tarefa por assento | o pedido específico a uma pessoa da mesa, e a condução do orquestrador naquela fase |
| Quem participa | quais assentos a fase convoca: alguns, todos, o sintetizador ou ninguém |
| Forma de interação | como os participantes trabalham juntos: em paralelo, por pares, convergindo |
| Validação humana | se a sessão para depois desta fase |
| Métodos que as lentes recebem | quantos métodos do repertório vão junto: todos, nenhum ou até N |

### Três fases especiais

| Fase | Como se reconhece | Quem trabalha |
|---|---|---|
| **Triagem** | a primeira, sem participantes, ou na forma `frame-challenge` | só o orquestrador |
| **Síntese** | a última, na forma `synthesis`, sem participantes | o orquestrador escreve |
| **Fase de um agente só** | um assento só | aquele agente |

Fase sem participantes é normal: nela só o orquestrador trabalha.

### Quando a sessão roda

Na sessão, o [[orquestrador]] lê a fase, escolhe entre os assentos convocados quem de fato trabalha naquela rodada (a convocação) e consolida o que voltou. Cada fase fecha um [[artefato-de-fase]]. O detalhe está em [[03-execucao]] e [[contrato-de-fase]].

### A validação humana

A fase tem um campo que liga a validação humana. Na tela é o interruptor **"A fase tem validação humana (HITL)?"**, desligado por padrão. Ligado, a sessão para depois que a fase fecha, e a pessoa valida no chat. O comportamento inteiro (a pergunta do orquestrador, a aprovação com ajuste, a conversa no gate) está em [[validacao-humana]].

Quando alguém da fase pode usar um [[metodo]] que pede validação do usuário, o cartão sugere ligar, com o botão **Ligar validação**.

## O que a pessoa vê na tela

No bloco 3 do plano, **O processo**, a fila de fases fica à esquerda e o formulário da fase aberta à direita. Sem fases, o bloco diz **Sem fases ainda** e oferece **Usar um processo que já existe** e **Adicionar fase**. Com fases, um seletor no topo (**Processo do squad**) troca o processo inteiro, com a opção **Do zero**.

O formulário da fase tem, nesta ordem: o nome da fase, **Recebe da fase anterior**, **Tarefa da fase**, **Quem participa** (com o orquestrador na primeira linha e os botões **Definir tarefa** e **Definir condução** por pessoa), **Forma de interação**, o cartão **A fase tem validação humana (HITL)?**, **Métodos que as lentes recebem**, **Teto (palavras)**, **Quem escreve** e **O que esta fase produz**. O **Continuar** do bloco grava as fases no banco.

## Limites de hoje

| Peça | Estado | Nota |
|---|---|---|
| Nome, ordem, tarefa, tarefa por assento, participantes, forma | ✅ | Lidos pelo motor `graph` |
| Validação humana (`nunca` · `manual` · `sempre`) | ✅ | A pausa vem só do dado da fase; o modo Auto/Manual da sessão saiu |
| "A validação é obrigatória para o usuário" (`sempre`) | 💤 | O dado existe; o checkbox fica escondido na V1, então a tela só grava `nunca` ou `manual` |
| Métodos que as lentes recebem | ✅ | `null` = todos, `0` = nenhum, N = até N |
| Teto (palavras) | 🟡 | Grava `budget`. O motor `graph` (o padrão) ignora; o motor `loop` o lê como teto de delegações, não de palavras |
| Quem escreve | 🟡 | Grava `writer`, que o motor deriva e nunca lê como instrução |
| Critério de conclusão | 🟡 | Só pelo admin; só o motor `loop` lê. A tela preserva o valor ao salvar |
| O que esta fase produz, leitura da fase anterior | 🎯 | O corpo da fase na v4 não carrega campos de contrato nem torneiras de leitura; o motor aplica os padrões |
| Busca na web por fase | 🎯 | A tela mostra o globo por pessoa; a v4 não guarda |
| Modelo de fase reutilizável | 🎯 | Só a coluna `copied_from`; sem biblioteca de fases |

## Relações

- [[squad]]: o dono da fase; o processo vive dentro dele.
- [[assento]]: quem a fase convoca.
- [[chaves-da-fase]]: cada campo, com tela, banco, leitor e estado.
- [[forma-de-interacao]]: as primitivas e o que cada uma faz.
- [[validacao-humana]]: o que acontece quando a fase para.
- [[orquestrador]]: quem conduz e convoca.
- [[contrato-de-fase]] e [[artefato-de-fase]]: o que a fase entrega ao fechar.
- [[metodo]]: o repertório que chega às lentes e que pode sugerir a validação.
- [[01-autoria]] e [[03-execucao]]: onde a fase entra na composição e na sessão.

> [!example]- Para devs e agentes de IA
> **Tabela** `ai_crew.squad_phase`, PK `(squad_version_id, phase_id)`: `name`, `primitive`, `participants text[]` (forma v3, derivada dos assentos por `acervo.legacy_participants`), `tasks jsonb` (`{role_id | slug: texto}`, chaves especiais `orchestrator` e `orchestrator_auto`), `rounds`, `slots`, `artifact`, `variant`, `gate`, `hitl` (`nunca`|`manual`|`sempre`, NOT NULL), `ordinal`, `task`, `budget`, `consolidate`, `writer`. Colunas da `v4_0012`: `participants_all`, `includes_synthesizer`, `participation`, `checkpoint`, `gate_required`, `budget_words`, e as que o corpo não escreve (`inject_*`, `units*`, `per_unit`, `phase_level`, `field_notes`, `example`, `deliverable_blocks`, `rationale`, `copied_from`).
>
> **Quem a fase convoca**: `ai_crew.squad_phase_seat (squad_version_id, phase_id, seat_ordinal)` mais as flags `participants_all` e `includes_synthesizer` (D-2). No corpo, `SquadPhase.seat_ordinals`.
>
> **Extensão** `ai_crew.orch_phase_settings (squad_version_id, phase_id)`: `completion_criteria` (AD-3, EXEC-03), `inject_methods` (MET-09/MET-11, `v4_0009`), `max_delegations` (não escrito pelo admin). Só recebe linha quando um dos dois primeiros não é nulo; é apagada antes de `squad_phase` (FK RESTRICT).
>
> **Mapa da tela para o banco** (`PanelPhaseIn`, `faseParaFicha`): o interruptor HITL vira `hitl` (`true` → `manual`, `false` → `nunca`, `gate_required` → `sempre`); `phase_vault_columns` grava `participation` (`none`/`gate`), `gate_required` e `checkpoint = gate`.
>
> **Leitura no motor `graph`** (`session_catalog._phase` → `PhaseSpec`): lê `name`, `ordinal`, `primitive`, assentos, `tasks`, `rounds`, `variant`, `consolidate`, `gate`, `artifact`, `hitl` (`pauses` quando ≠ `nunca`, HITL-01) e `inject_methods`. Ignora `budget` (D-9 do motor, `phase_word_cap` usa `SPAWN_WORD_CAP`) e não lê `writer` como instrução (D-12). Valor desconhecido em `hitl` nunca pausa.
>
> **Leitura no motor `loop`** (`mappers_catalog.to_step`, schema-mapping 3.2): `goal` = `task` → `name` → `phase_id` (MAP-2); `completion_criteria` → `gate`; `max_delegations` → `budget` → default; `hitl` vai ao orquestrador como sinal (MAP-4).
>
> **Regras** (`rules._squad_problems`): `phase_id` sem repetição, fase não convoca assento inexistente, `budget` ≥ 0, `inject_methods` ≥ 0. O roteiro de chat só pode citar `phase_id` do próprio squad (🎯, AD-39, `docs/handoff-backend/41`).
>
> **Mescla do Studio** (AD-16): no `PUT /squad/studio/squads/{slug}`, `task`, `budget`, `consolidate`, `writer` e `completion_criteria` da fase de mesmo `phase_id` são mantidos; fase nova nasce sem eles; fase omitida sai. No caminho que a tela usa hoje (`PUT /squad/v1/squads/{slug}`), quem preserva é o front (`comOQueATelaNaoEdita`).
>
> **Armadilha**: o rótulo **Teto (palavras)** e a coluna `budget` não dizem a mesma coisa no motor `loop`. Ver [[chaves-da-fase]].
