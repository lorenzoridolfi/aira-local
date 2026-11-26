# Métodos: escolha da lente — Tasks

**Design**: `.specs/features/api-ai-squad-v4-metodos-escolha-da-lente/design.md`
**Status**: T1–T13 e T15 concluídas (21/10/2026, não commitadas) · T14 (apps/web, MR separado) pendente

**Gates** (em `apps/api-ai-squad`, Python 3.13 via `~/.local/bin/uv`; rodar **só os testes tocados**, sem install nem suíte inteira):
- **quick**: `uv run pytest <testes da task> -q` + `uv run ruff check <arquivos>` + `uv run mypy --strict <arquivos de app/>`
- **contracts**: `uv run lint-imports` (tasks que mexem em imports entre camadas)
- **migration**: `uv run --no-env-file alembic upgrade head` → `alembic downgrade -1` → `alembic upgrade head` no Postgres local (banco pela `DATABASE_URL` da raiz)
- **e2e** (só T13): `uv run pytest <arquivos e2e da task> -q` (exige Docker: testcontainers)
- **web** (só T14, em `apps/web`, Node 24.15): `npx vitest run <arquivos>` + `npx tsc --noEmit -p .`

**Ordem que mantém o gate verde:** os consumidores (prompts, serviço) param de usar a designação **antes** de o domínio da convocação removê-la (T6 → T7 → T8).

---

## Execution Plan

```
Fase 1 · Fundação (paralelo)
  T1 [P] migration v4_0009 + ORMs
  T2 [P] PhaseSpec.inject_methods + session_codec
  T3 [P] LensContribution.methods + PhaseArtifactContent.used_methods + session_stream
  T4 [P] admin domain: SquadPhase.inject_methods + rules
  T5 [P] prompts convene v2 (arquivos novos)

Fase 2 · Motor sem designação
  T6 prompts.py: material sem designação + methods_limit na pré-injeção
  T2,T3,T6 ──→ T7 SessionPhaseService (run_lens, _finish_lens, consolidate)
  T5,T7 ──→ T8 domain/convocation (só assentos, formato 2) + fake gateway

Fase 3 · Leitura do corte (paralelo após T1)
  T1,T2 ──→ T9  session_catalog lê orch_phase_settings
  T1,T4 ──→ T10 admin reader/writer
  T4    ──→ T11 admin HTTP v1 (SquadPhaseIn + ficha)
  T4    ──→ T12 painel do Estúdio (PanelPhaseIn.merged_into)

Fase 4 · Aceite
  T7,T8,T9,T10,T11,T12 ──→ T13 e2e (admin round-trip + grafo: corte, retomada formato 1)
  T11,T12 ──→ T14 Estúdio (apps/web, MR separado, P2)
  T13 ──→ T15 docs (AD nova, metodos-e-dossies.md, CONV superseded)
```

---

## Tasks

### T1 [P] — Migration `v4_0009` e ORMs

- **What**: coluna `inject_methods INTEGER NULL` + CHECK em `ai_crew.orch_phase_settings`, com downgrade; refletir no `PhaseSettingsModel` (orquestração) e na `Table` do admin.
- **Where**: `migrations/versions/20261021_v4_0009_phase_inject_methods.py`, `app/modules/orchestration/infrastructure/persistence/own_models.py`, `app/modules/admin/infrastructure/persistence/tables.py`
- **Depends on**: —
- **Reuses**: o estilo de `20261016_v4_0007_*`/`v4_0008` (`SCHEMA = "ai_crew"`, SQL explícito)
- **Requirement**: MET-08
- **Done when**: upgrade → downgrade → upgrade limpo; `\d ai_crew.orch_phase_settings` mostra a coluna e `ck_orch_phase_settings_inject_methods`; nenhuma outra tabela no diff.
- **Tests**: none (coberto pelo e2e de T13)
- **Gate**: migration + quick (ruff/mypy nos dois ORMs)

### T2 [P] — `PhaseSpec.inject_methods` + cache

- **What**: campo `inject_methods: int | None = None` (negativo → `ValidationError`); `session_codec` serializa e lê com `.get`, então cache antigo = `None`.
- **Where**: `app/modules/orchestration/domain/session_plan.py`, `app/modules/orchestration/infrastructure/cache/session_codec.py`
- **Depends on**: —
- **Requirement**: MET-11
- **Done when**: round-trip do codec com `None`/`0`/`3`; payload sem a chave lê `None`; negativo recusado.
- **Tests**: unit nos testes existentes de `session_plan` e `session_codec` (`tests/unit/orchestration/...`)
- **Gate**: quick

### T3 [P] — Métodos usados no domínio

- **What**: `LensContribution.methods: tuple[str, ...] = ()`; `PhaseArtifactContent.designated_methods` → `used_methods` (`to_json`/`from_json`; `designated_methods` lido e descartado); `session_stream` expõe `used_methods`.
- **Where**: `app/modules/orchestration/domain/session_text.py`, `.../domain/phase_artifact.py`, `.../domain/session_stream.py`
- **Depends on**: —
- **Requirement**: MET-17 (domínio)
- **Done when**: artefato novo serializa `used_methods`; artefato com `designated_methods` lê sem erro e sem o campo; o detalhe da sessão traz `used_methods`.
- **Tests**: unit; renomear `tests/unit/orchestration/domain/test_phase_artifact_designated.py` → `test_phase_artifact_used_methods.py` e adaptar
- **Gate**: quick
- **Nota**: `service.py` ainda passa `designated_methods=` até T7. Para o gate de T3 ficar verde, T3 faz a troca de nome do argumento em `service.py:658` (só o kwarg, mantendo `_designated_by_name` provisoriamente).

### T4 [P] — Admin domain: campo e regra

- **What**: `SquadPhase.inject_methods: int | None = None`; `rules.py` recusa negativo (`phase {id!r}: inject_methods must be >= 0`); conferir `canonical.py`/`sheet.py` e incluir o campo se a forma canônica listar campos.
- **Where**: `app/modules/admin/domain/entities.py`, `.../domain/rules.py` (+ `canonical.py`/`sheet.py` se necessário)
- **Depends on**: —
- **Requirement**: MET-09 (domínio)
- **Done when**: regra cobre negativo, `None`, `0`, N; rascunho × publicada distingue squads que só diferem no campo.
- **Tests**: unit `tests/unit/admin/domain/test_rules_and_canonical.py`
- **Gate**: quick

### T5 [P] — Prompts da convocação v2

- **What**: `convene_system.v2.txt` (sem designação nem `para_que`; "quem escolhe o método é o especialista") e `convene_user.v2.txt` (formato de resposta sem métodos). A v1 fica no disco; o repositório usa a versão mais alta.
- **Where**: `app/modules/orchestration/application/engine/prompts/convene/`
- **Depends on**: —
- **Reuses**: texto da v1, editado
- **Requirement**: MET-01 (prompt)
- **Done when**: `ConvenePromptBuilder` renderiza a v2 (`prompt_version` com `convene_system@2`); o texto não contém "metodos", "designe" nem "para_que".
- **Tests**: unit `tests/unit/orchestration/application/engine/phases/test_convene_prompts.py` (ajustar asserts de texto/versão)
- **Gate**: quick

### T6 — `SessionPromptBuilder` sem designação

- **What**: `lens_tools` e `preinjected_material` perdem `designated_methods`; `preinjected_material` ganha `methods_limit` (`0` = sem bloco; N = `_eligible(...)[:N]`); removem-se `designate()`, os dois templates "designated", `_ChainedPrompts`, `designated=` do construtor/fábrica e `template_name` de `_preinjected_methods`; apagar `material_methods_designated.v1.txt` e `material_tools_methods_designated.v1.txt`.
- **Where**: `app/modules/orchestration/application/engine/phases/prompts.py`, `.../prompts/convene/` (os dois `.txt`)
- **Depends on**: —
- **Requirement**: MET-03, MET-12..15 (material)
- **Done when**: `lens_tools(methods_limit=None|0|1)` → catálogo inteiro / sem `abrir_metodo` / orçamento 1 com recusa `method_limit_reached` na 2ª abertura; `preinjected_material(methods_limit=None|0|1)` → todos / nenhum / o primeiro por `ordinal`; goldens da v2 do material intactos.
- **Tests**: unit `tests/unit/orchestration/application/engine/phases/test_prompts.py` (remover casos "designated", acrescentar o corte)
- **Gate**: quick
- **Nota**: `service.py` passa `designated_methods=` a essas funções até T7. T6 e T7 vão no mesmo commit, ou T6 remove já a passagem em `run_lens` (só a chamada). O gate de T6 roda junto o `test_service_convene.py`.

### T7 — `SessionPhaseService`

- **What**: `run_lens` sem `_designated_methods`, passando `methods_limit=phase.inject_methods`; `_finish_lens` grava `content["methods"] = list(inventory.opened_methods)`; `_lens_from` lê `methods`; `consolidate` monta `used_methods` das contribuições; remover `_designated_methods` e `_designated_by_name`.
- **Where**: `app/modules/orchestration/application/engine/phases/service.py`
- **Depends on**: T2, T3, T6
- **Requirement**: MET-03, MET-04, MET-12..15 (ligação), MET-17
- **Done when**: com LLM roteirizado, a lente de uma fase com `inject_methods=None` recebe o repertório inteiro mesmo com convocação gravada contendo métodos; com `0`, sem ferramenta; com `1`, a 2ª abertura é recusada; o passo `LENS` grava `methods`; o artefato traz `used_methods`; convocação degradada = mesmo material.
- **Tests**: unit `tests/unit/orchestration/application/engine/phases/test_service_convene.py` (remover asserts de designação, acrescentar os casos acima) + o teste de `run_lens` existente
- **Gate**: quick + contracts

### T8 — Convocação só de assentos + fake

- **What**: `CONVENE_SCHEMA` sem `metodos`; `ConvenedSeat` sem `methods`; removem-se `DesignatedMethod`, `methods_for`, `_designated`, `_clip` e `PARA_QUE_MAX_CHARS`; `validate_convocation` ignora `metodos`; `CONVOCATION_FORMAT_VERSION = 2`; `to_json`/`public_json` sem `methods`; `from_json` aceita os formatos 1 e 2. Fake gateway devolve só `assento`.
- **Where**: `app/modules/orchestration/domain/convocation.py`, `.../infrastructure/llm/fake_gateway.py`
- **Depends on**: T5, T7
- **Requirement**: MET-01, MET-02, MET-05, MET-06, MET-07
- **Done when**: resposta com `metodos` é aceita, sem descarte; artefato v1 com `methods` lê; `public_json` sem `methods`; `grep -rnE "designat|para_que|methods_for|DesignatedMethod" app/` vazio.
- **Tests**: unit `tests/unit/orchestration/domain/test_convocation.py`, `tests/unit/orchestration/infrastructure/llm/test_fake_gateway.py`, `tests/unit/orchestration/infrastructure/engine/graph/test_executor.py` (ajustar)
- **Gate**: quick + contracts

### T9 — Catálogo da sessão lê o corte

- **What**: `session_catalog` carrega `PhaseSettingsModel` da `squad_version` e passa `inject_methods` a `_phase(...)`; fase sem linha = `None`.
- **Where**: `app/modules/orchestration/infrastructure/persistence/session_catalog.py`
- **Depends on**: T1, T2
- **Requirement**: MET-11 (leitura)
- **Done when**: plano de um squad com linhas `null`/`0`/`2` e uma fase sem linha produz `PhaseSpec.inject_methods` = `None`/`0`/`2`/`None`.
- **Tests**: unit/integration no teste existente do `session_catalog` (se for pg-only, cobrir em T13)
- **Gate**: quick

### T10 — Admin reader/writer

- **What**: reader seleciona `ps.c.inject_methods` e mapeia; writer insere `inject_methods` e cria a linha quando `completion_criteria` **ou** `inject_methods` não é nulo.
- **Where**: `app/modules/admin/infrastructure/persistence/reader.py`, `.../persistence/writer.py`
- **Depends on**: T1, T4
- **Requirement**: MET-09 (persistência), edge case "linha com `completion_criteria` nulo"
- **Done when**: gravar fase com só `inject_methods=0` cria a linha e a ficha devolve `0`; nova versão regrava a partir do corpo.
- **Tests**: e2e admin em T13 (persistência é pg)
- **Gate**: quick (ruff/mypy)

### T11 — Admin HTTP v1

- **What**: `SquadPhaseIn.inject_methods: int | None = Field(None, ge=0, description=...)`, na saída da ficha e no exemplo; mapear nos dois conversores (`schemas.py:596`, `:660`).
- **Where**: `app/modules/admin/interfaces/http/schemas.py`
- **Depends on**: T4
- **Requirement**: MET-09 (contrato)
- **Done when**: `PUT` com `-1` → 422 com o caminho do campo; `null`/`0`/N aceitos e devolvidos.
- **Tests**: unit `tests/unit/admin/interfaces/test_workflow_routes.py` / `test_entity_routes.py`
- **Gate**: quick

### T12 — Painel do Estúdio

- **What**: `PanelPhaseIn.inject_methods: int | None = Field(None, ge=0)`; `merged_into` usa o enviado quando `"inject_methods" in self.model_fields_set` (inclusive `null`), senão mantém `base.inject_methods`; fase nova sem o campo = `None`.
- **Where**: `app/modules/admin/interfaces/http/compat/schemas.py`
- **Depends on**: T4
- **Requirement**: MET-10
- **Done when**: omitido mantém; `null` explícito zera para "tudo"; `0`/N gravam; negativo → 422.
- **Tests**: unit `tests/unit/admin/interfaces/test_studio_squad_route.py`
- **Gate**: quick

### T13 — e2e

- **What**:
  - (a) admin: round-trip de `inject_methods` pelo `/api/v1/admin/squads` e pela rota do painel (omitido mantém), incluindo fase só com o corte.
  - (b) grafo: sessão fake com três fases (`null`/`0`/`1`) conclui; `decision.made` sem `methods`.
  - (c) retomada de um run cuja convocação gravada está no formato 1 com `methods` (fixture escrita direto no `orch_run_step`) conclui sem erro.
- **Where**: `tests/e2e/admin/test_admin_routes.py`, `tests/e2e/admin/test_studio_squad_put.py`, `tests/e2e/test_graph_convene.py`
- **Depends on**: T7, T8, T9, T10, T11, T12
- **Requirement**: MET-05, MET-08..11 (integração), Success Criteria
- **Done when**: os três cenários passam; `git diff --stat migrations/` mostra só a `v4_0009`.
- **Tests**: e2e
- **Gate**: e2e

### T14 — Estúdio: controle no cartão da fase (P2, `apps/web`)

- **What**: tipo `injectMethods: number | null` no spec da fase; leitura da ficha (`squad-ficha-v3.ts`); envio no payload do painel (`studio-payload.ts`); controle "Métodos que as lentes recebem" (Todos · Nenhum · Até N) em `PhaseSection.tsx`, oculto sem participantes.
- **Where**: `apps/web/src/features/aira-squad/studio/lib/{studio-types,squad-ficha-v3,studio-payload}.ts`, `.../compose/sections/PhaseSection.tsx`
- **Depends on**: T11, T12 (contrato no ar)
- **Requirement**: MET-16
- **Tools**: Skill `aira-front`
- **Done when**: ler → editar → salvar → reler preserva os três estados; fase sem participantes não mostra o controle.
- **Tests**: unit vitest nos testes vizinhos (`squad-ficha-v3`, `studio-payload`, `PhaseSection`)
- **Gate**: web
- **Deploy**: squad (com a migration aplicada) **antes** do front

### T15 — Documentação

- **What**: AD nova em `apps/api-ai-squad/docs/decisions.md` (revisão da AD-26: métodos voltam à lente, corte autorado `inject_methods`, base no vault); atualizar `docs/metodos-e-dossies.md` (camada 2 sem métodos, corte do autor, `used_methods`); marcar CONV-06..09 e CONV-18 como **Superseded** na spec da convocação, com link; atualizar a traceability desta spec.
- **Where**: `apps/api-ai-squad/docs/decisions.md`, `apps/api-ai-squad/docs/metodos-e-dossies.md`, `.specs/features/api-ai-squad-v4-convocacao-da-fase/spec.md`, `.specs/features/api-ai-squad-v4-metodos-escolha-da-lente/spec.md`
- **Depends on**: T13
- **Requirement**: MET-18
- **Done when**: os documentos refletem o comportamento final; o grep de "designa" em `docs/` só aparece no histórico da AD-26.
- **Tests**: none
- **Gate**: —

---

## Validação pré-aprovação

### Check 1 · Granularidade

| Task | Entregável único? | OK |
|---|---|---|
| T1 | Uma coluna (migration + seus dois espelhos ORM, inseparáveis para o `alembic check`) | ✅ |
| T2 | Um campo do plano + seu codec | ✅ |
| T3 | Um conceito (métodos usados) em três tipos de domínio acoplados por serialização | ✅ |
| T4 | Um campo do domínio admin + sua regra | ✅ |
| T5 | Dois templates de uma mesma chamada | ✅ |
| T6 | Um builder | ✅ |
| T7 | Um serviço | ✅ |
| T8 | Um módulo de domínio (+ o fake que o espelha) | ✅ |
| T9–T12 | Um arquivo cada | ✅ |
| T13 | Um conjunto de aceite | ✅ |
| T14 | Um controle de tela e seu fio (MR à parte) | ✅ |
| T15 | Documentação | ✅ |

### Check 2 · Diagrama × `Depends on`

| Task | Depends on (definição) | No diagrama | OK |
|---|---|---|---|
| T1–T6 | — | Fase 1 / T6 sem seta | ✅ |
| T7 | T2, T3, T6 | `T2,T3,T6 ──→ T7` | ✅ |
| T8 | T5, T7 | `T5,T7 ──→ T8` | ✅ |
| T9 | T1, T2 | `T1,T2 ──→ T9` | ✅ |
| T10 | T1, T4 | `T1,T4 ──→ T10` | ✅ |
| T11 | T4 | `T4 ──→ T11` | ✅ |
| T12 | T4 | `T4 ──→ T12` | ✅ |
| T13 | T7, T8, T9, T10, T11, T12 | idem | ✅ |
| T14 | T11, T12 | idem | ✅ |
| T15 | T13 | idem | ✅ |

### Check 3 · Testes co-localizados

| Task | Camada | Teste exigido | Na task | OK |
|---|---|---|---|---|
| T1 | migration/ORM | integração (pg) | e2e T13 + gate migration | ✅ |
| T2, T3, T4, T8 | domínio | unit | unit | ✅ |
| T5, T6 | prompts | unit + goldens | unit | ✅ |
| T7 | serviço | unit (fakes) | unit | ✅ |
| T9, T10 | persistência | pg | T13 (e unit onde houver fake) | ✅ |
| T11, T12 | HTTP | unit de rota | unit | ✅ |
| T13 | aceite | e2e | e2e | ✅ |
| T14 | front | vitest | vitest | ✅ |
| T15 | docs | — | — | ✅ |

---

## Requirement → Task

| Req | Tasks |
|---|---|
| MET-01 | T5, T8 |
| MET-02 | T8 |
| MET-03 | T6, T7 |
| MET-04 | T7 |
| MET-05 | T8, T13 |
| MET-06 | T8 |
| MET-07 | T6, T7, T8 |
| MET-08 | T1, T13 |
| MET-09 | T4, T10, T11, T13 |
| MET-10 | T12, T13 |
| MET-11 | T2, T9, T13 |
| MET-12..15 | T6, T7 |
| MET-16 | T14 |
| MET-17 | T3, T7 |
| MET-18 | T15 |

**Coverage:** 18/18 requisitos mapeados.
