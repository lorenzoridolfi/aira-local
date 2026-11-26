# Métodos: escolha da lente — Design

**Spec**: `.specs/features/api-ai-squad-v4-metodos-escolha-da-lente/spec.md` · **Context**: `context.md`
**Status**: Draft · 2026-10-21

Caminhos relativos a `apps/api-ai-squad/` (backend) e a `apps/web/` (Estúdio). `O/` = `app/modules/orchestration/`, `A/` = `app/modules/admin/`.

---

## Architecture Overview

Duas mudanças independentes que se encontram em `run_lens`:

1. **A convocação encolhe**: escolhe só assentos. Nada da convocação chega mais à lente.
2. **O corte autorado nasce**: `inject_methods` sai do admin/Estúdio, é gravado em `orch_phase_settings`, entra em `PhaseSpec` e vira o `methods_limit` que `lens_tools`/`preinjected_material` já aceitam (a porta da v2 ficou pronta; falta o valor chegar).

```mermaid
flowchart LR
  subgraph Autoria
    ST[Estúdio · cartão da fase] -->|PanelPhaseIn.inject_methods| PNL[rota do painel AD-16]
    ADM[/api/v1/admin/squads/ · SquadPhaseIn/] --> W
    PNL --> W[writer]
    W --> OPS[(orch_phase_settings.inject_methods)]
  end
  subgraph Motor graph
    OPS --> SC[session_catalog._phase] --> PS[PhaseSpec.inject_methods]
    CV[convene: só assentos] --> TOP[fan-out dos convocados]
    TOP --> RL[run_lens]
    PS --> RL
    RL -->|methods_limit| LT[lens_tools / preinjected_material]
    LT --> TB[LensToolbox: abrir_metodo sobre o repertório]
    TB -->|inventory.opened_methods| LS[passo LENS.methods]
    LS --> PA[PhaseArtifactContent.used_methods]
  end
```

Antes: `run_lens` → `_designated_methods` → `designate(seat.methods, …)`.
Depois: `run_lens` → `seat.methods` + `methods_limit=phase.inject_methods`.

---

## Code Reuse Analysis

| Componente existente | Local | Uso |
|---|---|---|
| `lens_tools(..., methods_limit=)` | `O/application/engine/phases/prompts.py:423` | Já implementa `None` = catálogo inteiro, `0` = sem ferramenta, `N` = orçamento N (paridade `_arma_metodos`). Só passa a receber o valor |
| `_eligible` + `material_tools_methods` | `prompts.py:781`, `prompts/session/material_tools_methods.v1.txt` | Texto de catálogo da v2 ("seu repertório"), que volta a ser o único |
| `_preinjected_methods` | `prompts.py:~570` | Ganha o corte dos N primeiros (paridade `methods.resolve(limit)` da v2) |
| `MaterialInventory.opened_methods` | `O/application/engine/phases/toolbox.py` | Já preenchido nos dois caminhos; vira o `methods` do passo `LENS` |
| `orch_phase_settings` (C-5) | migration `v4_0001`; `O/infrastructure/persistence/own_models.py:236`; `A/infrastructure/persistence/tables.py:297` | Recebe a coluna; admin já lê e grava `completion_criteria` ali |
| Mescla do painel (AD-16) | `A/interfaces/http/compat/schemas.py:286` `merged_into` | Mesmo padrão: campo omitido mantém o corrente |
| `FilePromptRepository` (versão mais alta vence) | `O/application/engine/prompt_files.py:40-60` | `convene_system.v2.txt` e `convene_user.v2.txt` substituem a v1 sem código novo |
| Leitura tolerante de `Convocation.from_json` | `O/domain/convocation.py` | Já ignora chaves desconhecidas; basta parar de ler `methods` |

### Integration Points

| Sistema | Integração |
|---|---|
| RDS `ai_crew` | Migration `v4_0009` (DDL só em `orch_phase_settings`), aplicada pelo runbook `docs/deploy.md` **antes** do deploy do serviço |
| Front `apps/web` | Lê `inject_methods` da ficha v1 (`GET /squad/v1/squad/{slug}`, via `squad-ficha-v3.ts`) e envia no `PanelPhaseIn` (`studio-payload.ts`). Front antigo, sem o campo, não quebra nada: omitido = mantém |
| Stream / detalhe da sessão | `decision.made` perde `methods`; `designated_methods` vira `used_methods`. O front não lê nenhum dos dois hoje (grep em `apps/web/src`) |

---

## Components

### C1 · Domínio da convocação (só assentos)

- **Location**: `O/domain/convocation.py`
- **Muda**:
  - `CONVENE_SCHEMA`: `convocados.items` = `{assento}` (`required: ["assento"]`).
  - `ConvenedSeat` perde `methods`.
  - Saem `DesignatedMethod`, `Convocation.methods_for`, `_designated`, `_clip` e `PARA_QUE_MAX_CHARS`.
  - `validate_convocation` lê só `assento` e ignora `metodos` sem registrar descarte (MET-02).
  - `CONVOCATION_FORMAT_VERSION = 2`; `to_json`/`public_json` sem `methods` (MET-06).
  - `from_json` aceita os formatos 1 e 2 e descarta `methods` (MET-05).
- **Fica**: `Candidate.methods`/`CandidateMethod`. O orquestrador continua **vendo** o repertório de cada candidato, como perfil de quem escolher (o vault: "o único que enxerga o quadro inteiro"), mas não o designa.

### C2 · Prompts da convocação v2

- **Location**: `O/application/engine/prompts/convene/`
- **Novo**: `convene_system.v2.txt`, igual à v1 sem as regras de "designe os métodos" e "para_que", e com o texto "você decide quem do elenco trabalha nela" sem "e com quais métodos". Também uma linha nova: *"O repertório mostra o que cada um sabe fazer; quem escolhe o método é o especialista."*
- **Novo**: `convene_user.v2.txt`, com a última linha *"Responda no formato pedido: convocados (assento), dispensados (assento e motivo) e justificativa."*
- **Remove**: `material_methods_designated.v1.txt` e `material_tools_methods_designated.v1.txt`.
- **Fica**: `convene_prompts.py`. O bloco "Repertório:" do candidato é mantido; nenhum código muda, a v2 entra por versão.

### C3 · Material da lente sem designação, com corte

- **Location**: `O/application/engine/phases/prompts.py`
- **Interfaces**:
  - `lens_tools(seat, *, open_slice, open_method, mode="", dossier_limit=None, methods_limit=None)`: sai `designated_methods` e o ramo `DESIGNATED_TOOLS_TEMPLATE`.
  - `preinjected_material(seat, *, open_slice, open_method, mode="", methods_limit=None)`: sai `designated_methods` e entra `methods_limit`. `0` = sem bloco de métodos; `N` = `self._eligible(...)[:N]` antes do teto de caracteres (MET-15).
- **Remove**: `designate()`, `DESIGNATED_TOOLS_TEMPLATE`, `DESIGNATED_METHODS_TEMPLATE`, o parâmetro `template_name` de `_preinjected_methods`, `_ChainedPrompts` (`prompts.py:208`) e o parâmetro `designated=` do construtor e da fábrica (`prompts.py:323`, `:824`). O único uso deles era encadear os templates "designados" do diretório `convene/`.

### C4 · `SessionPhaseService`

- **Location**: `O/application/engine/phases/service.py`
- **Muda**:
  - `run_lens`: sai `_designated_methods`; passa `methods_limit=phase.inject_methods` aos dois caminhos.
  - `_finish_lens`: `content["methods"] = list(inventory.opened_methods)` (MET-17).
  - `consolidate`: `used_methods=_used_by_name(phase, contributions)` no lugar de `_designated_by_name(...)`.
  - `_candidates`: inalterado.
- **Remove**: `_designated_methods`, `_designated_by_name`. `_stored_convocation` continua, usado por `convene` e pela retomada.

### C5 · `LensContribution` e artefato da fase

- **Location**: `O/domain/session_text.py:247`, `O/domain/phase_artifact.py`, `O/domain/session_stream.py`, `service.py:_lens_from`
- **Muda**:
  - `LensContribution.methods: tuple[str, ...] = ()`; `_lens_from` lê `content.get("methods")` com tolerância.
  - `PhaseArtifactContent.designated_methods` → `used_methods` (mesmo tipo `tuple[tuple[str, tuple[str, ...]], ...]`). `from_json` lê `used_methods` e ignora `designated_methods` (MET-17.3).
  - `session_stream`: chave `used_methods`.

### C6 · Fake gateway

- **Location**: `O/infrastructure/llm/fake_gateway.py:127`
- **Muda**: a convocação simulada devolve `{"assento": ...}` sem `metodos`.
- **Fica**: a lente fake **não chama ferramentas** (conferido: nenhum `tool_calls` em `fake_gateway.py`). Por isso, MET-12..15 e MET-17 são cobertos em teste unitário do serviço com LLM roteirizado (o padrão de `test_service_convene.py`), não no e2e com o fake.

### C7 · Migration `v4_0009_phase_inject_methods`

- **Location**: `migrations/versions/20261021_v4_0009_phase_inject_methods.py`
- **Upgrade**: `ALTER TABLE ai_crew.orch_phase_settings ADD COLUMN inject_methods INTEGER NULL` + `ADD CONSTRAINT ck_orch_phase_settings_inject_methods CHECK (inject_methods IS NULL OR inject_methods >= 0)`.
- **Downgrade**: `DROP CONSTRAINT` + `DROP COLUMN`.
- `down_revision = "v4_0008_purge_archived"`.

### C8 · Modelos ORM das duas camadas

- `O/infrastructure/persistence/own_models.py` `PhaseSettingsModel`: `inject_methods: Mapped[int | None]` + `CheckConstraint("inject_methods IS NULL OR inject_methods >= 0", name="inject_methods")`, para manter o `alembic check`/autogenerate sem diff.
- `A/infrastructure/persistence/tables.py:297`: `Column("inject_methods", Integer)`.

### C9 · Admin: domínio, regras, leitura, escrita, HTTP

- `A/domain/entities.py` `SquadPhase.inject_methods: int | None = None`.
- `A/domain/rules.py`: `inject_methods < 0` → problema `phase {id!r}: inject_methods must be >= 0`, junto do `budget`.
- `A/infrastructure/persistence/reader.py:386`: `select(sp, ps.c.completion_criteria, ps.c.inject_methods)`; mapear em `:511`.
- `A/infrastructure/persistence/writer.py:399`: inserir `inject_methods`; condição da linha = `p.completion_criteria is not None or p.inject_methods is not None`.
- `A/interfaces/http/schemas.py`: `SquadPhaseIn.inject_methods: int | None = Field(default=None, ge=0, description=...)`, saída da ficha e exemplo; mapear nos dois `to_domain`/`from_domain` (`:596`, `:660`).
- `A/interfaces/http/compat/schemas.py` `PanelPhaseIn`:
  - `inject_methods: int | None = Field(default=None, ge=0)`.
  - `merged_into`: se `"inject_methods" in self.model_fields_set`, usa o valor enviado (inclusive `null`); senão, mantém `base.inject_methods` (MET-10).
- Conferir `A/domain/canonical.py`/`sheet.py`: se a forma canônica do squad (rascunho × publicada) lista campos explicitamente, incluir `inject_methods`.

### C10 · Motor: catálogo da sessão e cache

- `O/infrastructure/persistence/session_catalog.py`: carregar `PhaseSettingsModel` da versão (um `select` por `squad_version_id`) e passar `inject_methods` em `_phase(row, seats, settings)`.
- `O/domain/session_plan.py` `PhaseSpec.inject_methods: int | None = None`; `__post_init__` recusa negativo.
- `O/infrastructure/cache/session_codec.py`: serializa a chave e lê com `.get("inject_methods")`, então cache antigo = `None` (MET-11).

### C11 · Estúdio (P2)

- `web/src/features/aira-squad/studio/lib/squad-ficha-v3.ts`: ler `inject_methods` da fase da ficha para o `spec` da fase.
- `web/src/features/aira-squad/studio/lib/studio-payload.ts:~153`: enviar `inject_methods` no `PanelPhaseIn`.
- `web/src/features/aira-squad/studio/lib/studio-types.ts`: tipo `injectMethods: number | null` no spec da fase.
- `web/src/features/aira-squad/studio/compose/sections/PhaseSection.tsx`: controle "Métodos que as lentes recebem" com **Todos** · **Nenhum** · **Até N** (input numérico ≥ 1), oculto quando a fase não tem participantes. Seguir a skill `aira-front` (design system `@aira/ui`).

---

## Data Models

```python
# orch_phase_settings (ai_crew) — coluna nova
inject_methods INTEGER NULL  CHECK (inject_methods IS NULL OR inject_methods >= 0)

# O/domain/session_plan.py
@dataclass(frozen=True, slots=True)
class PhaseSpec:
    ...
    #: leitura.metodos do vault: None = repertório inteiro · 0 = nenhum · N = até N
    inject_methods: int | None = None

# O/domain/convocation.py — artefato v2
{"kind": "convocation", "version": 2,
 "convened": [{"key": "<role_id>/<expert>"}],
 "dismissed": [{"key": "...", "reason": "..."}],
 "rationale": "...", "degraded": false, "reason": null, "discards": []}

# passo LENS — content
{"text": ..., "ok": ..., "agent_name": ..., "role": ..., "seat_key": ..., "methods": ["<slug>", ...]}

# PhaseArtifactContent.to_json
{..., "used_methods": {"<agent_name>": ["<slug>", ...]}}
```

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto |
|---|---|---|
| `inject_methods` negativo no admin/painel | Pydantic `ge=0` → 422 com o caminho; `rules.py` como segunda defesa | Autor vê o campo com erro |
| Modelo devolve `metodos` na convocação | Ignorado na validação, sem descarte nem refação | Nenhum |
| Convocação v1 gravada (run antigo) | `from_json` aceita e descarta `methods` | A retomada segue, com o repertório inteiro |
| Artefato de fase com `designated_methods` | Lido e descartado | O detalhe antigo fica sem `used_methods` |
| Serviço novo sem a migration | O `SELECT` de `inject_methods` falha alto | Runbook: migrar antes; deploy só depois do `alembic current` = `v4_0009` |
| Front antigo sem o campo | Omitido = mantém o valor corrente | Nenhum |

---

## Tech Decisions

| Decisão | Por quê |
|---|---|
| Coluna em `orch_phase_settings`, não em `squad_phase` | A tabela é da v4 (C-5) e já guarda configuração de fase do admin; o acervo continua sem DDL (D-4, CONV-15) |
| Inteiro anulável para o tri-estado | O vault proíbe achatar em booleano (`04-injecao.md:64`); `null`/`0`/N cobrem `ausente`/`false`/N, e `true` = ausente |
| N = orçamento de aberturas no caminho de ferramentas | Paridade com a v2 (`toolbox._arma_metodos`); o catálogo inteiro aparece, e a lente escolhe quais N abrir. É o "a lente escolhe" do vault, mesmo sob corte |
| N = os N primeiros por `ordinal` na pré-injeção | Paridade com `methods.resolve(limit)`; sem ferramenta não há escolha a dar |
| Repertório continua no prompt da convocação | Ajuda a escolher assentos (perfil) sem designar; a regra nova no system diz que o método é do especialista |
| Prompts por versão nova (v2), não por edição da v1 | CONV-16: a `prompt_version` gravada nos passos distingue execuções antes e depois |
| `used_methods` no lugar de `designated_methods` | Vault, passo Registrar: "autoria e métodos preservados"; registra o que aconteceu, não o que foi mandado |
| Remover em vez de flag | Decisão do usuário (context.md) |

---

## Riscos e mitigação

- **Execução no meio do deploy:** fases já convocadas no formato 1 seguem com os assentos gravados e o repertório inteiro. É aceito (context.md).
- **Goldens de prompt da lente:** os do caminho "designados" saem; os da v2 (catálogo) voltam a cobrir. Rodar `test_prompts.py` e os goldens da sessão.
- **Mypy/contratos:** remover tipos públicos (`DesignatedMethod`) pode quebrar import em teste ou e2e. A task de limpeza faz o grep final por `designat|para_que|methods_for`.
