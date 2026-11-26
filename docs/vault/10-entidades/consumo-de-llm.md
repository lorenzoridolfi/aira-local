---
tipo: entidade
tags: [execucao, custo, llm, v4]
aliases: [Consumo de LLM, Custo de IA, Ledger de uso, Log de chamadas, Relatório de LLM, Exportar relatório de LLM, orch_llm_call]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/docs/decisions.md (AD-27, AD-28, AD-29)
  - docs/handoff-backend/45-provedor-anthropic-e-avaliacao-de-qualidade.md (AD-46 a criar)
  - apps/api-ai-squad/app/bootstrap/container.py
  - apps/api-ai-squad/app/bootstrap/settings.py
  - apps/api-ai-squad/app/bootstrap/search_call_log.py
  - apps/api-ai-squad/app/shared/application/llm_usage.py
  - apps/api-ai-squad/app/shared/application/llm_call_context.py
  - apps/api-ai-squad/app/modules/orchestration/application/ports/outbound/llm.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/llm/usage_reporting.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/llm/call_logging.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/llm/system_logging.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/llm/pricing.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/cache/llm_rate_limiter.py
  - apps/api-ai-squad/app/modules/orchestration/application/reports/llm_usage_report.py
  - apps/api-ai-squad/app/modules/orchestration/domain/services/run_limits.py
  - apps/api-ai-squad/migrations/versions/20261016_v4_0005_llm_call_log.py
  - apps/api-ai-squad/migrations/versions/20261016_v4_0006_llm_call_prompt.py
  - apps/web/src/features/aira-squad/library/SquadSessionsActivity.tsx
  - .specs/features/api-ai-squad-v4-llm-usage/
  - .specs/features/api-ai-squad-v4-relatorio-uso-llm/
  - .specs/features/api-ai-squad-v4-exportar-relatorio-llm/
---

# Consumo de LLM

> [!abstract] Em uma frase
> Toda chamada que a plataforma faz a um modelo de IA fica registrada duas vezes: no livro de custos da plataforma (o api-app) e no log de chamadas do próprio serviço de squads, que vira um relatório por sessão só para a MJV.

## Para que serve

A plataforma paga cada chamada ao modelo. A MJV precisa saber quanto cada cliente, cada sessão e cada tipo de trabalho gasta, e precisa poder auditar o que foi pedido ao modelo e o que ele respondeu. O cliente não precisa nem deve ver nada disso.

**Regra de negócio: nunca expor a LLM ao cliente.** Nome do modelo, provedor, deployment e mensagem de erro do provedor não aparecem em tela, resposta de API ou relatório que o cliente receba. O motivo é de segurança: o nome do modelo e do endpoint entrega ao cliente um mapa do que atacar. Na tela, o produto fala de **nível de raciocínio** (Rápido, Equilibrado, Profundo), nunca de modelo.

Três usos:

1. **Custo por cliente.** O livro de custos do api-app soma o gasto da plataforma inteira, com os squads ao lado das outras ferramentas.
2. **Auditoria da sessão.** O log de chamadas guarda cada pedido e cada resposta, para explicar um entregável ou investigar um erro.
3. **Freio.** Cada sessão tem um teto de passos, de tokens e de dólares. Passou, a sessão para.

## Como funciona

> [!info] Legenda de branch
> 🎯 = alvo: o motor ainda não faz; o motor desta branch é o da develop (até a AD-35 e a `v4_0017`). O ledger, o log de chamadas e o relatório (AD-27 a AD-29) já estão na develop.

```mermaid
flowchart LR
  CALL["Chamada do motor,<br/>triagem, chat, Studio"] --> SYS["Log de sistema<br/>(só tamanhos)"]
  SYS --> LOG["Log de chamadas<br/>orch_llm_call"]
  LOG --> LEDGER["Livro de custos<br/>api-app"]
  LEDGER --> PROV["Provedor<br/>(Azure, LiteLLM, Claude, fake)"]
  LOG -. "relatório da sessão" .-> REP["Exportar relatório de LLM<br/>(só MJV)"]
```

Cada chamada atravessa três camadas antes de chegar ao provedor. Nenhuma delas derruba a chamada se falhar: o registro é tentado, e o trabalho segue.

**O livro de custos (ledger).** Para cada resposta bem-sucedida, o serviço manda um evento ao api-app com cliente, usuário, sessão, tipo de trabalho, provedor, modelo e tokens. O tipo de trabalho (`operation`) sai de quem chamou:

| Quem chamou (`LlmCallRole`) | `operation` no ledger | O que é |
|---|---|---|
| `orchestrator` | `squad_orchestration` | o [[orquestrador]]: convocar, enquadrar, consolidar, decidir |
| `participant` | `squad_spawn` | a contribuição de um especialista (lente); no debate, `squad_round_robin` |
| `synthesis` | `squad_synthesis` | estruturar o [[entregavel]] |
| `judge` | `squad_quality_gate` | o juiz da [[verificacao]]; a checagem de fontes vira `squad_grounding` |
| `chat` | `squad_chat` | responder no [[chat-da-sessao]] |
| `triage` | `squad_triage` | a [[triagem]] |
| `authoring` | `squad_studio_experts` | ajuda de autoria no [[squad-studio]]; 🎯 vai incluir o modo completar do Sugerir squad (AD-49, a criar; spec `docs/handoff-backend/44`) |

O código conhece ainda `squad_attachment_summary` (o resumo de um [[anexo]]) e, 🎯, vai conhecer `squad_studio_roteiro` (o Studio escreve o [[roteiro-de-chat]]; spec `docs/handoff-backend/41`) e `squad_studio_compose` (spec `docs/handoff-backend/44`) (o Studio propõe um squad no modo compor; completar os assentos vagos é `squad_studio_experts`, e o modo completo não chama a IA). Esses nomes são estáveis: mudar um parte o histórico do api-app em dois.

**O log de chamadas.** Sempre ligado, em todo provedor, inclusive o falso. Uma linha por chamada, com sucesso ou erro, guardando o texto exato enviado, as mensagens, a resposta, o modelo, os tokens, a latência, o motivo em português ("Contribuição de um especialista (lente)", "Sugerir squads para o desafio"), o cliente, o usuário e a sessão. Também entram linhas que não são chamada ao modelo: cada ferramenta que o modelo pede (`squad_tool`) e cada busca no conhecimento (`squad_embedding`, `squad_rerank`, sem gravar os vetores).

**O relatório.** Do log sai um relatório em Markdown por sessão, com índice e a linha do tempo de cada chamada, prompt e resposta abertos. Ele inclui a sugestão da triagem que antecedeu a sessão. Duas versões:

| Versão | Quem tem | O que mostra |
|---|---|---|
| Do operador | quem roda o script com acesso ao banco | tudo, inclusive modelo e erro completo |
| Exportada pela tela | só o `mjv-admin` | sem modelo, sem deployment, e o erro reduzido ao tipo |

**O preço.** O custo em dólar de cada chamada sai de uma tabela de preços (`MODEL_PRICING`): por milhão de tokens de entrada, de entrada em cache e de saída, chave a chave por deployment ou modelo. O custo soma no uso da sessão e é ele que o teto de dólares compara.

**O teto por sessão.** Antes de cada passo o [[motor]] confere três limites. O padrão é 50 passos, 500 mil tokens e US$ 5,00; a sessão pode trazer valores menores. 🎯 Passo copiado de uma versão anterior não vai contar (ver [[linhagem]]; spec `docs/handoff-backend/43`). Detalhe em [[chaves-da-sessao]].

**A fila de chamadas.** Um limitador segura quantas chamadas ao modelo rodam ao mesmo tempo (10 por padrão). Com Redis, o limite vale para todas as instâncias juntas; sem Redis, cada instância respeita o seu.

## O que a pessoa vê na tela

O cliente não vê nada de consumo.

O `mjv-admin`, em **Sessões**, abre o menu ⋮ do card de uma sessão e escolhe **Exportar relatório de LLM**. O navegador baixa `relatorio-llm-<data>-<id>.md`. Para quem não é `mjv-admin` o item não aparece. Falha genérica: "Não foi possível exportar o relatório. Tente novamente."

## Limites de hoje

| Item | Estado | Nota |
|---|---|---|
| Ledger no api-app para Azure e LiteLLM | ✅ | o `fake` não publica |
| Ledger com o provedor Claude (`anthropic`) | 🎯 | AD-46, a criar; spec `docs/handoff-backend/45` |
| Log de chamadas sempre ligado, com ferramentas e buscas | ✅ | |
| Relatório exportável sem expor o modelo | ✅ | |
| Custo em dólar no log de chamadas | 🎯 | `orch_llm_call` não tem coluna de custo; o relatório e a avaliação calculam pelos tokens |
| Custo no relatório exportado | 🎯 | o relatório traz tokens e latência, não dólar |
| Retenção automática do log | 🎯 | o log cresce sem limpeza (RL-21) |
| Renomear a sessão e achar a sugestão da triagem | 🟡 | renomear reescreve o desafio, e o relatório deixa de casar a sugestão |
| Painel de consumo na tela | 🎯 | só o arquivo Markdown |

## Relações

- [[motor]] e [[passo]]: quem mais chama o modelo.
- [[chaves-da-sessao]]: onde ficam os limites da sessão.
- [[triagem]], [[chat-da-sessao]], [[squad-studio]]: chamadas fora da execução.
- [[avaliacao-de-qualidade]]: mede custo e qualidade por rodada.
- [[mapa-do-codigo]]: provedores e configuração.

> [!example]- Para devs e agentes de IA
> **Cadeia de decorators** (`container.py`): `SystemLoggingLlmGateway(CallLoggingLlmGateway(UsageReportingLlmGateway(provedor)))`. O `UsageReporting` só entra com `API_APP_INTERNAL_URL` (ou `CREW_API_APP_INTERNAL_URL`, ou `API_APP_URL`) definida; `Settings` exige a URL para todo provedor real, então só o `fake` roda sem ledger.
>
> **Ledger (AD-27).** `POST {url}/internal/llm-usage` → `llm_usage_events` do api-app. `ApiAppUsagePublisher` (`infrastructure/usage/api_app_publisher.py`): fila de 1000, 3 tentativas em erro transitório, breaker 5/30 s, timeout 2 s, drena 3 s no shutdown. `event_key = <provider>:<response.id>`. `provider` por `LLM_PROVIDER`: `azure`, `litellm` e, 🎯 (AD-46, spec 45), `anthropic`. Identidade por `ContextVar` (`app/shared/application/llm_usage.py`, `usage_scope`): na sessão, `tenant_id` do run, `user_id` = `created_by` se for UUID, `correlation_id` = id do run; triagem, chat e Studio abrem correlação própria. Chamada sem escopo loga `usage_scope_missing` e não publica.
>
> **Log (AD-28).** Tabela `ai_crew.orch_llm_call` (`v4_0005`, `v4_0006`): `tenant_id`, `correlation_id`, `run_id` (sem FK, sobrevive ao delete da sessão), `operation`, `call_role`, `purpose`, `model`, `prompt`, `input`, `output`, `status` (`ok` ou `error`), `error`, `input_tokens`, `output_tokens`, `latency_ms`, `user_id`, `user_name`, `challenge_digest`. Chamada sem escopo grava `tenant_id = "unscoped"`. Gravação agendada fora do slot do limitador, 3 tentativas, fail-open (`llm_call_log_failed`). Um só `ScheduledCallRecorder` serve o gateway, as ferramentas dos dois motores e a busca (`bootstrap/search_call_log.py`). Contexto da chamada em `app/shared/application/llm_call_context.py` (`call_context`, `PURPOSE_BY_OPERATION`).
>
> **Relatório (AD-29).** `GET /squad/v1/session/{id}/llm-report` → `text/markdown` com `Content-Disposition: attachment`. Só `mjv-admin` (403 para os outros), outro tenant → 404, sem chamadas → 404. Render puro em `application/reports/llm_usage_report.py`, com `for_client=True` na rota. Script do operador: `uv run python -m scripts.llm_usage_report --session <run_id>` (só `DATABASE_URL`, imprime no stdout). A sugestão de squads se liga à sessão por `challenge_digest` + tenant + usuário, até 24 h antes.
>
> **Preço.** `MODEL_PRICING` é JSON `{"<deployment>": {"input_per_million", "cached_input_per_million", "output_per_million"}}` (`infrastructure/llm/pricing.py`, `PriceTable`). Deployment ausente custa 0 e avisa uma vez no log: aí o teto de custo não dispara. No `anthropic` (🎯, AD-46, spec 45 §5.1), entrada vai ser = não cacheada + lida do cache + escrita no cache.
>
> **Limites.** `check_limits` (`domain/services/run_limits.py`), chamado pelos dois motores antes de cada passo: `max_steps` (só passos terminados; 🎯 e não copiados, a cópia é da AD-45, spec 43), `max_total_tokens`, `max_cost_usd`, sobre `orch_run.limits` e `orch_run.usage`. Padrões `DEFAULT_MAX_STEPS=50`, `DEFAULT_MAX_TOTAL_TOKENS=500000`, `DEFAULT_MAX_COST_USD=5.00`, `DEFAULT_MAX_REPEATED_DELEGATIONS=2`.
>
> **Limitador.** Porta `LlmRateLimiter.slot()`. `RedisLlmRateLimiter` (`cache/llm_rate_limiter.py`): semáforo distribuído num sorted set com script Lua, permissão expira em `LLM_TIMEOUT_SECONDS × (LLM_MAX_RETRIES + 1) + 30 s`, sempre depois de um semáforo local; sem Redis, `LocalLlmRateLimiter(LLM_MAX_CONCURRENCY)`.
>
> **Divergências.** (1) A AD-28 diz que o ledger segue desligado no caminho LiteLLM; o `_with_usage` de `container.py` envolve todo provedor, LiteLLM inclusive. (2) A AD-27 diz que só `azure_openai` sem URL impede o boot; o `_usage_errors` de `settings.py` exige a URL para todo provedor que não seja `fake`. Vale o código. (3) 🎯 O `docker-compose.anthropic.yml` da spec 45 não deve dizer "o custo fica no `orch_llm_call`": a tabela não tem coluna de custo.
