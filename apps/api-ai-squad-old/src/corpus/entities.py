"""Entidades do corpus — 14 modelos, um por tabela `crew_*` do schema do serviço.

Espelham os documentos de `crew_data/` e `crew_data/squads/` DEPOIS do parse, antes da
persistência. Convenções que valem para todos:

- `model_config = ConfigDict(extra="forbid")` em **todos**. É o que impede a perda
  silenciosa que já aconteceu com `slots:` (existe no YAML de `ideation-workshop`, o
  `engine/models.RecipePhase` não tem o campo, o loader descarta sem avisar). Campo novo
  no corpus quebra o parse e obriga uma decisão explícita.
- `source_path` + `content_hash` nas entidades-raiz: procedência e detecção de drift entre
  o banco (espelho) e o filesystem (fonte da verdade).
- `ordinal` preserva a ordem do documento. Em duas entidades ele é parte da IDENTIDADE,
  porque a chave "natural" não é única no corpus real — ver `AgentDossierBinding` e
  `ManifestMemberDoc`.

Os `Literal[...]` listam os valores OBSERVADOS no corpus, não um vocabulário imaginado.
Valor novo falha aqui, e não silenciosamente três camadas abaixo.
"""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

# Campos do agente que NUNCA podem sair numa resposta ao cliente: `model` identifica o
# modelo de LLM e `persona` é o system prompt. `/squad/*` está exposto sem autenticação,
# então qualquer serializador de agente precisa consultar este conjunto.
SENSITIVE_AGENT_FIELDS = frozenset({"model", "persona"})

# Arquétipos observados nos 22 agentes: expert(8), stakeholder(7), thinking-lens(5),
# evaluator(1), synthesizer(1).
Archetype = Literal["expert", "thinking-lens", "stakeholder", "evaluator", "synthesizer"]

# `technique`(41) e `rubric`(1) existem em disco; `framework` é citado pelos INDEX e
# aceito para não quebrar a primeira ingestão de um card novo desse tipo.
MethodKind = Literal["technique", "framework", "rubric"]

# Dono do artefato: método (`visual-artifact:`), receita (`readout-template:`) ou nenhum
# (`_readout.html`, `_readout-base.css` — partials do Jinja).
ArtifactCategory = Literal["method", "readout", "partial"]


class CorpusError(Exception):
    """Falha de leitura ou de integridade do corpus, sempre nomeando a origem.

    O motor é fail-soft em três pontos (`_split_frontmatter` devolve `{}`, `load_dossier`
    devolve `""`, `list_squads` engole com `except Exception: continue`). O parser do
    corpus diverge de propósito: erro de corpus tem de aparecer no parse, não no meio de
    uma sessão que já gastou LLM.
    """

    def __init__(self, message: str, *, origin: str, field: Optional[str] = None) -> None:
        self.origin = origin
        self.field = field
        local = f"{origin}:{field}" if field else origin
        super().__init__(f"{local}: {message}")


class _CorpusModel(BaseModel):
    """Base comum: proíbe campo desconhecido (ver docstring do módulo)."""

    model_config = ConfigDict(extra="forbid")


# ── Artefatos visuais ───────────────────────────────────────────────────────


class VisualArtifactDoc(_CorpusModel):
    """Template HTML de `library/visual-artifacts/`.

    `path` (relativo à raiz do corpus) é a identidade porque é EXATAMENTE a string que
    `visual-artifact:` e `readout-template:` guardam — a FK casa sem transformação.
    """

    path: str
    filename: str
    category: ArtifactCategory
    html: str
    # Contrato JSON do readout (`readout-<receita>.context.json`), injetado no prompt de
    # estruturação da síntese. Só os 7 readouts têm.
    context_schema: Optional[str] = None
    source_path: str
    content_hash: str


# ── Agentes ─────────────────────────────────────────────────────────────────


class AgentDoc(_CorpusModel):
    """Agente de `library/agents/{slug}.md`: frontmatter + persona (o corpo em prosa)."""

    slug: str
    name: str
    archetype: Archetype
    description: str = ""
    # ⚠ SENSÍVEL — identificador de modelo de LLM. 16 dos 22 declaram `haiku`.
    model: Optional[str] = None
    # `methods:`/`dossiers:`/`datasets:` são BOOLEANOS no frontmatter, não listas: a lista
    # real vive nas tabelas de prosa do corpo (`## Seus instrumentos`, `## Seus dossiês`).
    uses_methods: bool = False
    uses_dossiers: bool = False
    uses_datasets: bool = False
    default_knowledge: list[str] = Field(default_factory=list)
    # ⚠ SENSÍVEL — o corpo do markdown vira o system prompt do spawn.
    persona: str = ""
    source_path: str
    content_hash: str


class AgentTension(_CorpusModel):
    """Aresta de `tensions:` — auto-referência N:N entre agentes (39 arestas)."""

    agent_slug: str
    tension_slug: str
    ordinal: int

    @model_validator(mode="after")
    def _sem_auto_tensao(self) -> "AgentTension":
        # A FK auto-referencial aceitaria a linha; tensão consigo mesmo não é tensão.
        if self.agent_slug == self.tension_slug:
            raise ValueError(f"agente '{self.agent_slug}' declara tensão consigo mesmo")
        return self


class AgentMethodBinding(_CorpusModel):
    """Linha da tabela `## Seus instrumentos` do agente (100 arestas em 17 agentes).

    Os 5 agentes stakeholder têm `methods: false` e tabela vazia — ausência legítima.
    """

    agent_slug: str
    method_slug: str
    purpose: str = ""
    modes: list[str] = Field(default_factory=list)
    ordinal: int


class AgentDossierBinding(_CorpusModel):
    """Linha da tabela `## Seus dossiês` do agente.

    A identidade é `(agent_slug, ordinal)` e NÃO `(agent_slug, dossier_slug)`: 4 agentes
    (`analista-de-mercado`, `especialista-de-setor-financeiro`,
    `gestora-de-risco-e-compliance`, `pesquisador-de-design`) declaram duas ou três linhas
    para o MESMO dossiê, cada uma com um grupo de arquivos e um propósito diferentes.
    São 11 linhas cobrindo 6 pares (agente, dossiê).
    """

    agent_slug: str
    dossier_slug: str
    files: list[str] = Field(default_factory=list)
    purpose: str = ""
    ordinal: int


# ── Métodos ─────────────────────────────────────────────────────────────────


class MethodDoc(_CorpusModel):
    """Card de `library/knowledge/methods/{slug}.md` (42 no corpus)."""

    slug: str
    name: str
    kind: MethodKind
    description: str = ""
    sources: list[str] = Field(default_factory=list)
    # `visual-artifact: none` (11 dos 42) vira None: a string literal violaria a FK para
    # `crew_visual_artifacts.path`.
    visual_artifact_path: Optional[str] = None
    modes: list[str] = Field(default_factory=list)
    body: str = ""
    source_path: str
    content_hash: str

    @field_validator("visual_artifact_path", mode="before")
    @classmethod
    def _none_literal_vira_null(cls, v: object) -> object:
        return None if isinstance(v, str) and v.strip() == "none" else v


# ── Dossiês ─────────────────────────────────────────────────────────────────


class DossierDoc(_CorpusModel):
    """Dossiê de `library/knowledge/dossiers/{slug}/` — o `INDEX.md` é a entidade-pai."""

    slug: str
    name: str
    description: str = ""
    sources: list[str] = Field(default_factory=list)
    index_body: str = ""
    source_path: str
    content_hash: str


class DossierSliceDoc(_CorpusModel):
    """Fatia temática do dossiê (os `.md` que não são o INDEX)."""

    dossier_slug: str
    slice: str
    filename: str
    sources: list[str] = Field(default_factory=list)
    body: str = ""
    ordinal: int
    content_hash: str


# ── Receitas ────────────────────────────────────────────────────────────────


class RecipeRoleDoc(_CorpusModel):
    """Papel (socket) declarado por uma receita — 34 no corpus."""

    recipe_slug: str
    role_id: str
    archetype: str = ""
    hint: str = ""
    # Só 3 dos 34 papéis declaram cardinalidade (`advisor ×4-6`, `stakeholder ×4-6`,
    # `panelist ×3-4`). None ≠ 0: zero participantes seria outra coisa.
    min_count: Optional[int] = None
    max_count: Optional[int] = None
    ordinal: int


class RecipePhaseDoc(_CorpusModel):
    """Fase de uma receita — 53 no corpus.

    `phase_id` é string porque o `engine/loader.py` já estringifica (`str(p["id"])`);
    manter Text preserva a semântica atual do motor.
    """

    recipe_slug: str
    phase_id: str
    name: str = ""
    primitive: str = ""
    participants: list[str] = Field(default_factory=list)
    tasks: dict[str, str] = Field(default_factory=dict)
    rounds: list[str] = Field(default_factory=list)
    # `slots` existe em 1 fase (ideation-workshop, id=2) e o motor NÃO tem o campo —
    # descarta em silêncio. Aqui é preservado.
    slots: dict[str, str] = Field(default_factory=dict)
    artifact: Optional[str] = None
    variant: Optional[str] = None
    gate: Optional[str] = None
    hitl: bool = False
    ordinal: int

    @field_validator("participants", mode="before")
    @classmethod
    def _string_vira_lista(cls, v: object) -> object:
        # `participants: all` aparece como escalar no YAML de ideation-workshop.
        return [v] if isinstance(v, str) else v


class RecipeDoc(_CorpusModel):
    """Receita de `engine/session-recipes/{slug}.md` (9 no corpus)."""

    slug: str
    name: str
    backbone: str = ""
    # Caminho do readout final, relativo à raiz do corpus. 9/9 resolvem hoje.
    readout_template: Optional[str] = None
    body: str = ""
    source_path: str
    content_hash: str


# ── Manifestos de time ──────────────────────────────────────────────────────


class ManifestMemberDoc(_CorpusModel):
    """Membro de um manifesto: o binding papel→agente.

    A identidade é `(manifest_slug, ordinal)`: o mesmo papel se repete num manifesto
    (`panelist` ×3 nos comitês de crise), então `(manifest_slug, role)` colidiria.

    `recipe_slug` é denormalizado de propósito — é a metade esquerda da FK composta
    `(recipe_slug, role)` → `crew_recipe_roles`, que torna impossível plugar um agente num
    papel que a receita não tem.
    """

    manifest_slug: str
    recipe_slug: str
    role: str
    agent_slug: str
    # Slug de dossiê que ancora a lente deste membro (1 dos 24 declara).
    dossier_slug: Optional[str] = None
    ordinal: int


class ManifestDoc(_CorpusModel):
    """Manifesto de `crew_data/squads/{slug}.yaml` (6 no corpus)."""

    slug: str
    name: str
    recipe_slug: str
    description: str = ""
    language: str = "pt-BR"
    orchestrator_title: str = "Facilitador"
    # Papel interno de consolidação — é um slug de AGENTE, não um papel da receita.
    synthesizer_agent: Optional[str] = None
    quality_gate_enabled: bool = False
    # Rubrica de domínio: slug de método com `kind: rubric` (`readout-workshop`).
    quality_gate_rubric: Optional[str] = None
    context: str = ""
    posture: list[str] = Field(default_factory=list)
    source_path: str
    content_hash: str


# ── Auditoria da ingestão ───────────────────────────────────────────────────


class IngestRun(_CorpusModel):
    """Uma execução do ingestor — prova do que entrou, quando e a partir de onde."""

    started: str
    finished: str
    source_dir: str
    squads_dir: str
    status: Literal["ok", "error"]
    error: Optional[str] = None
    totals: dict[str, int] = Field(default_factory=dict)
    corpus_hash: str
