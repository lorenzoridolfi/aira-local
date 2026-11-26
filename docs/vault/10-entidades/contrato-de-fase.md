---
tipo: entidade
tags: [execucao, contrato, fase, v4]
aliases: [Contrato de fase, Contrato, Critério de conclusão, completion_criteria, fields]
data: 2026-11-02
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/orchestration/domain/workflow.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_plan.py
  - apps/api-ai-squad/app/modules/orchestration/domain/human.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/context_builder.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/prompts.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/prompts/session/generic_tasks.v1.json
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/mappers_catalog.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/own_models.py
  - apps/api-ai-squad/app/bootstrap/settings.py
  - apps/web/src/features/aira-squad/studio/lib/salvar-fases-v3.ts
  - apps/api-ai-squad/docs/decisions.md (C-5, AD-3, AD-24, AD-30)
---

# Contrato de fase

> [!abstract] Em uma frase
> O contrato de fase é a declaração, feita antes de a fase rodar, do que precisa existir para ela contar como cumprida. Na v4 ele ainda não existe como conferência: há um critério de conclusão em texto que só um dos motores lê, e a saúde da fase é medida pela contagem de respostas.

## Para que serve

A ideia (do PRD da plataforma) é simples: uma fase só fecha se entregou o que prometeu. Que campos a saída tem, quais são obrigatórios, quantas contribuições eram esperadas, que tamanho é aceitável. Se a saída não satisfaz, a fase não fecha, e o [[orquestrador]] não pode discordar. É a camada mais barata da [[verificacao]]: roda em toda fase e custa quase nada, porque é conferência mecânica.

Hoje a v4 entrega uma parte pequena disso. Esta nota diz o que existe e o que falta.

## Como funciona

### O que existe

| Peça | O que é | Quem lê | Estado |
|---|---|---|---|
| Critério de conclusão | um texto livre por fase | só o orquestrador do motor `loop`, como linha do prompt ("Critério de conclusão: …") | 💤 nenhuma tela edita; o motor das sessões não lê |
| Saúde da fase | respostas ok de esperadas, e se a consolidação deu certo | o [[artefato-de-fase]], o aviso de degradação do [[entregavel]] | ✅ |
| Tarefa genérica da forma | a tarefa padrão de cada [[forma-de-interacao]] (ex.: "Monte a matriz de decisão grade-completa…") | as lentes do motor `graph`, quando o assento não tem tarefa própria | ✅ é instrução no prompt, não conferência |
| Teto de palavras da lente | um número global do ambiente, 0 = sem teto | o prompt e o teto de saída de cada lente | 🟡 global, não por fase |
| Dentes do entregável | regras mecânicas sobre a matriz, as fontes e o mapa | a montagem do entregável, só com a verificação final ligada | ✅ mas no fim da sessão, não por fase |

### Onde mora o critério de conclusão

O critério vem de uma tabela própria da v4 (`orch_phase_settings`), escrita pela API do admin. Sem ela, cai no campo `gate` da fase. O mesmo campo `gate` também diz o **tipo** da pausa de validação (`framing`, `winner` ou revisão genérica): é um campo com dois usos (ver o callout).

O Squad Studio não mostra nem edita o critério. Ele lê o que o banco tem e devolve igual a cada gravação, para não apagar o valor.

### O que o motor antigo fazia e a v4 não porta

O motor antigo montava, para cada lente, um **contrato de saída** com unidades ("5 conceitos"), campos por unidade, notas, um exemplo preenchido, teto de palavras por unidade e a lista do que só o orquestrador escreve. Cada linha existia porque uma sessão real saiu errada sem ela. A estrutura que o admin da v4 grava não tem esses campos (`fields`, `units`, `inject`), e o motor `graph` aplica os defaults do motor antigo no lugar deles.

## Limites de hoje

| Peça do PRD | Hoje na v4 | Estado |
|---|---|---|
| Campos obrigatórios presentes | não conferido | 🎯 |
| Quantas contribuições eram esperadas | contado (respostas ok de esperadas), não bloqueia | 🟡 |
| Tamanho aceitável | teto global de palavras, só no prompt e no teto de tokens | 🟡 |
| A fase que não cumpre não fecha | toda fase fecha; a degradação vira aviso no entregável | 🎯 |
| Lacuna com origem nomeada (não produziu, produziu e foi rejeitada, o repertório não tinha) | não existe | 🎯 |
| Contrato de saída no prompt da lente (unidades, campos, exemplo) | do motor antigo | 🪦 |
| Critério de conclusão em texto | só no `loop` | 💤 |

## Relações

- [[fase]] e [[chaves-da-fase]]: onde o critério e o teto seriam declarados.
- [[artefato-de-fase]]: carrega a saúde da fase.
- [[verificacao]]: o contrato é a camada 1 dela.
- [[forma-de-interacao]]: dá a tarefa genérica que faz as vezes de contrato no prompt.
- [[orquestrador]]: no `loop`, o único leitor do critério.

> [!example]- Para devs e agentes de IA
> - **Critério.** `WorkflowStep.completion_criteria` = `orch_phase_settings.completion_criteria` → `squad_phase.gate` → `""` (`mappers_catalog.py:161`, C-5). Usado só em `context_builder.py:249` (motor `loop`). O `SessionPlan` do `graph` não tem o campo. Escrito pelo admin v1 (`SquadPhaseIn.completion_criteria`, AD-3, gravado por versão) e preservado pelo Studio (`salvar-fases-v3.ts`, `comOQueATelaNaoEdita`).
> - **`squad_phase.gate` com dois usos.** Fallback do critério no `loop` e `kind` do gate na sala (`domain/human.py`: `gate_kind` → `framing`, `winner` ou `review`). No `graph` também liga a orientação `auto_gate_guidance` quando falta `tasks.orchestrator_auto`.
> - **Teto.** `SPAWN_WORD_CAP` (default 0 = sem teto) entra no `lens_system` (`depth_cap`/`depth_free`) e no teto de tokens da lente (`spawn_max_tokens`: `min(SESSION_LLM_MAX_TOKENS, cap × 3 × SESSION_SPAWN_TOKEN_HEADROOM)`). `squad_phase.budget` não é teto de palavras na v4: é máximo de delegações no `loop` e é ignorado pelo `graph` (AD-24, D-9).
> - **Não portados** (AD-24, D-10): `fields`, `inject`, `units`, `unit`, `units_from` (`domain/session_plan.py`, docstring). O corte de métodos por fase é o único "contrato de entrada" autorado: `orch_phase_settings.inject_methods` (AD-30; ver [[chaves-da-fase]]).
> - **Saúde.** `PhaseArtifactContent.contributors_ok/contributors_total/phase_ok`; o entregável soma em `degradacao(...)` (`application/engine/deliverable/service.py`).
