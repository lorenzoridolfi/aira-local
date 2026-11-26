# Design — relatório de uso da LLM (api-ai-squad v4)

Spec: `spec.md` (RL-01..19, só P1). Raiz do código: `apps/api-ai-squad`.

## Visão

```mermaid
flowchart LR
  subgraph Entradas
    S[POST /session/suggestions] -->|call_context: user_name, digest| T[SuggestSquadsUseCase]
    R[worker graph/loop] -->|call_context: run_id, created_by_name, digest| E[motor]
    C[POST /session/:id/chat] -->|call_context: run_id, user_name, digest| H[AskSessionChatUseCase]
  end
  T & E & H --> G[CallLoggingLlmGateway]
  G --> U[UsageReportingLlmGateway] --> P[(Azure / LiteLLM)]
  G -->|fail-open| L[(ai_crew.orch_llm_call)]
  L --> X[scripts/llm_usage_report.py] --> M[docs/relatorios/*.md]
```

Ordem dos decorators: `CallLogging( UsageReporting( provider ) )` no Azure; no LiteLLM,
`CallLogging( provider )` (o ledger no LiteLLM segue fora do escopo — pendência em STATE).

## D-1 Contexto da chamada separado do `UsageScope`

O `UsageScope` alimenta o ledger e a `correlation_id` dele tem semântica fixa (chat e triagem
têm correlação própria, RN do legado). Mexer nele mudaria o que o api-app recebe. Por isso um
**segundo ContextVar**, em `app/shared/application/llm_call_context.py`:

```python
@dataclass(frozen=True, slots=True)
class CallContext:
    run_id: str | None = None
    user_name: str | None = None
    challenge_digest: str | None = None
    detail: str | None = None          # o "porquê" específico do ponto de chamada

@contextmanager
def call_context(*, run_id=None, user_name=None, challenge=None) -> Iterator[CallContext]
@contextmanager
def call_detail(detail: str) -> Iterator[None]   # replace(detail=...); no-op sem contexto
def current_call_context() -> CallContext | None
def challenge_digest(challenge: str | None) -> str | None  # sha256(" ".join(c.split()))
```

`tenant_id`, `user_id`, `correlation_id` e `operation` continuam vindo do `UsageScope` (fonte
única); o gateway de log lê os dois.

## D-2 Tabela `ai_crew.orch_llm_call` (migration `v4_0005_llm_call_log`)

| coluna | tipo | nota |
| --- | --- | --- |
| id | uuid PK | `uuid7` da app (`IdGenerator`), `uuidv7()` de salvaguarda |
| tenant_id | text NOT NULL | |
| correlation_id | text NOT NULL | o mesmo do ledger |
| run_id | uuid NULL | **sem FK** (log sobrevive ao delete da sessão; evita lock no hot path) |
| operation | text NOT NULL | `OP_*` |
| call_role | text NOT NULL | |
| purpose | text NOT NULL | RL-07 |
| model | text NULL | deployment; nulo em erro |
| input | jsonb NOT NULL | `[{role, content, tool_calls?, tool_call_id?}]` + `{"tools":[names], "response_format": name}` em `request_meta` |
| request_meta | jsonb NOT NULL default `{}` | tools oferecidas, schema, tool_choice, max_output_tokens |
| output | jsonb NULL | `{"text"}` / `{"json"}` / `{"tool_calls":[...]}` |
| status | text NOT NULL CHECK in ('ok','error') | |
| error | text NULL | `Classe: msg` cortada em 500 |
| input_tokens, output_tokens | int NULL | |
| latency_ms | int NULL | do `LlmResult` ou medido no erro |
| user_id | text NULL | `user_id_from_sub` |
| user_name | text NULL | |
| challenge_digest | text NULL | |
| created_at | timestamptz NOT NULL default now() | instante da resposta/erro (clock injetado) |

Índices: `(run_id, created_at)`, `(tenant_id, user_id, challenge_digest, created_at)`.

Mesma migration: `ALTER TABLE orch_run ADD COLUMN created_by_name text NULL` (RL-10).
Adicionar `orch_llm_call` em `OWN_TABLES`; model `LlmCallModel` em `own_models.py`.

## D-3 Porta + adaptador

- Porta `LlmCallLog` (`application/ports/outbound/llm_call_log.py`):
  `async def record(entry: LlmCallEntry) -> None`. `LlmCallEntry` é dataclass com as colunas.
- Adaptador `SqlLlmCallLog` (`infrastructure/persistence/llm_call_log.py`): `INSERT` com sessão
  **própria** do `session_factory` (RL-06), uma transação curta por linha.
- Decorator `CallLoggingLlmGateway` (`infrastructure/llm/call_logging.py`):
  ```python
  async def complete(self, request):
      started = monotonic()
      try:
          result = await self._inner.complete(request)
      except Exception as exc:
          await self._safe_record(request, None, exc, started); raise
      await self._safe_record(request, result, None, started)
      return result
  ```
  `_safe_record` captura **toda** exceção → `logger.warning("llm_call_log_failed",
  extra={"error_type"})` (sem conteúdo, RL-03). Sem `UsageScope` → não grava,
  `llm_call_log_scope_missing` (edge case). `operation` = `scope.operation or
  OPERATION_BY_ROLE[role]` (importar o mapa do `usage_reporting`, não duplicar).
  O await acontece **depois** de `call_llm` soltar o slot? Não: `call_llm` envolve o gateway
  inteiro. Para não segurar o slot (RL-06), o record é **agendado** (`asyncio.create_task`
  com referência guardada num `set`, drenado no `aclose`). Testes usam `await gateway.drain()`.
- Montagem (`container._llm`): se `settings.llm_call_log_enabled`, envolve o gateway final
  (Azure e LiteLLM) e registra `aclose` em `resources.closers`. Desligado → nada (RL-04).
- Setting `llm_call_log_enabled: bool = False` (`LLM_CALL_LOG_ENABLED`), seção Observability.

## D-4 Motivo (RL-07/08)

Catálogo `PURPOSE_BY_OPERATION` em `app/shared/application/llm_call_context.py`:

| operation | descrição |
| --- | --- |
| squad_triage | Sugerir squads para o desafio |
| squad_orchestration | Orquestrar a sessão (convocar, enquadrar, consolidar ou decidir o próximo passo) |
| squad_spawn | Contribuição de um especialista (lente) |
| squad_round_robin | Turno de debate entre especialistas |
| squad_synthesis | Estruturar o entregável |
| squad_quality_gate | Avaliar a qualidade do entregável |
| squad_grounding | Checar se as afirmações do entregável têm base nas fontes |
| squad_chat | Responder pergunta no chat da sessão |
| squad_studio_experts | Sugerir especialistas no Estúdio |

`purpose = desc if not detail else f"{desc} — {detail}"`. Pontos que setam `call_detail`:

| Ponto | detail |
| --- | --- |
| `phases/service.py::_complete` | `fase {phase_key} · {kind.lower()}` + ` · {participant_key}` se houver + ` · prompt {prompt_version}` |
| `phases/service.py::_ask_convocation` | `fase {phase_key} · convocação · tentativa {n}` |
| `orchestrator_turn.py` | `passo {step_index} · decisão · tentativa {n}` |
| `participant_turn.py::final_answer` | `passo {step_index} · {participant_key}` |
| `deliverable/service.py::_synth` | `entregável · {fragmento/seção}` (o que houver no call) |
| `deliverable/service.py::_judge_call` | `quality gate` / `grounding` |
| triagem / chat / cast | sem detail (a descrição basta) |

O implementador usa o que o call site **já tem em mãos**; se um campo não existir, omite (não
inventa estrutura nova).

## D-5 Nome do usuário (RL-09..11)

- `Principal.name: str | None = None`; `TokenAuthenticator` lê `claims.get("name")` (str não
  vazia). `AUTH_ENABLED=false` (local) → `local_auth_name` (setting, default `"Usuário local"`).
- `Run.created_by_name: str | None` (domínio) → mapper → `RunModel.created_by_name`;
  `StartRunUseCase` grava `principal.name`. `phase_execution` `Session` ganha `created_by_name`
  (como `created_by`, `service.py:336`).
- Entradas abrem `call_context`:
  - `triage.py`: `call_context(user_name=principal.name, challenge=challenge)`
  - `session_chat.py`: `call_context(run_id=str(run_id), user_name=principal.name, challenge=run.input challenge)`
  - `run_engine.py:188` e `graph/executor.py:167`: `call_context(run_id=str(run.id), user_name=run.created_by_name, challenge=run.input["challenge"])` — junto do `usage_scope`, **antes** do `create_task` no executor.
  - `cast.py`: `call_context(user_name=principal.name)`.

## D-6 Gerador `scripts/llm_usage_report.py` (RL-14..19)

- CLI: `uv run python -m scripts.llm_usage_report --session <run_id> [--out docs/relatorios]`.
- Banco **só** por `DATABASE_URL` (memória: regra da fonte única); SQLAlchemy async core, leitura.
- Consultas: `orch_run` (+ `squad` p/ nome; `squad_version`/`squad` como já mapeado em
  `ai_crew_models.py`), `orch_llm_call where run_id=…` ordenado `(created_at, id)`, e a sugestão
  (RL-16): `operation='squad_triage' and tenant_id and user_id and challenge_digest and
  created_at between run.created_at - 24h and run.created_at` → a mais recente.
- Renderização **pura** (`render_report(data) -> str`), separada do I/O, testada por golden.
- Arquivo: `docs/relatorios/{created_at:%Y-%m-%d}-sessao-{run_id[:8]}.md`. Sem chamadas → exit 2,
  sem arquivo (RL-18).

### Template do Markdown (aplicando a skill `artifact-design`)

Princípios aplicados: resumo antes do detalhe; numeração **só** onde é verdade (ordem
cronológica das chamadas); estado em forma (`OK` / `ERRO` em código); tabelas com números
alinhados; nada de emoji como marcador; linguagem de quem lê ("Sugestão de squads", não
`squad_triage` — o código fica numa coluna secundária); conteúdo longo recolhido.

```markdown
# Relatório de uso da LLM — sessão «{nome da sessão|desafio curto}»

> Squad **{squad}** · cliente `{tenant_id}` · pedida por **{user_name}** · {created_at local} (UTC-3)
> Gerado em {agora} a partir de `ai_crew.orch_llm_call` · sessão `{run_id}`

## Desafio
> {desafio completo, em citação}

## Resumo
| Etapa | Chamadas | Tokens entrada | Tokens saída | Tempo de LLM |
|---|--:|--:|--:|--:|
| 1. Desafio | — | — | — | sem chamada de LLM |
| 2. Triagem (narração) | — | — | — | sem chamada de LLM |
| 3. Sugestão de squads | 1 | 2 310 | 180 | 3,4 s |
| 4. Sessão de trabalho | 27 | … | … | … |
| 5. Chat | 2 | … | … | … |
| **Total** | **30** | … | … | … |

Por tipo de chamada (operação): tabela `Motivo | operation | chamadas | tokens | erros`.

## Linha do tempo
| # | Quando | Etapa | Motivo | Modelo | Tokens (in/out) | Latência | Status |
|--:|---|---|---|---|--:|--:|---|
| 1 | 16/10 14:02:11 | Sugestão | Sugerir squads para o desafio | gpt-… | 2 310 / 180 | 3,4 s | `OK` |

## Chamadas
### 1 · Sugestão de squads — 16/10/2026 14:02:11
| Campo | Valor |
|---|---|
| Motivo | … |
| Usuário | Fulano (`user_id`) |
| Operação | `squad_triage` · papel `triage` |
| Modelo / tokens / latência | … |
| created_at | `2026-10-16T17:02:11.123Z` |

<details><summary>Entrada — 2 mensagens · 9 812 caracteres</summary>

**system**
````text
…
````
**user**
````text
…
````
</details>

<details><summary>Saída — JSON · 640 caracteres</summary>

````json
…
````
</details>

---
## Como ler
Legenda curta: etapas sem LLM, o que é cada operação, fuso, origem dos dados, flag.
```

Detalhes: a cerca usa `max(4, maior sequência de crases do conteúdo + 1)` (RL-17); datas em
`America/Sao_Paulo` na leitura, ISO UTC no campo `created_at`; números com separador de milhar
por espaço fino; `ERRO` mostra o `error` no lugar da saída.

## Testes (TESTING.md: unit sem I/O; integration com testcontainers pg18)

| Alvo | Tipo |
| --- | --- |
| `llm_call_context` (digest, detail, aninhamento, no-op) | unit |
| `CallLoggingLlmGateway` (ok, erro relança, falha do log não derruba, sem scope não grava, purpose com/sem detail, drain) | unit com fake gateway + fake log |
| `TokenAuthenticator` lê `name` | unit (estender existente) |
| container: flag liga/desliga, envolve LiteLLM | unit (`test_container.py`) |
| `render_report` golden | unit |
| `SqlLlmCallLog` + migration v4_0005 + `created_by_name` round-trip | integration |
| script ponta a ponta com banco | integration |

Gates: `make test-unit` dos arquivos tocados, `mypy --strict`, `ruff`, import-linter (porta em
application, adaptador em infrastructure; `shared` não importa `modules`).
