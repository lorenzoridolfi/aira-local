# Convocação da fase — Design

**Spec**: `.specs/features/api-ai-squad-v4-convocacao-da-fase/spec.md`
**Status**: Implemented · 2026-10-13 (AD-26)

---

## Architecture Overview

Entra um nó novo, `convene`, no grafo do motor `graph`, entre o roteamento e o fan-out das fases de rota `LENSES`. O nó chama `PhaseExecutionApi.convene(...)`. O serviço da fase (`SessionPhaseService`) faz a chamada ao orquestrador, valida a resposta com uma regra pura de domínio e grava o resultado como um passo durável. O fan-out e a consolidação passam a usar só os convocados. Cada lente lê do passo de convocação os métodos que lhe foram designados.

```mermaid
flowchart LR
  R[resume / close_phase / skip_phase] -->|route| C{rota da fase}
  C -->|LENSES| CV[convene ⭐]
  C -->|ORCHESTRATOR| OP[orchestrator_phase]
  C -->|ROUND_ROBIN| RR[round_robin]
  CV --> FO[fan_out]
  FO -->|Send por CONVOCADO| L[lens]
  L --> CS[consolidate<br/>só convocados, ordem do plano]
  CS --> CP[close_phase]
```

```mermaid
sequenceDiagram
  participant G as grafo (convene)
  participant S as SessionPhaseService.convene
  participant D as domain/convocation
  participant P as PhaseSteps
  participant L as LlmGateway
  G->>S: convene(run, phase)
  S->>P: begin(slot ORCHESTRATION "convene")
  alt passo já SUCCEEDED
    P-->>S: cached → Convocation.from_json
  else novo
    S->>D: candidates(phase.members) + payload
    loop até 3 tentativas
      S->>L: LlmRequest(ORCHESTRATOR, response_format=convene)
      S->>D: validate(output, candidates)
    end
    S->>P: succeed(content=convocation.to_json, usage)
    S-->>G: publish decision.made (sem justificativa)
  end
  S-->>G: Convocation
```

---

## Ajustes na spec, descobertos no código

| # | O que a spec dizia | O que muda, e por quê |
|---|---|---|
| A1 | Prompts em `prompts/session/` | **`application/engine/prompts/convene/`**. O teste `test_every_session_template_has_a_one_to_one_golden` exige que todo `.txt` de `session/` tenha um golden **gerado pelo motor legado**, e a convocação não existe no legado. É o mesmo arranjo do diretório `deliverable/prompts` |
| A2 | Escolha gravada em `orch_run_step.decision` | **No artefato do passo** (`orch_artifact.content`, JSONB), como todo passo do grafo (`PhaseSteps.succeed`). `RunStep.decision` é tipado como `OrchestratorDecision` do `loop` (`DELEGATE`, …) e é contado por `run_limits`; misturar os dois quebraria a semântica. Continua sem DDL |
| A3 | Kind `ORCHESTRATION` "já aceito" | Aceito pelo **banco**. No **domínio**, hoje é chaveado por `sequence` (`RunStep.begin`). Muda só o domínio: `ORCHESTRATION` passa a poder ser criado também por `begin_phase_scoped`, com chave `"{run}:{fase}:orchestration:convene"` |
| A4 | Erro terminal da LLM degrada | **Falha o run**, como em todo nó do grafo (LG-06: cota, 401, 403). As lentes seguintes falhariam do mesmo jeito. Erros não terminais e respostas inválidas continuam degradando |
| A5 | Flag desligada grava passo com `degradada` | **Flag desligada não grava passo nenhum**: o comportamento fica idêntico ao de hoje, e um run antigo fica igual ao novo |
| A6 | `convene_schema.v1.json` | O schema vira **constante do domínio** (`CONVENE_SCHEMA`), como o `CHOICES_SCHEMA` do `admin/domain/cast.py`. O domínio não lê arquivo |
| A7 | Escolha por `role_id` | Por **assento** `papel/agente` (`seat_key`, `Candidate.key`, campo `assento` no schema): um papel pode ter vários agentes (PK de `squad_expert` = `(squad_version_id, expert_id)`) |
| A8 | `convene_retry.v1.txt` | Removido: a refação usa `retry_messages` do `loop` (`context_builder.py`) |
| A9 | Tarefa da fase no prompt | O motor não lê `squad_phase.task`: o prompt mostra `generic_lens_task(phase)` (novo, em `SessionPromptBuilder`) e a tarefa autorada de cada assento (`PhaseSpec.task_for`) |
| A10 | Fake do container | `DeterministicFakeLlmGateway` responde à convocação (todos os assentos, primeiro método), senão toda execução local degradaria |
| A11 | `PhaseServiceSettings.convene` | Default `False` no serviço (os testes do serviço mantêm o fluxo legado); a composição liga por `SESSION_CONVENE` (default `true`) |

---

## Code Reuse Analysis

| Componente | Local | Uso |
|---|---|---|
| `PhaseSteps.begin/guard/succeed/record_usage` | `application/engine/phases/steps.py` | Ciclo durável do passo (idempotência, retomada, limites, cancelamento) |
| `call_llm` + `LlmRateLimiter` | `application/engine/llm_calls.py` | Chamada com vaga do rate limiter |
| `LlmRequest(response_format=LlmResponseFormat(...))` | `ports/outbound/llm.py` | Saída estruturada estrita, como `triage.py` e `orchestrator_turn.py` |
| Laço "refaz com o erro" | `application/engine/orchestrator_turn.py` | Mesmo padrão: até 2 refações com a mensagem de validação |
| Padrão `parse tolerante + validate` | `admin/domain/cast.py` (`parse_choices`, `validate_choices`) | Modelo do `domain/convocation.py` |
| `resolve_participants` / `PhaseSpec.members` | `domain/session_plan.py` | Os candidatos são exatamente os `members` da fase |
| `lens_tools` / `preinjected_material` / `_catalog_lines` | `application/engine/phases/prompts.py` | O material da lente reaproveita o mesmo caminho, com o seat **filtrado** aos designados e o template "designados" |
| `orchestrator_system(plan)`, `posture.v1`, `orchestrator_context.v1` | idem | O system da convocação abre com o mesmo system do orquestrador da sessão |
| `_prior(ctx, phase)` | `phases/service.py` | O resumo das fases anteriores no user da convocação |
| `FilePromptRepository` + `prompt_files` | `application/engine/prompt_files.py` | Novo `convene_prompts_root()` / `convene_prompt_repository()` |
| `session_codec` | `infrastructure/cache/session_codec.py` | Codifica os campos novos do plano; versão `s3` → `s4` |

### Integration Points

| Sistema | Integração |
|---|---|
| `ai_crew` (leitura) | `session_catalog.load_plan` passa a ler `squad_version.context_strategic, objective_goal, objective_decision, objective_truth`, `expert_version.description, archetype` e `method_version.description`. Só `SELECT` |
| `orch_run_step` / `orch_artifact` | Um passo `ORCHESTRATION` por fase de lentes, com `sequence = phase_index * 10_000 + 0` e o artefato com a convocação. Nenhuma migration |
| Redis (stream de eventos) | `decision.made` (tipo já existente) depois do commit |
| SSE / detalhe (`session_stream`) | Ignoram passos `ORCHESTRATION` em runs `graph` (só leem `TASK`, `PHASE` e `DELIVERABLE`), então nada quebra. Os métodos designados chegam ao detalhe pelo `PhaseArtifactContent` (P2) |

---

## Components

### 1. `domain/convocation.py` (novo, puro)

- **Purpose**: tipos, schema e validação da convocação, sem I/O.
- **Interfaces**:
  - `Candidate(role_id, expert_key, name, archetype, description, methods: tuple[CandidateMethod(slug, purpose, modes, description)], role_task)`
  - `DesignatedMethod(slug, para_que)` · `ConvenedSeat(role_id, methods: tuple[DesignatedMethod, ...])`
  - `Convocation(convened: tuple[ConvenedSeat, ...], dismissed: tuple[tuple[str, str], ...], rationale: str, degraded: bool, reason: str | None, discards: tuple[str, ...])`
    - `.convened_roles() -> frozenset[str]` · `.methods_for(role_id) -> tuple[DesignatedMethod, ...]`
    - `.to_json() / from_json()` · `.public_json()` (sem `rationale`, para o evento)
  - `Convocation.everyone(candidates, reason) -> Convocation`: o degradado (todos os candidatos, repertório inteiro)
  - `CONVENE_SCHEMA_NAME = "phase_convocation"`, `CONVENE_SCHEMA: JsonObject` (estrito: `convocados[{role_id, metodos[{slug, para_que}]}]`, `dispensados[{role_id, motivo}]`, `justificativa`)
  - `validate_convocation(output: JsonObject | None, candidates) -> Convocation` (levanta `ConvocationError` quando não há nenhum convocado válido). Deduplica `role_id`, `convocados` vence `dispensados`, descarta `role_id` desconhecido e método fora do repertório **daquele** assento (registrando em `discards`), corta `para_que` em `PARA_QUE_MAX_CHARS = 240` e ordena os convocados **na ordem dos candidatos**.
- **Dependencies**: `domain/json_types`, `shared/domain/errors`.
- **Reuses**: o padrão de `admin/domain/cast.py`.

### 2. `domain/step.py` (alteração mínima)

- `_GRAPH_KINDS = PHASE_SCOPED_KINDS | {StepKind.ORCHESTRATION}`.
- `phase_idempotency_key`, `RunStep.begin_phase_scoped` e `succeed_with_artifact` aceitam `_GRAPH_KINDS`.
- `PHASE_SCOPED_KINDS` **não muda**, para que `RunStep.begin` do `loop` continue recusando os kinds do grafo e aceitando `ORCHESTRATION`.
- `CONVENE_KEY_PART = "convene"`.

### 3. `application/engine/phases/steps.py`

- `CONVENE_SLOT = 0` e `convene_sequence(phase_index) = phase_index * PHASE_SEQUENCE_BLOCK + CONVENE_SLOT`.
- Nenhum outro método muda: `begin`, `guard`, `succeed` e `record_usage` já são genéricos por `StepSlot`.
- `publish_decision(run_id, data)` publica `RunEventType.DECISION_MADE`. Hoje `_publish` é privado, e este é o único acesso novo.

### 4. `domain/session_plan.py`

- `StrategicContext(context_strategic, goal, decision, truth)` com `.is_empty`. `SessionPlan.strategic: StrategicContext = StrategicContext()`.
- `Seat.description: str = ""`, `Seat.archetype: str = ""`. `SeatMethod.description: str = ""`.
- Tudo com default, para que os construtores existentes (fakes e testes) sigam válidos.

### 5. `infrastructure/persistence/session_catalog.py` + `infrastructure/cache/session_codec.py`

- `load_plan` lê as colunas novas (o `SELECT` de `squad_version` e de `expert_version` já existe e só ganha colunas). `_seat(...)` preenche `description` e `archetype`. `SeatMethod.description` vem de `record.version.description`.
- O codec codifica e decodifica os campos novos. `SESSION_CODEC_VERSION = "s4"` invalida o cache antigo.

### 6. `application/engine/prompts/convene/` + `ConvenePromptBuilder`

Arquivos (`string.Template`, versionados por nome):

| Arquivo | Conteúdo |
|---|---|
| `convene_system.v1.txt` | Papel de **convocar**: escolher, entre os candidatos listados, quem do elenco serve à tarefa, e designar os métodos de cada um. Nunca inventar assento ou método; o método é conhecimento curado que o especialista aplica; preferir menos lentes afiadas a muitas genéricas; não dispensar quem a orientação por papel cita; se nenhum método do repertório serve à tarefa, designar nenhum. Responder só no formato |
| `convene_strategic.v1.txt` | "Só você vê isto." Contexto estratégico + cadeia de objetivo (`$context_strategic`, `$objective_goal`, `$objective_decision`, `$objective_truth`). Omitido quando vazio |
| `convene_user.v1.txt` | `$challenge`, fase (`$phase_name`, `$primitive`, `$task`, `$role_tasks`), `$candidates` (um bloco por assento: `role_id`, nome, arquétipo, descrição, tabela `slug · para quê · modos · descrição`), `$prior`, instrução de saída |
| `convene_retry.v1.txt` | "Sua resposta anterior foi recusada: `$error`. Responda de novo, só com candidatos e métodos listados." |
| `material_methods_designated.v1.txt` | Lente, caminho pré-injetado: "Para esta fase, use estes métodos do seu repertório e EXECUTE-OS de fato, não os descreva:" + `$lines` (slug · para que) + `$bodies` + a linha `método-usado` |
| `material_tools_methods_designated.v1.txt` | Lente, caminho por ferramenta: igual, com `abrir_metodo` e "até `$limit` aberturas" |

- `ConvenePromptBuilder` (novo, em `application/engine/phases/convene_prompts.py`):
  - `system(plan) -> RenderedPrompt`: o system do orquestrador da sessão (reusa `SessionPromptBuilder.orchestrator_system`) + `convene_system` + `convene_strategic`.
  - `user(*, challenge, phase, candidates, prior) -> RenderedPrompt`.
  - `retry(error) -> str`.
- `SessionPromptBuilder` ganha `designated: ConvenePromptRepository | None`. `lens_tools(..., designated_methods: tuple[DesignatedMethod, ...] | None = None)` e `preinjected_material(..., designated_methods=None)`:
  - com `None`: o caminho atual, byte a byte (os goldens não mudam);
  - com tupla: o seat é filtrado aos designados, **na ordem do `ordinal` do agente**, o `purpose` de cada linha vira o `para_que` e o template é o "designated";
  - com tupla vazia: sem catálogo de métodos (como `methods_limit=0`); os recortes do dossiê seguem iguais.

### 7. `SessionPhaseService.convene(...)` (novo método do port)

```
async def convene(run_id, *, owner, phase) -> Convocation
```

1. `ctx = _context(...)`. Se `not settings.convene` → `Convocation.everyone(..., reason="disabled")` **sem gravar passo** (A5).
2. Se a fase já tem `LENS` `SUCCEEDED` e nenhum passo de convocação (run anterior à feature) → `everyone(reason="legacy_run")` sem passo.
3. `begin(slot)`. Se `cached` → `Convocation.from_json`. Se `exhausted` → `everyone(reason="attempts_exhausted")` gravado.
4. Monta `candidates` de `phase.members`, com a `role_task` de `phase.tasks`.
5. Até `convene_max_attempts` (3): `guard` → `call_llm(LlmRequest(ORCHESTRATOR, messages, response_format=CONVENE))` → `validate_convocation`. Se a validação falha, anexa `convene_retry` com o erro e tenta de novo. `LlmTerminalError` → `fail_run` + `RunStopped` (A4). `LlmError` não terminal → degrada.
6. Esgotou → `everyone(reason="invalid_output", discards=...)`.
7. `succeed(slot, content=convocation.to_json(), summary="convocados: a, b", usage, prompt_version)` e depois `publish_decision(public_json + phase_key)`.

### 8. `SessionPhaseService.run_lens` e `consolidate`

- `run_lens` lê a convocação da fase com `steps.find(run_id, convene_slot)`. Se houver convocação não degradada, passa `designated_methods=convocation.methods_for(seat.role_id)` ao builder. Se não houver (flag off, legado ou degradada), passa `None`.
- `consolidate` não muda: recebe as contribuições que o grafo entrega (só dos convocados).

### 9. `PhaseExecutionApi.convene` + `topology.py`

- O port ganha `convene(run_id, *, owner, phase) -> Convocation`.
- `GraphState` ganha `convened: frozenset[str] | None`.
- Nó `CONVENE`: `{"convened": convocation.convened_roles()}`. `_ROUTE_NODES[LENSES] = CONVENE` e a aresta `CONVENE → FAN_OUT`.
- `sends` e `consolidate` filtram `phase.members` por `convened` (com `None` = todos), mantendo a ordem do plano. Ao fechar a fase, `close_phase`, `_next_phase` e `skip_phase` zeram `convened`.
- Retomada: a rota volta a passar por `CONVENE`, que lê o passo em cache (uma leitura de banco, sem LLM).

### 10. Settings e composição

- `bootstrap/settings.py`: `session_convene: bool = True` (env `SESSION_CONVENE`) e `session_convene_max_attempts: int = 3`.
- `PhaseServiceSettings.convene` e `.convene_max_attempts`. `container.py` liga o `ConvenePromptBuilder` e o repositório de prompts `convene`.

### 11. P2: visibilidade

- `decision.made` com `{phase_key, convened:[{role_id, methods:[slug]}], dismissed:[role_id], degraded, reason}`, **sem `rationale`** (CONV-17).
- `PhaseArtifactContent` ganha `designated: Mapping[role_id, tuple[slug]]`, opcional e omitido quando vazio. O `consolidate` do serviço preenche esse campo a partir da convocação, e o `session_stream` o expõe no detalhe da fase (CONV-18). O JSONB do artefato não exige DDL.

---

## Data Models

```python
# orch_artifact.content do passo ORCHESTRATION "convene"
{
  "kind": "convocation", "version": 1,
  "convened": [{"role_id": "analista", "methods": [{"slug": "jtbd", "para_que": "…"}]}],
  "dismissed": [{"role_id": "cfo", "reason": "…"}],
  "rationale": "…",            # nunca sai do artefato (nem evento, nem lente)
  "degraded": false, "reason": null,
  "discards": ["metodo-x@analista: fora do repertório"]
}
```

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto |
|---|---|---|
| JSON inválido ou nenhum convocado válido | refaz com o erro (até 3 tentativas no total) e depois degrada | fase roda como hoje |
| Método fora do repertório | descartado, registrado em `discards` | o resto segue |
| `LlmError` não terminal | degrada (`reason="llm_error"`) | fase roda como hoje |
| `LlmTerminalError` | `fail_run` (LG-06) | run `FAILED`, como em qualquer nó |
| Cancelamento ou limite | `guard` → `RunStopped` | parada normal |
| Passo deixado `RUNNING` por queda | `retry` até `max_step_attempts` e depois `everyone(attempts_exhausted)` | fase roda |
| Flag desligada | sem passo, sem chamada | idêntico a hoje |

---

## Tech Decisions

| Decisão | Por quê |
|---|---|
| Uma chamada por fase (assentos + métodos juntos) | Uma decisão coerente: o método só faz sentido para quem foi convocado. Também custa uma chamada a menos |
| Validação no domínio, a escolha no LLM | É a tese do vault: "garantias nas ferramentas, liberdade no fluxo" |
| Convocados na ordem do plano | A consolidação e as `sequence` das lentes já dependem da ordem do plano (`_member_index`) |
| `_member_index` inalterado | A lente convocada mantém o slot de sempre, e as sequências não colidem nem mudam |
| Sem campo novo em `SessionState` | A retomada passa pelo nó `convene`, que lê o passo em cache |
