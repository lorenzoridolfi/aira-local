"""Contratos da v3: o corpo de escrita e as respostas das quatro entidades.

**A ficha é o corpo mais metadados.** `GET /{slug}` devolve exatamente as chaves que o
`PUT /{slug}` aceita, mais `version`/`status`/`updated_at`/`published_at`. Isso faz
`GET → editar → PUT` ser o fluxo inteiro, e é também o que permite a comparação de
"nada mudou" (`escrita.canonico`) sem depender do `content_hash` que o ingestor calculou
sobre o ARQUIVO.

Três ausências deliberadas:

- `model` (agente) e `quality_gate_judge_model` (squad) não existem aqui, nem na entrada
  nem na saída. Nenhuma rota revela ao cliente qual LLM roda no backend
  (`test_nao_vaza_llm.py`), e aceitá-los no corpo seria deixar o cliente escolher o
  modelo. A versão nova herda o valor da anterior (`context.md`, P-2).
- `tenant_id`, `created_by`, `origin`, `source_path`, `content_hash`: o servidor carimba
  ou calcula. Mandá-los é 422 (`extra="forbid"`).
- ids internos: toda aresta é por SLUG.

⚠ `persona` está no corpo e na ficha do agente, mas NUNCA no resumo da lista (P-3): é o
system prompt do spawn, e só sai quando alguém abre a ficha para editá-la.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Annotated, Any, Literal, Union

from pydantic import (
    AliasChoices,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

# Os cinco do `CHECK` de `expert_version.archetype` (`ai_crew/models.py:ARQUETIPOS`).
Arquetipo = Literal["expert", "thinking-lens", "stakeholder", "evaluator", "synthesizer"]
# Os três do `CHECK` de `method_version.kind`.
TipoDeMetodo = Literal["technique", "framework", "rubric"]
# Os três do `CHECK` de `squad_phase.hitl` (`ai_crew/models.py:PAUSAS`): a fase pausa
# nunca, só com a sessão em Manual, ou sempre (mesmo em Auto).
Pausa = Literal["nunca", "manual", "sempre"]

_SLUG = re.compile(r"^[a-z0-9][a-z0-9_-]*$")


class _Corpo(BaseModel):
    """Chave desconhecida é 422, como em `corpus.entities` e em `routes/studio.py`."""

    model_config = ConfigDict(extra="forbid")


def _slug_valido(v: str) -> str:
    if not _SLUG.match(v or ""):
        raise ValueError(
            "slug inválido: use minúsculas, dígitos, '-' ou '_', começando por letra ou dígito"
        )
    return v


def _nome_nao_vazio(v: str) -> str:
    if not (v or "").strip():
        raise ValueError("o nome não pode ser vazio")
    return v.strip()


def _sem_repetidos(itens, chave, rotulo: str) -> None:
    vistos: set = set()
    for item in itens:
        k = chave(item)
        if k in vistos:
            raise ValueError(f"{rotulo} repetido: {k!r}")
        vistos.add(k)


class _Identificado(_Corpo):
    slug: str
    name: str

    @field_validator("slug")
    @classmethod
    def _v_slug(cls, v: str) -> str:
        return _slug_valido(v)

    @field_validator("name")
    @classmethod
    def _v_nome(cls, v: str) -> str:
        return _nome_nao_vazio(v)


# ═══════════════════════ AGENTE (`expert`) ═══════════════════════


class MetodoDoAgente(_Corpo):
    method_slug: str
    purpose: str | None = None
    modes: list[str] = Field(default_factory=list)
    ordinal: int


class FatiaDoAgente(_Corpo):
    filename: str
    purpose: str | None = None


class DossieDoAgente(_Corpo):
    dossier_slug: str
    slices: list[FatiaDoAgente] = Field(default_factory=list)

    @model_validator(mode="after")
    def _fatias_unicas(self):
        # PK de `expert_dossier_slice` é (versão do agente, fatia): a segunda linha
        # sobrescreveria o `purpose` da primeira em silêncio.
        _sem_repetidos(self.slices, lambda f: f.filename, f"fatia do dossiê {self.dossier_slug}")
        return self


class AgentCorpo(_Identificado):
    archetype: Arquetipo
    description: str | None = None
    persona: str | None = None
    tensions: list[str] = Field(default_factory=list)
    uses_methods: bool = False
    uses_dossiers: bool = False
    uses_datasets: bool = False
    default_knowledge: list[str] = Field(default_factory=list)
    # ── Crachá ────────────────────────────────────────────────────────────────
    # Avatar, grupo e traços passaram a ser autorados em `b4d7f2e6c318`; antes vinham da
    # vitrine `crew.experts`, que é derivada e não tem posse nem versionamento.
    avatar_url: str | None = None
    #: ⚠ O campo se chama `group_label` porque `GROUP` é reservada no SQL e o `ai_crew`
    #: monta consulta por f-string a partir de `leitura.CAMPOS`. O CONTRATO expõe `group`.
    #: `_crud.normalizar` e `escrita.gravar` trabalham por NOME de campo, então o nome
    #: precisa ser o da coluna — e só o alias atravessa para o cliente.
    group_label: str | None = Field(
        default=None,
        validation_alias=AliasChoices("group", "group_label"),
        serialization_alias="group",
    )
    traits: list[str] = Field(default_factory=list)
    methods: list[MetodoDoAgente] = Field(default_factory=list)
    dossiers: list[DossieDoAgente] = Field(default_factory=list)

    @model_validator(mode="after")
    def _arestas_unicas(self):
        _sem_repetidos(self.methods, lambda m: m.method_slug, "método")
        _sem_repetidos(self.dossiers, lambda d: d.dossier_slug, "dossiê")
        return self


# ═══════════════════════ MÉTODO ═══════════════════════


class MethodCorpo(_Identificado):
    kind: TipoDeMetodo
    description: str | None = None
    sources: list[str] = Field(default_factory=list)
    modes: list[str] = Field(default_factory=list)
    body: str | None = None
    #: `path` de um `visual_artifact` de categoria `method`.
    visual_artifact_path: str | None = None


# ═══════════════════════ DOSSIÊ ═══════════════════════


class FatiaDoDossie(_Corpo):
    filename: str
    slice: str
    sources: list[str] = Field(default_factory=list)
    body: str | None = None
    ordinal: int


class DossierCorpo(_Identificado):
    description: str | None = None
    sources: list[str] = Field(default_factory=list)
    index_body: str | None = None
    #: TODAS as fatias do dossiê. Omitir uma que já existe é 422 (P-4): o schema não tem
    #: como apagar fatia publicada, e ignorar a omissão seria mentir sobre o resultado.
    slices: list[FatiaDoDossie] = Field(default_factory=list)

    @model_validator(mode="after")
    def _fatias_unicas(self):
        _sem_repetidos(self.slices, lambda f: f.filename, "fatia")
        return self


# ═══════════════════════ SQUAD ═══════════════════════


class PapelDoSquad(_Corpo):
    role_id: str
    archetype: Arquetipo | None = None
    hint: str | None = None
    min_count: int | None = None
    max_count: int | None = None
    ordinal: int


class FaseDoSquad(_Corpo):
    phase_id: str
    name: str | None = None
    primitive: str | None = None
    participants: list[str] = Field(default_factory=list)
    tasks: dict[str, Any] = Field(default_factory=dict)
    rounds: list[str] = Field(default_factory=list)
    slots: dict[str, Any] = Field(default_factory=dict)
    artifact: str | None = None
    variant: str | None = None
    gate: str | None = None
    hitl: Pausa = "nunca"
    ordinal: int
    #: A tarefa DA FASE (N2.1); `tasks` é a nuance por assento.
    task: str | None = None
    #: Teto de palavras. Ausente = calculado pela primitiva no motor.
    budget: int | None = Field(default=None, ge=0)
    #: A chave de onde "quem escreve" sai (`none`, `synthesize`, `record`…).
    consolidate: str | None = None
    #: Quem escreve, como o Estúdio mostra: slug do agente ou `orchestrator`.
    writer: str | None = None


class MembroDoSquad(_Corpo):
    agent_slug: str
    role_id: str
    dossier_slug: str | None = None
    ordinal: int


class SquadCorpo(_Identificado):
    description: str | None = None
    language: str = "pt-BR"
    orchestrator_title: str | None = None
    context: str | None = None
    posture: list[str] = Field(default_factory=list)
    backbone: str | None = None
    recipe_origin: str | None = None
    quality_gate_enabled: bool = False
    objective_goal: str | None = None
    objective_decision: str | None = None
    objective_truth: str | None = None
    context_strategic: str | None = None
    roles: list[PapelDoSquad] = Field(default_factory=list)
    phases: list[FaseDoSquad] = Field(default_factory=list)
    members: list[MembroDoSquad] = Field(default_factory=list)
    #: slug de um método (vai para `squad_method`).
    quality_gate_rubric: str | None = None
    #: `path` de um `visual_artifact` de categoria `readout`.
    readout_template: str | None = None
    #: slug do agente de fallback do sintetizador (fora de `members`).
    synthesizer_fallback_agent_slug: str | None = None

    @model_validator(mode="after")
    def _elenco_coerente(self):
        _sem_repetidos(self.roles, lambda p: p.role_id, "papel")
        _sem_repetidos(self.phases, lambda f: f.phase_id, "fase")
        # PK de `squad_expert` é (versão, agente): o mesmo agente não senta duas vezes.
        _sem_repetidos(self.members, lambda m: m.agent_slug, "agente no elenco")
        # INV-05 (FK composta `fk_squad_expert_papel`): não existe assento sem papel.
        # Validado aqui para virar 422 legível, e não IntegrityError no INSERT.
        papeis = {p.role_id for p in self.roles}
        for m in self.members:
            if m.role_id not in papeis:
                raise ValueError(
                    f"o agente {m.agent_slug!r} senta no papel {m.role_id!r}, que não está em roles"
                )
        return self


# ═══════════════════════ RESPOSTAS ═══════════════════════


class _Meta(BaseModel):
    version: int
    status: str
    updated_at: datetime
    published_at: datetime | None = None


class AgentFicha(AgentCorpo, _Meta):
    model_config = ConfigDict(extra="ignore")


class MethodFicha(MethodCorpo, _Meta):
    model_config = ConfigDict(extra="ignore")


class DossierFicha(DossierCorpo, _Meta):
    model_config = ConfigDict(extra="ignore")


class SquadFicha(SquadCorpo, _Meta):
    model_config = ConfigDict(extra="ignore")


class _Resumo(BaseModel):
    slug: str
    name: str
    description: str | None = None
    version: int
    status: str
    updated_at: datetime


class AgentResumo(_Resumo):
    archetype: str
    #: O crachá entra no resumo para que o card da lista não precise de uma chamada por
    #: agente. `persona` continua fora (P-3) — o crachá é público, o system prompt não.
    avatar_url: str | None = None
    group_label: str | None = Field(
        default=None,
        validation_alias=AliasChoices("group", "group_label"),
        serialization_alias="group",
    )
    traits: list[str] = Field(default_factory=list)


class MethodResumo(_Resumo):
    kind: str


class DossierResumo(_Resumo):
    slices_count: int


class SquadResumo(_Resumo):
    origin: str
    members_count: int


class RespostaDaGravacao(BaseModel):
    slug: str
    version: int
    status: str
    #: `criar_identidade` | `nova_versao` | `salvar_rascunho` | `inalterado`
    acao: str


class Referencia(BaseModel):
    entidade: str
    slug: str
    name: str


class RespostaEmUso(BaseModel):
    detail: str
    referenciado_por: list[Referencia]


# ── Participantes (`GET /squad/v3/participants`) ─────────────────────────────
#
# Agentes e personas numa lista só, para o Squad Studio. Spec e decisões em
# `.specs/features/squad-studio-participants/` (SSP-01 a SSP-04, design B4).
#
# Os dois tipos compartilham os campos de CARD (`_Participante`): é o que deixa o front
# desenhar o card e buscar sem saber de qual acervo o item veio. O que é de um só fica na
# subclasse, e `kind` é o discriminador.
#
# ⚠ Quem garante que nada sensível sai (`model`, `persona`, `dados`, `prompt_simulacao`) é
# a view `ai_crew.v_participants`, que não tem essas colunas — não este schema. O schema só
# desenha o que a view já entrega.


class GrupoDoParticipante(BaseModel):
    #: `None` no agente: o agente tem só um RÓTULO de grupo (`group_label`), sem identidade.
    id: str | None
    label: str
    description: str | None = None


class _Participante(BaseModel):
    #: Chave única da lista: `agent:<id>` ou `persona:<uuid>`. No escopo "tudo", dois
    #: tenants podem ter agentes com o mesmo `slug`; o `ref` nunca colide.
    ref: str
    name: str
    description: str | None
    avatar_url: str | None
    group: GrupoDoParticipante | None
    tags: list[str] = Field(default_factory=list)
    #: `None` = acervo compartilhado da MJV. Só agentes podem ser compartilhados.
    tenant_id: str | None


class ParticipanteAgente(_Participante):
    kind: Literal["agent"]
    #: É com o slug que o front abre a ficha (`GET /squad/v3/agents/{slug}`).
    slug: str
    archetype: str


class Demografia(BaseModel):
    idade: int | None = None
    genero: str | None = None
    profissao: str | None = None
    cidade: str | None = None


class ParticipantePersona(_Participante):
    kind: Literal["persona"]
    id: str
    demographics: Demografia


Participante = Annotated[
    Union[ParticipanteAgente, ParticipantePersona], Field(discriminator="kind")
]


class RespostaDosParticipantes(BaseModel):
    items: list[Participante]
