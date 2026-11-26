"""
Modelos do Crew Engine.

Dois grupos:
  · Definição (lidos do crew_v1 como dado): Agent, Recipe, RecipePhase, Squad…
  · Runtime (produzidos numa sessão): PhaseContribution, PhaseArtifact, SessionResult.
"""

from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


# ── Definição ───────────────────────────────────────────────────────────────

class Agent(BaseModel):
    slug: str
    name: str
    # expert | thinking-lens | stakeholder | evaluator
    archetype: str = "expert"
    description: str = ""
    # corpo do agent.md: a lente, o comportamento por modo — vira o system prompt.
    persona: str = ""


class RecipeRole(BaseModel):
    id: str
    archetype: str = ""
    hint: str = ""


class RecipePhase(BaseModel):
    id: str
    name: str = ""
    primitive: str = ""
    # ids de papel, ou ["all"]; vazio = fase de orquestrador (frame/síntese/consolidação)
    participants: list[str] = Field(default_factory=list)
    # papel -> tarefa concreta (pode conter a chave "orchestrator")
    tasks: dict[str, str] = Field(default_factory=dict)
    # rodadas nomeadas (round-robin sequencial): ex.: [defesa, contestacao, replica]
    rounds: list[str] = Field(default_factory=list)
    # id do entregável da fase (ex.: 00-briefing, 02-idea-raw): metadado de autoria,
    # NÃO consumido pelo runner (PhaseArtifact.name vem de phase.name).
    artifact: Optional[str] = None
    # modo da fase (ex.: anonima, nominal, mapa-de-acordo, turnos-adversariais):
    # injetado como hint na consolidação/orquestração (runner._phase_guidance).
    variant: Optional[str] = None
    # Gate HITL: quando preenchido, o motor pausa DEPOIS desta fase para o usuário
    # validar o que ela produziu (ex.: "framing" = problema+critérios; "winner" =
    # vencedora). None = fase sem checkpoint. Só pausa se a sessão pediu hitl.
    gate: Optional[str] = None


class Recipe(BaseModel):
    name: str
    backbone: str = ""
    roles: list[RecipeRole] = Field(default_factory=list)
    phases: list[RecipePhase] = Field(default_factory=list)
    # caminho (relativo ao skill) do template HTML do readout final — popula o
    # entregável navegável da síntese. None = sem template (fallback markdown).
    readout_template: Optional[str] = None


class SquadMemberBinding(BaseModel):
    role: str
    agent: str
    # Slug de dossiê em library/knowledge/dossiers/{slug}/ — âncora factual da lente
    # (grounding-protocol: o agente lê APENAS o próprio dossiê). None = sem dossiê.
    dossier: Optional[str] = None


class QualityGate(BaseModel):
    """Verificação independente do entregável (opt-in por manifesto). `enabled` liga
    o passo; `rubric` (opcional) aponta uma rubrica de domínio em
    library/knowledge/methods/. Sem rubric, o verificador aplica as 6 dimensões
    canônicas da primitiva independent-check."""
    enabled: bool = False
    rubric: Optional[str] = None


class Squad(BaseModel):
    name: str
    recipe: str
    description: str = ""
    language: str = "pt-BR"
    orchestrator_title: str = "Facilitador"
    members: list[SquadMemberBinding] = Field(default_factory=list)
    synthesizer: Optional[str] = None
    # Verificação independente do entregável (None = sem gate; o motor pula o passo).
    quality_gate: Optional[QualityGate] = None
    # Contexto do domínio do time (team.md "Contexto do domínio" + cliente da
    # síntese, condensado no manifesto): entra no system do orquestrador e dos
    # spawns. Vazio = time sem sabor de domínio (comportamento anterior).
    context: str = ""
    # Posturas sempre-ativas do time (team.md posture.extra): regras de condução
    # que entram no system do orquestrador. Não vão aos agentes (a lente de cada
    # um vem da persona + task da fase).
    posture: list[str] = Field(default_factory=list)


class VisualBundle:
    """Tudo que o Jinja precisa para renderizar UM readout, numa consulta só.

    `templates` é chaveado por caminho completo E por basename, porque as duas grafias
    circulam: a receita guarda o caminho (`library/visual-artifacts/readout-x.html`),
    mas o próprio template importa os partials pelo nome cru
    (`{% import "_readout.html" %}`). Um DictLoader com só uma das grafias quebra em
    runtime, na hora de renderizar — não no teste do bundle.

    Mora aqui, e não no `store_corpus`, pelo mesmo motivo de `Recipe` e `Squad`: é o
    que a camada de persistência TRADUZ para o motor consumir. `store_corpus` continua
    reexportando o nome para quem já o importava de lá.
    """

    __slots__ = ("templates", "context_schema", "entry")

    def __init__(self, templates: dict[str, str], context_schema: dict, entry: str) -> None:
        self.templates = templates
        self.context_schema = context_schema
        self.entry = entry


# ── Runtime ─────────────────────────────────────────────────────────────────

class PhaseContribution(BaseModel):
    agent_slug: str
    agent_name: str
    role: str
    text: str
    # False quando a chamada do membro falhou (fail-soft) — alimenta a degradação
    ok: bool = True


class PhaseArtifact(BaseModel):
    phase_id: str
    name: str
    primitive: str
    # consolidado da fase (markdown) — a fonte da verdade do passo
    text: str
    # nomes dos agentes/lentes que alimentaram a fase (author-legend)
    contributors: list[str] = Field(default_factory=list)
    # rastreio de degradação: membros que responderam de verdade vs. esperados
    contributors_ok: int = 0
    contributors_total: int = 0
    # False quando o passo de orquestração da fase (consolidação/síntese/round-robin)
    # falhou. Força degradação mesmo com o painel de membros completo: o gap de um
    # orquestrador que caiu não pode ficar invisível (fail loud, não baixo).
    phase_ok: bool = True


class Deliverable(BaseModel):
    """Entregável final navegável — template HTML da receita populado com o JSON
    da síntese. Carrega a meta de degradação pra UI não tratar parcial como pleno."""
    html: str = ""
    degraded: bool = False
    panel_ok: int = 0
    panel_total: int = 0
    # slots que ficaram sem fonte (marcados "não disponível", nunca inventados)
    missing_slots: list[str] = Field(default_factory=list)
    # JSON estruturado da síntese (meta + análise normalizada) — a MESMA fonte que
    # rendeu o HTML. Exposto pra UI montar um entregável nativo navegável (em vez de
    # só embutir o HTML). None quando a receita não estrutura (cai no markdown).
    data: Optional[dict] = None


class VerdictDimension(BaseModel):
    """Uma dimensão da rubrica avaliada pelo verificador independente."""
    dimensao: str
    status: str = ""  # ok | ressalva | falha | não avaliado
    observacao: str = ""


class VerdictItem(BaseModel):
    """Item apontado pelo verificador, classificado por severidade."""
    severidade: str = ""  # alta | media | baixa
    item: str = ""


class Verdict(BaseModel):
    """Veredito da verificação independente do entregável (quality-gate). Contexto
    fresco, rubrica dimensão a dimensão. `ok=False` quando a chamada/parse falhou
    (fail-soft) — a UI mostra 'verificação indisponível' em vez de quebrar."""
    veredito: str = ""  # pass | pass-com-ressalvas | fail
    dimensoes: list[VerdictDimension] = Field(default_factory=list)
    itens: list[VerdictItem] = Field(default_factory=list)
    ok: bool = True


class PausedGate(BaseModel):
    """Gate HITL pendente: a sessão pausou após a fase `phase_id` esperando o
    usuário validar (`kind`: "framing" = problema+critérios; "winner" = vencedora)."""
    kind: str
    phase_id: str


class RunBundle(BaseModel):
    """TUDO que uma run consome do banco, carregado de uma vez só.

    Existe para que o worker (thread daemon) faça UMA travessia `db.db_call` em vez de
    uma por entidade: manifesto, receita, um agente por membro, um dossiê por membro,
    rubrica, template do readout, mais o modo HITL a cada gate. Medido nos seis times do
    catálogo, isso dava de 8 a 14 travessias por sessão (média 10,5), e a retomada de
    gate somava outras 2. Tudo imutável durante a run — o corpus não muda no meio de uma
    sessão —, então carregar em partes só pagava latência.

    `frozen=True` não é preciosismo: o bundle é lido pelas threads do
    `ThreadPoolExecutor` do `_spawn`. Imutável, não há o que sincronizar.

    `arbitrary_types_allowed` existe por causa de `VisualBundle`, que é uma classe com
    `__slots__` (não pydantic) porque carrega HTML de template, não dado validável.
    """

    model_config = ConfigDict(frozen=True, arbitrary_types_allowed=True)

    squad: Squad
    recipe: Recipe
    # slug → Agent: membros do manifesto MAIS o synthesizer (que o manifesto declara
    # como campo de topo, e algumas fases bindam sob demanda).
    agents: dict[str, Agent] = Field(default_factory=dict)
    # agent_slug → dossiê já concatenado e CAPADO pela política do motor.
    dossiers: dict[str, str] = Field(default_factory=dict)
    # Rubrica de domínio do quality-gate. None = manifesto sem rubrica (o verificador
    # cai nas dimensões canônicas) — não é "falhou ao carregar".
    rubric: Optional[str] = None
    # Template do readout + partials. None = receita sem template (fallback markdown).
    visual: Optional[VisualBundle] = None
    # Só na retomada de gate: fases já concluídas e ajustes do facilitador. Numa run
    # nova nascem vazios, sem consultar sessão nenhuma.
    done_artifacts: list[PhaseArtifact] = Field(default_factory=list)
    adjustments: dict[str, str] = Field(default_factory=dict)


class SessionResult(BaseModel):
    session_id: str
    squad: str
    recipe: str
    challenge: str
    # "running" (rodando/concluído pelo runner) | "paused" (parado num gate) — o
    # store persiste como "awaiting"; "done"/"error" são setados pela rota.
    status: str = "running"
    error: Optional[str] = None
    # Gate pendente quando status == "paused"; None nas demais situações.
    paused_gate: Optional[PausedGate] = None
    artifacts: list[PhaseArtifact] = Field(default_factory=list)
    # readout: markdown (fallback/compat) ou HTML do entregável, conforme format
    readout: str = ""
    readout_format: str = "markdown"  # "markdown" | "html"
    deliverable: Optional[Deliverable] = None
    # Modelos que de fato rodaram a sessão: {"geral": "provider:model", "synth": "…"}.
    # Auditoria — o serviço não tem default, então isto é o registro do que foi
    # escolhido (por config ou por override) no momento da criação.
    models_effective: Optional[dict[str, str]] = None
