---
tipo: chaves
tags: [chaves, sessao, execucao, v4]
aliases: [Chaves da sessão, orch_run, Colunas do run, input do run]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/own_models.py
  - apps/api-ai-squad/app/modules/orchestration/domain/run.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_summary.py
  - apps/api-ai-squad/app/modules/orchestration/domain/services/run_limits.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/start_session.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/lease.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/repositories.py
  - apps/api-ai-squad/app/bootstrap/settings.py
  - apps/api-ai-squad/migrations/versions/ (v4_0001, v4_0002, v4_0005, v4_0016)
  - apps/api-ai-squad/docs/decisions.md (C-1, TD-4, AD-24, AD-28, AD-33, AD-35)
  - docs/handoff-backend/41-chat-da-sala-no-v4.md (trava, AD-38 e v4_0019 a criar)
  - docs/handoff-backend/43-chat-da-sessao-ate-o-run.md (linhagem e contexto, AD-44, AD-45, AD-48, v4_0021 e v4_0022 a criar)
---

# Chaves da sessão

A [[sessao|sessão]] é uma linha da tabela `ai_crew.orch_run`, o **run**. Ninguém edita essas chaves numa tela de autoria: elas nascem quando a pessoa pede a sessão (o desafio, o squad, os anexos), mudam enquanto o [[executor]] roda (estado, posse, uso, posição) e algumas mudam por ação da pessoa na sala (renomear, travar, interromper, refazer). Esta nota lista o que o run guarda, onde, quem lê e para quê. O que cada unidade de trabalho grava está em [[passo]].

Legenda: ✅ funciona · 🟡 parcial · 💤 existe e ninguém usa · 🎯 alvo, ainda não existe · 🪦 saiu. O motor desta branch é o da `develop` (até a AD-35 e a migration `v4_0017`); o que é 🎯 aqui tem spec em `docs/handoff-backend/`.

## Identidade e pedido

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (endereço da sala) | `orch_run.id` | sala, motor, chat | ✅ | UUID v7 gerado pela aplicação; é o `session_id` da tela |
| nome do squad no card | `orch_run.workflow_key` | sala, lista | ✅ | slug do [[squad]] pedido |
| (nenhum) | `orch_run.squad_id`, `orch_run.squad_version_id`, `orch_run.workflow_version` | motor | ✅ | a versão publicada do squad no momento do pedido; o run executa ESSA versão, mesmo que o squad mude depois |
| desafio | `orch_run.input.challenge` | motor, sala, lista, chat, relatório | ✅ | o texto que a pessoa escreveu; renomear reescreve só ele |
| (nenhum) | `orch_run.input.attachments` | lentes do motor `graph` (busca de anexos) | ✅ | ids dos [[anexo|anexos]] da sessão, conferidos e `READY` na criação |
| (nenhum) | `orch_run.input.challenge_context` | prompts das fases, do entregável e da triagem | ✅ | cópia fixa dos resumos dos anexos, composta uma vez na criação (AD-35); apagar o anexo depois não muda o run |
| (nenhum) | `orch_run.dossier_ids` | motor `loop` | 💤 | dossiês escolhidos no pedido; a sala sempre manda vazio |
| (nenhum) | `orch_run.client_request_id` | criação | ✅ | idempotência (`tenant:Idempotency-Key`) e reaproveitamento por `client_key` enquanto a sessão está viva |
| (nenhum) | `orch_run.tenant_id` | todos | ✅ | o cliente dono; escopo de toda leitura e chave da fila |
| (nenhum) | `orch_run.created_by`, `orch_run.created_by_name` | relatório de LLM, ledger de uso | ✅ | quem pediu (`sub` do token) e o nome de exibição (`v4_0005`) |
| (nenhum) | `orch_run.engine` | despacho | ✅ | `loop` ou `graph`, gravado na criação a partir de `RUN_ENGINE_DEFAULT` (default no código: `graph`); ver [[motor]] |
| data no card | `orch_run.created_at`, `updated_at`, `finished_at` | lista, fila | ✅ | `created_at` também ordena a fila |

## Estado e progresso

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| rótulo do card, aviso na sala | `orch_run.status` | todos | ✅ | `QUEUED`, `RUNNING`, `WAITING_HUMAN`, `COMPLETED`, `FAILED`, `CANCELLED`; a tela recebe `queued`, `running`, `awaiting`, `done`, `error`, `interrupted` |
| barra de fases | `orch_run.current_step_index` | motor, stream | ✅ | índice da fase corrente (base 0); igual ao número de fases quando falta só o entregável |
| "A sessão falhou: …" | `orch_run.error` | sala | ✅ | `{reason, message}`; razões: `max_steps_exceeded`, `max_total_tokens_exceeded`, `max_cost_exceeded`, `loop_detected`, `invalid_decision`, `max_step_attempts_exceeded`, `unrecoverable_error`, `workflow_unavailable`, `llm_provider_unavailable` |
| (nenhum) | `orch_run.version` | repositório | ✅ | contador otimista; toda gravação confere a versão lida |
| (nenhum) | `orch_run.usage` | limites, relatório | ✅ | tokens de entrada, saída e cache, custo em US$ e número de chamadas, somados passo a passo |

## Limites

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (nenhum) | `orch_run.limits.max_steps` | motor | ✅ | 50 (`DEFAULT_MAX_STEPS`); conta passos terminados (🎯 menos os copiados de outra versão, spec 43) |
| (nenhum) | `orch_run.limits.max_total_tokens` | motor | ✅ | 500.000 (`DEFAULT_MAX_TOTAL_TOKENS`); entrada mais saída |
| (nenhum) | `orch_run.limits.max_cost_usd` | motor | ✅ | US$ 5,00 (`DEFAULT_MAX_COST_USD`) |
| (nenhum) | `orch_run.limits.max_repeated_delegations` | motor `loop` | 💤 | 2; a mesma delegação pode acontecer 3 vezes, a 4ª vira `loop_detected` |
| (nenhum) | `orch_phase_settings.max_delegations` ou `squad_phase.budget` | motor `loop` | 💤 | delegações por etapa; default 5 (`DEFAULT_MAX_DELEGATIONS_PER_STEP`) |

Os limites são conferidos antes de cada chamada de modelo. Atingir é "valor maior ou igual ao limite", na ordem passos, tokens, custo. O entregável do motor `graph` não é cortado por limite (só por cancelamento): uma vez fechadas as fases, ele roda até o fim. A home não manda limites; só a API direta (`POST /api/v1/runs`) aceita `limits` no corpo.

## Posse, fila e trava

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (nenhum) | `orch_run.lease_owner` | executor | ✅ | quem está executando: `hostname:pid:uuid12`; nulo fora de `RUNNING` |
| (nenhum) | `orch_run.lease_expires_at` | executor, recuperação | ✅ | até quando a posse vale: 120 s (`LEASE_TTL_SECONDS`), renovada a cada 40 s; vencida, o run volta à fila |
| "Na fila · N à frente" | calculado (`RunRepository.queue_positions`) | lista, detalhe, stream | ✅ | sessões em andamento do cliente mais as `QUEUED` anteriores; 0 fora da fila |
| (nenhum) | índice `uq_orch_run_tenant_em_andamento` | banco | ✅ | no máximo uma `RUNNING` ou `WAITING_HUMAN` por cliente (`v4_0016`) |
| "Em edição por {nome}" | `orch_run.lock_sub`, `lock_name`, `lock_until` | sala, lista | 🎯 | trava por pessoa (`v4_0019`, a criar; spec 41 §3.1 a §3.3); 90 s de validade, renovada a cada 30 s; nulo ou vencida = livre |

## Versões e contexto acrescentado 🎯

Tudo nesta seção é 🎯 (AD-44, AD-45, AD-48; migrations `v4_0021` e `v4_0022`, a criar). A spec está em `docs/handoff-backend/43-chat-da-sessao-ate-o-run.md` §4.

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| versão do entregável | `orch_run.version_number` | sala, lista | 🎯 | 1 para a sessão da home; a próxima em cada refazer; única por linhagem (`v4_0022`) |
| (nenhum) | `orch_run.parent_run_id`, `orch_run.root_run_id` | sala, lista | 🎯 | de qual sessão concluída esta derivou e qual é a primeira da linhagem; ver [[linhagem]] |
| (nenhum) | `orch_run.derivation` | motor | 🎯 | `{tipo: sintese ou fase, desde_fase, instrucao}` |
| (nenhum) | `orch_run_step.copied_from_step_id` | limites, custo | 🎯 | passo copiado da versão anterior: não conta em limite nem em custo |
| mensagem aceita no chat | `orch_run_context.text`, `since_phase`, `ordinal`, `created_by` | motor `graph` | 🎯 | contexto acrescentado durante a execução; vale da primeira fase que ainda não começou em diante (AD-44); ver [[chat-da-sessao]] |

## Filhas do run

| Tabela | O que guarda | Nota |
|---|---|---|
| `orch_run_step` | cada unidade de trabalho | [[passo]] |
| `orch_artifact` | o conteúdo de cada passo (lente, fase, entregável, convocação, pergunta do gate) | [[artefato-de-fase]] |
| `orch_human_request` | a pausa aberta e a resposta | [[validacao-humana]] |
| `orch_chat` | as mensagens da sala; 🎯 com momento, destino e efeito (AD-43) | [[chat-da-sessao]] |
| `orch_run_context` 🎯 | o contexto acrescentado (AD-44) | [[chat-da-sessao]] |
| `orch_llm_call` (sem FK) | cada chamada ao modelo, ok ou erro, com o prompt | [[consumo-de-llm]] |

> [!example]- Para devs e agentes de IA
> - ORM em `infrastructure/persistence/own_models.py` (`OrchRun`, `OrchRunStep`, `OrchArtifact`, `OrchHumanRequest`, `OrchChat`; 🎯 `OrchRunContext`). Domínio em `domain/run.py` (`Run`, `RunLimits`, `Usage`, `RunError`; 🎯 `Derivation`). A trava, o contexto e a linhagem são 🎯 (specs `docs/handoff-backend/41` §4 e `43` §4).
> - Migrations: `v4_0001_baseline` (tabelas `orch_*`), `v4_0002_graph_engine` (`engine`), `v4_0005_llm_call_log` (`created_by_name`), `v4_0016_fila_por_tenant` (índice da fila), e, a criar, 🎯 `v4_0019_session_lock` (trava, AD-38), 🎯 `v4_0021_session_lineage` (linhagem, `copied_from_step_id`, `orch_run_context`, colunas novas de `orch_chat`; AD-43 a AD-45), 🎯 `v4_0022_lineage_version_unique` (AD-48). Nesta branch, como na `develop`, as migrations vão até `v4_0017`.
> - Chaves de `input` em `domain/session_summary.py`: `CHALLENGE_KEY="challenge"`, `ATTACHMENTS_KEY="attachments"`, `CHALLENGE_CONTEXT_KEY="challenge_context"`. `prompt_challenge(run.input)` junta desafio e contexto para os prompts; a lista, o título, o chat e o relatório leem só `challenge`.
> - Env (`app/bootstrap/settings.py`): `DEFAULT_MAX_STEPS` 50, `DEFAULT_MAX_TOTAL_TOKENS` 500000, `DEFAULT_MAX_COST_USD` 5.00, `DEFAULT_MAX_REPEATED_DELEGATIONS` 2, `DEFAULT_MAX_DELEGATIONS_PER_STEP` 5, `DEFAULT_MAX_TOOL_CALLS` 3, `LEASE_TTL_SECONDS` 120, `MAX_STEP_ATTEMPTS` 3, `RUN_ENGINE_DEFAULT` graph, `ATTACHMENT_CONTEXT_MAX_CHARS` 16000 (teto 20000). 🎯 `LOCK_TTL` vai ser constante de domínio (90 s, spec 41 §5), não env.
> - Regras do repositório (`repositories.py`): `UPDATE … WHERE id AND version [AND lease_owner] RETURNING version`; 0 linhas relê para escolher `NotFoundError`, `ConcurrentModificationError` ou `LeaseLostError`. O `RunRepository` nunca grava colunas de lease (nem, 🎯, as de trava).
> - `orch_run.squad_id` é derivado de `squad_version` na inserção. Dinheiro no JSONB é string decimal.
> - `usage.total_tokens` = entrada + saída; cache é um subconjunto da entrada e não soma.
