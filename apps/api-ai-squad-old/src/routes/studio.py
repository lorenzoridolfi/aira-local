"""Squad Studio: a escrita do painel no corpus versionado (`ai_crew`).

**É a primeira rota de escrita de corpus deste serviço.** Até aqui as 31 rotas ou liam o
catálogo ou mexiam em sessão; o Estúdio era um reducer em memória cujo próprio comentário
dizia "nada daqui persiste além da aba".

Montado sob `/squad` (ver `main.py`), logo o path externo é
`PUT /squad/studio/squads/{slug}`.

Três regras governam o módulo:

1. **O dono vem do token, nunca do corpo.** `tenant_id` e `created_by` são carimbados
   pelo servidor. Aceitá-los do cliente é o defeito que fez persona nascer no tenant
   `0000` e levou 11 dias para aparecer.
2. **Chave desconhecida no corpo é 422.** O contrato é `SquadDoc`, com `extra="forbid"`
   herdado de `corpus.entities`. O Estúdio tem uma dúzia de campos que ele mesmo chama de
   "rascunho local" (`orchestratorRights`, `briefing`, `rationale`…) e que não têm coluna:
   é melhor recusar alto do que gravar metade em silêncio.
3. **Escrever é uma transação só.** Um assento apontando um agente que não existe desfaz
   a gravação inteira — não sobra identidade órfã.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.concurrency import run_in_threadpool

import config
import db
import studio_compose
from ai_crew import writer
from ai_crew.entities import SquadDoc
from ai_crew.models import SCHEMA
from corpus.entities import ManifestMemberDoc, RecipePhaseDoc, RecipeRoleDoc
from llm.provider import get_llm_provider, medindo
from llm.usage import OP_STUDIO_EXPERTS, UsageIdentity, user_id_do_sub
from routes._contratos import Corpo as _Corpo
from routes._guard import guard as _guard
from tenant import get_current_user_id, get_resolved_tenant_id

router = APIRouter()
log = logging.getLogger(__name__)


# ── Contrato ─────────────────────────────────────────────────────────────────


class PapelDoPainel(_Corpo):
    role_id: str
    archetype: str = ""
    hint: str = ""
    min_count: int | None = None
    max_count: int | None = None
    ordinal: int


class FaseDoPainel(_Corpo):
    phase_id: str
    name: str = ""
    primitive: str = ""
    participants: list[str] = Field(default_factory=list)
    tasks: dict[str, str] = Field(default_factory=dict)
    rounds: list[str] = Field(default_factory=list)
    slots: dict[str, str] = Field(default_factory=dict)
    artifact: str | None = None
    variant: str | None = None
    gate: str | None = None
    hitl: bool = False
    ordinal: int


class MembroDoPainel(_Corpo):
    role: str
    agent: str
    dossier: str | None = None
    ordinal: int


class SquadDoPainel(_Corpo):
    """O squad como o Estúdio o envia.

    NÃO aceita `tenant_id`, `created_by`, `origin`, `source_path` nem `content_hash`:
    os três primeiros o servidor carimba, e os dois últimos não existem para um squad que
    não veio de arquivo. Mandá-los dá 422 — o que é a resposta certa, porque quem os
    mandasse estaria tentando escolher o próprio dono.
    """

    name: str
    recipe_slug: str
    description: str = ""
    language: str = "pt-BR"
    orchestrator_title: str = "Facilitador"
    synthesizer_agent: str | None = None
    quality_gate_enabled: bool = False
    quality_gate_rubric: str | None = None
    context: str = ""
    posture: list[str] = Field(default_factory=list)
    backbone: str = ""
    recipe_origin: str | None = None
    # A cadeia de objetivo. `objective_decision` é a resposta da primeira pergunta do
    # fluxo ("qual decisão esta squad ajuda a tomar?").
    objective_goal: str | None = None
    objective_decision: str | None = None
    objective_truth: str | None = None
    context_strategic: str | None = None
    roles: list[PapelDoPainel] = Field(default_factory=list)
    phases: list[FaseDoPainel] = Field(default_factory=list)
    members: list[MembroDoPainel] = Field(default_factory=list)

    @field_validator("name")
    @classmethod
    def _nome_nao_vazio(cls, v: str) -> str:
        # O squad em branco do Estúdio nasce com `name: ""`. Gravá-lo assim produziria
        # uma linha que nenhuma lista consegue mostrar.
        if not (v or "").strip():
            raise ValueError("o squad precisa de um nome")
        return v.strip()


class RespostaDaGravacao(BaseModel):
    """O que o front precisa saber depois de salvar.

    ⚠ Sem nada de LLM aqui, e sem `squad_id`: o identificador que o front usa é o SLUG.
    Expor o id interno só convidaria a construir URL com ele.
    """

    slug: str
    version: int
    status: str
    #: `criar_identidade` | `criar_rascunho` | `atualizar_rascunho` | `inalterado`
    acao: str


# ── Corpo → documentos do corpus ─────────────────────────────────────────────


def _para_documentos(slug: str, corpo: SquadDoPainel) -> tuple[SquadDoc, list[ManifestMemberDoc]]:
    """Traduz o corpo da requisição nos documentos que o escritor conhece.

    O `recipe_slug` é replicado nos papéis, nas fases e nos membros porque no corpus ele é
    a metade esquerda da FK composta `(recipe_slug, role)`. No `ai_crew` a receita foi
    absorvida pelo squad (D2) e o campo vira rastreio, mas o DOCUMENTO continua sendo o
    mesmo do parser — e é o que mantém as duas fontes com uma forma só.
    """
    receita = corpo.recipe_slug
    doc = SquadDoc(
        slug=slug,
        name=corpo.name,
        recipe_slug=receita,
        description=corpo.description,
        language=corpo.language,
        orchestrator_title=corpo.orchestrator_title,
        synthesizer_agent=corpo.synthesizer_agent,
        quality_gate_enabled=corpo.quality_gate_enabled,
        quality_gate_rubric=corpo.quality_gate_rubric,
        context=corpo.context,
        posture=corpo.posture,
        backbone=corpo.backbone,
        recipe_origin=corpo.recipe_origin or receita,
        objective_goal=corpo.objective_goal,
        objective_decision=corpo.objective_decision,
        objective_truth=corpo.objective_truth,
        context_strategic=corpo.context_strategic,
        # Carimbado pelo servidor — ver o ⚠ de `SquadDoPainel`.
        origin="panel",
        roles=[RecipeRoleDoc(recipe_slug=receita, **p.model_dump()) for p in corpo.roles],
        phases=[RecipePhaseDoc(recipe_slug=receita, **f.model_dump()) for f in corpo.phases],
    )
    membros = [
        ManifestMemberDoc(
            manifest_slug=slug,
            recipe_slug=receita,
            role=m.role,
            agent_slug=m.agent,
            dossier_slug=m.dossier,
            ordinal=m.ordinal,
        )
        for m in corpo.members
    ]
    return doc, membros


# ── Rota ─────────────────────────────────────────────────────────────────────


@router.put("/studio/squads/{slug}", response_model=RespostaDaGravacao)
async def gravar_squad(
    slug: str,
    corpo: SquadDoPainel,
    tenant_id: str = Depends(get_resolved_tenant_id),
    sub: str = Depends(get_current_user_id),
) -> RespostaDaGravacao:
    """Grava (ou regrava) o squad autorado no Estúdio.

    Idempotente por `(tenant, slug)`: salvar duas vezes sem editar não cria versão.

    401 sem `x-user-sub` · 409 slug já usado neste cliente por outra pessoa · 422 corpo
    inválido, nome vazio, agente inexistente ou dossiê que este cliente não enxerga ·
    503 banco fora. Agente de OUTRO cliente senta (D-5).

    ⚠ Como em toda rota com `Depends(get_resolved_tenant_id)`, o portão vem ANTES da
    forma: um corpo inválido sem header responde 401, não 422.
    """

    doc, membros = _para_documentos(slug, corpo)

    def _escreve(sessao) -> writer.ResultadoGravacao:
        """Roda o escritor SÍNCRONO dentro da sessão async.

        `run_sync` é a ponte greenlet do SQLAlchemy. Ela existe para que
        `writer.gravar_squad` seja UM código só, compartilhado com o ingestor CLI — que
        não tem event loop. Duplicá-lo em versão async faria as duas divergirem, e o
        histórico gravado pelo painel deixaria de ter o mesmo formato do ingerido.
        """
        return writer.gravar_squad(
            sessao, SCHEMA, doc, membros, tenant_id=tenant_id, created_by=sub
        )

    try:
        resultado = await _guard(db.write(lambda s: s.run_sync(_escreve)))
    except writer.SlugEmUso as exc:
        # 409 e não renomear no servidor: a URL aberta no navegador do autor
        # (`/canvas/studio/squads/<slug>`) passaria a apontar para outra coisa em silêncio.
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except writer.ReferenciaDesconhecida as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    log.info(
        "studio: squad %s gravado (%s v%s %s) tenant=%s",
        resultado.slug, resultado.acao, resultado.version, resultado.status, tenant_id,
    )
    return RespostaDaGravacao(
        slug=resultado.slug,
        version=resultado.version,
        status=resultado.status,
        acao=resultado.acao,
    )


# ═══════════════ SUGESTÃO DE ELENCO PELA LLM ═══════════════
#
# A segunda metade do "Sugerir squad": quem senta em cada papel. O PROCESSO (papéis e
# fases) continua sendo calculado no cliente — a LLM só preenche a mesa.
#
# Rota separada do `PUT`, e não um efeito dele, por um motivo de desfecho: 502 da LLM é
# modo de falha esperado, e numa rota só ele custaria ao autor o que ele acabou de
# digitar. Salvo primeiro, sugiro depois; se a sugestão não vier, o trabalho está gravado.
#
# O pedido e a conferência são os do assistente de composição do mock (`studio_compose`),
# sobre os dados do banco. As duas regras da triagem continuam: a LLM ESCOLHE entre slugs
# que recebeu e o servidor relê nome e slug do BANCO; e sem nada aproveitável, 502.
#
# O universo é o acervo INTEIRO, de todos os donos (D-2 de
# `.specs/features/studio-suggest-experts-compose/context.md`): um agente pode sentar em
# squad de qualquer tenant, e a gravação resolve o slug na mesma ordem.


class ExpertSugerido(BaseModel):
    """Um assento proposto. Só `motivo` é texto do modelo."""

    roleId: str
    slug: str
    name: str
    motivo: str


class LacunaSugerida(BaseModel):
    """Um papel que nenhum agente do acervo cobre, com a lente que falta (D-3).

    Texto do modelo, exceto `roleId`. Aditivo: o front que só lê `suggestions` segue
    funcionando.
    """

    roleId: str
    nome: str
    descricao: str
    motivo: str


class RespostaDaSugestao(BaseModel):
    """⚠ NÃO ACRESCENTE campo que identifique provider, modelo ou endpoint.

    Qual LLM roda no backend é detalhe de operação, e `/squad/*` é publicado pelo ALB sem
    passar pelo gateway: expor isso entrega a quem chegar ali o mapa de qual fornecedor
    atacar. A rastreabilidade "qual modelo produziu esta sugestão" vive no LOG.

    `extra="forbid"` é explícito de propósito. A rota de triagem se protege por acidente —
    ela passa `model=` no construtor e o pydantic descarta em silêncio, porque o default é
    `ignore`. Funciona, mas a proteção é um default da biblioteca, não uma decisão escrita.
    """

    model_config = ConfigDict(extra="forbid")

    suggestions: list[ExpertSugerido]
    gaps: list[LacunaSugerida] = Field(default_factory=list)


@dataclass(frozen=True)
class _Alvo:
    """O que a sugestão precisa saber, lido numa passagem só."""

    entrada: studio_compose.Entrada
    papeis: list[studio_compose.Papel]
    experts: list


def _ler_alvo(sessao, slug: str, tenant_id: str) -> _Alvo | None:
    """Squad + papéis + acervo de experts, na mesma conexão.

    O SQUAD é recortado por tenant (404 para o de outro cliente); o acervo de experts não.
    """
    from ai_crew import scoping

    ident = scoping.resolver(sessao, SCHEMA, "squad", slug, tenant_id)
    if ident is None:
        return None
    version_id = scoping.versao_efetiva(sessao, SCHEMA, "squad", ident)
    if version_id is None:
        return None

    from sqlalchemy import text

    v = sessao.execute(
        text(
            f"SELECT name, description, objective_decision, objective_goal, "
            f"objective_truth, context FROM {SCHEMA}.squad_version WHERE id = :v"
        ),
        {"v": version_id},
    ).one()
    papeis = [
        studio_compose.Papel(role_id=r.role_id, arquetipo=r.archetype or "", hint=r.hint or "")
        for r in sessao.execute(
            text(
                f"SELECT role_id, archetype, hint FROM {SCHEMA}.squad_role "
                f"WHERE squad_version_id = :v ORDER BY ordinal"
            ),
            {"v": version_id},
        )
    ]
    return _Alvo(
        entrada=studio_compose.Entrada(
            nome=v.name or "",
            decisao=v.objective_decision or "",
            objetivo=v.objective_goal or "",
            verdade=v.objective_truth or "",
            contexto=v.context or "",
            descricao=v.description or "",
        ),
        papeis=papeis,
        experts=scoping.experts_do_acervo(sessao, SCHEMA, tenant_id),
    )


@router.post("/studio/squads/{slug}/suggest-experts", response_model=RespostaDaSugestao)
async def sugerir_experts(
    slug: str,
    tenant_id: str = Depends(get_resolved_tenant_id),
    sub: str = Depends(get_current_user_id),
) -> RespostaDaSugestao:
    """Quem senta em cada papel deste squad, escolhido pela LLM entre os agentes do banco.

    401 sem identidade · 404 squad que este cliente não enxerga · 422 squad sem papéis ·
    502 sem agente no acervo, LLM fora ou nem sugestão nem lacuna aproveitável · 503 banco
    fora.

    O 422 de "sem papéis" não é capricho: `squad_expert` tem FK composta para `squad_role`
    (INV-05), então **não existe assento sem papel**. Sugerir elenco antes de haver
    processo produziria uma lista que o front não teria onde aplicar.
    """
    alvo = await _guard(db.read(lambda s: s.run_sync(lambda ss: _ler_alvo(ss, slug, tenant_id))))
    if alvo is None:
        raise HTTPException(status_code=404, detail="squad não encontrado")
    if not alvo.papeis:
        raise HTTPException(
            status_code=422,
            detail="o squad ainda não tem papéis — escolha um processo antes de montar a mesa",
        )
    if not alvo.experts:
        # Antes de gastar LLM: o problema é de acervo, e a chamada não mudaria isso.
        raise HTTPException(status_code=502, detail="não há agentes disponíveis no acervo")

    provider = get_llm_provider()
    # Só para o log do servidor — nunca entra na resposta (ver `RespostaDaSugestao`).
    modelo = f"{config.LLM_PROVIDER}:{config.active_model()}"
    prompt = studio_compose.prompt_do_usuario(alvo.entrada, alvo.papeis, alvo.experts)
    # Autorar não é uma sessão: sem `session_id` a que se ligar, o `correlation_id` nasce
    # aqui e é por ele que o api-app agrupa o custo desta chamada.
    usage_id = UsageIdentity(
        tenant_id=tenant_id,
        correlation_id=uuid.uuid4().hex,
        operation=OP_STUDIO_EXPERTS,
        user_id=user_id_do_sub(sub),
    )

    def _sugere() -> studio_compose.EscolhasModel:
        """⚠ O `medindo()` abre AQUI, DENTRO do callable que vai ao threadpool.

        A identidade viaja num `threading.local()`, e o worker do pool é OUTRA thread: um
        escopo aberto do lado de fora compila, roda, não emite erro e publica ZERO evento.
        """
        with medindo(usage_id=usage_id, session=usage_id.correlation_id, bloco="studio_experts"):
            return provider.structured(studio_compose.SYSTEM, prompt, studio_compose.EscolhasModel)

    try:
        # `structured` é BLOQUEANTE (SDK síncrono): numa rota async travaria o event loop,
        # que é o mesmo do pool asyncpg e dos SSE em curso.
        escolhas: studio_compose.EscolhasModel = await run_in_threadpool(_sugere)
    except Exception as exc:
        # A exceção COMPLETA vai só para o log: erro de provider costuma carregar endpoint,
        # deployment e modelo no texto, e devolvê-la vazaria pela mensagem o que o schema
        # deixou de expor.
        log.warning("[studio] sugestão de elenco falhou (model=%s): %s", modelo, exc)
        raise HTTPException(
            status_code=502, detail="não foi possível sugerir a mesa agora"
        ) from exc

    sugestoes, lacunas = studio_compose.validar(escolhas, alvo.papeis, alvo.experts, alvo.entrada)
    if not sugestoes and not lacunas:
        log.warning("[studio] nenhuma escolha válida (model=%s)", modelo)
        raise HTTPException(
            status_code=502, detail="nenhum agente do acervo serviu aos papéis deste squad"
        )
    return RespostaDaSugestao(
        suggestions=[
            ExpertSugerido(roleId=s.role_id, slug=s.agente.slug, name=s.agente.name, motivo=s.motivo)
            for s in sugestoes
        ],
        gaps=[
            LacunaSugerida(roleId=g.role_id, nome=g.nome, descricao=g.descricao, motivo=g.motivo)
            for g in lacunas
        ],
    )
