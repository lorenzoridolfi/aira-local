"""Leitura do CORPUS (agentes, receitas, manifestos, dossiês, métodos e artefatos
visuais) em PostgreSQL/RDS — schema `crew`, as 14 tabelas `crew_*` da spec
`crew-data-corpus-entidades`.

Substitui a leitura de arquivo de `crew_data/` + `crew_data/squads/` no runtime do motor.
As pastas continuam existindo: são a fonte VERSIONADA que `scripts/ingest_crew_data.py`
ingere, e o `src/corpus/` continua sendo quem as lê. Aqui, ninguém abre arquivo.

Duas diferenças deliberadas em relação ao irmão `store_catalog.py`:

  · Ele devolve dicts em camelCase (o consumidor dele é o front). Aqui o consumidor é o
    MOTOR, então a tradução ORM→domínio (`engine.models`) acontece nesta camada, uma vez.
    `list_squads` é a exceção: alimenta uma rota, e devolve dict como já devolvia.

  · Ele é fail-soft em campos ausentes. Aqui é FAIL-LOUD: slug que não existe levanta
    `CorpusNotFound`. O corpus é a fonte única (spec `crew-corpus-runtime-do-banco`,
    decisão D-1) — devolver objeto vazio seria repetir o modo de falha que produziu
    entregável em branco em dev.

⚠ SEGURANÇA: `crew_agents` tem `model` (identificador de LLM) e `source_path`/
`content_hash`. Nenhum deles existe em `engine.models.Agent` — o truncamento acontece
aqui, num lugar só, e não em cada rota. `/squad/*` está publicado sem autenticação.

Toda leitura passa por `db.read`, que aplica `asyncio.shield` (protege o pool asyncpg
contra cancelamento no meio — precedente do SSE abortado).

⚠ CADA LEITURA VEM EM DOIS: `fetch_x(s, slug)` faz a consulta + a tradução na sessão que
RECEBE; `load_x(slug)` é o público, que abre a sessão (`db.read`) e chama o fetcher. A
divisão existe porque o motor precisa das seis leituras do corpus numa transação só
(`engine/loader.load_run_bundle`): uma run que abre seis sessões paga seis travessias
`db_call` + seis conexões do pool, para dados que são todos imutáveis durante a sessão.

Consequência para quem edita este arquivo: **nenhum `fetch_*` pode chamar `db.read`.**
Se chamar, o bundle volta a ser N sessões e o sintoma é só lentidão — nada quebra, nada
avisa. `tests/test_store_corpus_fetchers.py` guarda essa propriedade.
"""

from __future__ import annotations

import json
import logging
import os
from typing import Optional

from sqlalchemy import select

import db

# `CorpusNotFound` e o formatador do dossiê moram em `corpus_contract` desde que o corpus
# passou a ter duas origens (`CREW_CORPUS_SOURCE`): o adaptador de ARQUIVO não pode
# depender do de BANCO, e o formato do dossiê tem de ser um só — senão trocar a flag
# mudaria o prompt do agente. O re-export mantém válidos os `from store_corpus import
# CorpusNotFound` que já existiam, e é a MESMA classe, então `except` casa nas duas.
from corpus_contract import (  # noqa: F401
    AgentProfile,
    AgentProfileMethod,
    CorpusNotFound,
    format_dossier_parts,
)
from engine.models import (
    Agent,
    QualityGate,
    Recipe,
    RecipePhase,
    RecipeRole,
    Squad,
    SquadMemberBinding,
    # Reexportado: era definido AQUI e vários chamadores o importam de `store_corpus`.
    # Mudou de casa (para o domínio, junto de Recipe/Squad) sem mudar de nome público.
    VisualBundle,
)
from models import (
    CrewAgentMethodORM,
    CrewAgentORM,
    CrewDossierORM,
    CrewDossierSliceORM,
    CrewMethodORM,
    CrewRecipeORM,
    CrewRecipePhaseORM,
    CrewRecipeRoleORM,
    CrewSquadManifestMemberORM,
    CrewSquadManifestORM,
    CrewVisualArtifactORM,
)

logger = logging.getLogger(__name__)


def _jarr(value: Optional[str]) -> list:
    """JSON list em Text → list Python ([] quando None/vazio)."""
    return json.loads(value) if value else []


def _jobj(value: Optional[str]) -> dict:
    """JSON object em Text → dict Python ({} quando None/vazio)."""
    return json.loads(value) if value else {}


# ── Receita ─────────────────────────────────────────────────────────────────


async def fetch_recipe(s, slug: str) -> Recipe:
    """Idem `load_recipe`, na sessão RECEBIDA (ver ⚠ dos fetchers no topo)."""
    row = await s.get(CrewRecipeORM, slug)
    if row is None:
        raise CorpusNotFound("receita", slug)
    roles = (
        await s.execute(
            select(CrewRecipeRoleORM)
            .where(CrewRecipeRoleORM.recipe_slug == slug)
            .order_by(CrewRecipeRoleORM.ordinal)
        )
    ).scalars().all()
    phases = (
        await s.execute(
            select(CrewRecipePhaseORM)
            .where(CrewRecipePhaseORM.recipe_slug == slug)
            .order_by(CrewRecipePhaseORM.ordinal)
        )
    ).scalars().all()

    return Recipe(
        name=row.name or slug,
        backbone=row.backbone or "",
        roles=[
            RecipeRole(id=r.role_id, archetype=r.archetype or "", hint=r.hint or "")
            for r in roles
        ],
        phases=[
            RecipePhase(
                id=p.phase_id,
                name=p.name or "",
                primitive=p.primitive or "",
                participants=[str(x) for x in _jarr(p.participants)],
                tasks={str(k): str(v) for k, v in _jobj(p.tasks).items()},
                rounds=[str(x) for x in _jarr(p.rounds)],
                artifact=p.artifact,
                variant=p.variant,
                gate=p.gate,
            )
            for p in phases
        ],
        readout_template=row.readout_template,
    )


async def load_recipe(slug: str) -> Recipe:
    """`crew_recipes` + papéis + fases → `Recipe`.

    Ordem de `roles` e `phases` sai de `ordinal`: é semântica (a fase 1 é a primeira
    porque a receita diz, não porque o slug ordena) e o motor a consome em sequência.
    """
    return await db.read(lambda s: fetch_recipe(s, slug))


# ── Agente ──────────────────────────────────────────────────────────────────


async def fetch_agent(s, slug: str) -> Agent:
    """Idem `load_agent`, na sessão RECEBIDA."""
    row = await s.get(CrewAgentORM, slug)
    if row is None:
        raise CorpusNotFound("agente", slug)
    return Agent(
        slug=row.slug,
        name=row.name,
        archetype=row.archetype,
        description=row.description or "",
        persona=row.persona or "",
    )


async def load_agent(slug: str) -> Agent:
    """`crew_agents` → `Agent`.

    ⚠ `model`, `source_path` e `content_hash` NÃO são copiados: `Agent` não tem esses
    campos, e é isso que impede o identificador de LLM de chegar a uma resposta HTTP.
    Não "adicione por conveniência" — `/squad/*` não tem auth.

    `name` e `persona` já vêm normalizados da ingestão (o parser aplica a mesma regra do
    loader de arquivo: primeiro heading do corpo, senão `name:` do frontmatter, senão o
    slug). O `archetype` é NOT NULL com CHECK na tabela, então o default "expert" do
    modelo nunca precisa disparar.
    """
    return await db.read(lambda s: fetch_agent(s, slug))


async def fetch_agent_profiles(s) -> list[AgentProfile]:
    """Idem `list_agent_profiles`, na sessão RECEBIDA.

    Duas leituras SEM join — agentes e vínculos de método — combinadas em Python. Um
    join exigiria o `FakeSession` de teste rotear por múltiplas entidades na mesma
    consulta; duas leituras de entidade única mantêm o mesmo idioma dos demais fetchers
    deste módulo (`select(ORM).scalars().all()`).

    A tradução para `AgentProfile` só copia os quatro campos seguros — mesma técnica de
    `fetch_agent`/`Agent`: o filtro é o TIPO de destino, não a query.
    """
    agentes = (await s.execute(select(CrewAgentORM).order_by(CrewAgentORM.slug))).scalars().all()

    vinculos = (
        await s.execute(
            select(CrewAgentMethodORM).order_by(
                CrewAgentMethodORM.agent_slug, CrewAgentMethodORM.ordinal
            )
        )
    ).scalars().all()
    metodos = {m.slug: m for m in (await s.execute(select(CrewMethodORM))).scalars().all()}

    por_agente: dict[str, list[AgentProfileMethod]] = {}
    for v in vinculos:
        metodo = metodos.get(v.method_slug)
        if metodo is None:
            # A FK `fk_crew_agent_methods_method_slug` (RESTRICT) torna este estado
            # impossível de ingerir em produção. Se aparecer mesmo assim, a habilidade é
            # omitida — não 500: um vínculo órfão não pode derrubar o perfil inteiro.
            logger.warning(
                "corpus: agente '%s' vincula método inexistente '%s'",
                v.agent_slug, v.method_slug,
            )
            continue
        por_agente.setdefault(v.agent_slug, []).append(
            AgentProfileMethod(
                slug=v.method_slug,
                name=metodo.name,
                purpose=v.purpose or "",
                modes=_jarr(v.modes),
            )
        )

    return [
        AgentProfile(
            slug=a.slug,
            name=a.name,
            archetype=a.archetype,
            description=a.description or "",
            methods=por_agente.get(a.slug, []),
        )
        for a in agentes
    ]


async def list_agent_profiles() -> list[AgentProfile]:
    """`crew_agents` + `crew_agent_methods` + `crew_methods` → perfis da biblioteca
    (spec `library-perfis-do-crew-data`). Ordem por `slug` do agente e `ordinal` do
    vínculo — estável, sem depender de nenhuma coluna sensível para ordenar."""
    return await db.read(fetch_agent_profiles)


# ── Manifesto de time ───────────────────────────────────────────────────────


async def fetch_squad(s, slug: str) -> Squad:
    """Idem `load_squad`, na sessão RECEBIDA."""
    row = await s.get(CrewSquadManifestORM, slug)
    if row is None:
        raise CorpusNotFound("time", slug)
    membros = (
        await s.execute(
            select(CrewSquadManifestMemberORM)
            .where(CrewSquadManifestMemberORM.manifest_slug == slug)
            .order_by(CrewSquadManifestMemberORM.ordinal)
        )
    ).scalars().all()

    quality_gate = None
    if row.quality_gate_enabled or row.quality_gate_rubric:
        quality_gate = QualityGate(
            enabled=bool(row.quality_gate_enabled), rubric=row.quality_gate_rubric
        )

    return Squad(
        name=row.name,
        recipe=row.recipe_slug,
        description=row.description or "",
        language=row.language or "pt-BR",
        orchestrator_title=row.orchestrator_title or "Facilitador",
        members=[
            SquadMemberBinding(role=m.role, agent=m.agent_slug, dossier=m.dossier_slug)
            for m in membros
        ],
        synthesizer=row.synthesizer_agent,
        quality_gate=quality_gate,
        context=(row.context or "").strip(),
        posture=[str(p).strip() for p in _jarr(row.posture) if str(p).strip()],
    )


async def load_squad(slug: str) -> Squad:
    """`crew_squad_manifests` + membros → `Squad`.

    A ordem dos membros vem de `ordinal`, que está na PK justamente porque o mesmo papel
    se repete num manifesto (`panelist` ×3): ordenar por `role` embaralharia o time.
    """
    return await db.read(lambda s: fetch_squad(s, slug))


async def list_squads() -> list[dict]:
    """Catálogo de times: `{slug, name, recipe, description}` por manifesto.

    Devolve dict (não `Squad`) porque alimenta `GET /squad/squads` direto — e as chaves
    são EXATAMENTE as de hoje. Nada de `model`, `context` ou `posture`: a rota é pública.

    Tabela vazia devolve `[]` COM warning. Sem o log, "não há times cadastrados" e "o
    corpus não foi ingerido neste ambiente" são a mesma resposta HTTP — e o segundo é o
    caso que dói.
    """

    async def _op(s):
        return (
            await s.execute(
                select(CrewSquadManifestORM).order_by(CrewSquadManifestORM.slug)
            )
        ).scalars().all()

    rows = await db.read(_op)
    if not rows:
        logger.warning(
            "corpus: `crew_squad_manifests` está vazia — nenhum time disponível. "
            "O corpus foi ingerido neste ambiente? (scripts/ingest_crew_data.py)"
        )
    return [
        {
            "slug": r.slug,
            "name": r.name,
            "recipe": r.recipe_slug,
            "description": r.description or "",
        }
        for r in rows
    ]


# ── Dossiê ──────────────────────────────────────────────────────────────────


async def fetch_dossier_parts(s, slug: str) -> list[str]:
    """Idem `load_dossier_parts`, na sessão RECEBIDA."""
    row = await s.get(CrewDossierORM, slug)
    if row is None:
        raise CorpusNotFound("dossiê", slug)
    slices = (
        await s.execute(
            select(CrewDossierSliceORM)
            .where(CrewDossierSliceORM.dossier_slug == slug)
            .order_by(CrewDossierSliceORM.ordinal)
        )
    ).scalars().all()

    # O FORMATO é compartilhado com o adaptador de arquivo (`corpus_contract`): as duas
    # origens têm de produzir o mesmo texto, senão trocar `CREW_CORPUS_SOURCE` mudaria o
    # prompt do agente — e, com ele, o resultado do motor.
    return format_dossier_parts(
        row.index_body, [(sl.filename, _jarr(sl.sources), sl.body) for sl in slices]
    )


async def load_dossier_parts(slug: str) -> list[str]:
    """`crew_dossiers` + slices → as PARTES do dossiê, na ordem, sem cortar.

    Devolve lista (não o texto pronto) de propósito: o corte por
    `DOSSIER_FILE_MAX_CHARS` é por parte, e é política do MOTOR, não do corpus. Quem
    junta e corta é `engine/loader.load_dossier`, como sempre foi.

    ⚠ O TEXTO NÃO É IDÊNTICO ao do loader de arquivo, e isso é deliberado.

    `engine/loader.load_dossier` fazia `f.read().strip()` SEM separar frontmatter — ou
    seja, o YAML (`dossier:`, `slice:`, `sources:`) ia inteiro para dentro do prompt do
    agente. A ingestão separa: o corpo vai para `body` e as fontes para `sources`.
    Remontar o YAML para bater byte a byte seria frágil e sem valor, então o formato
    passa a ser declarado (spec `crew-corpus-runtime-do-banco`, design §3.1):

        ### INDEX.md
        {index_body}

        ### {filename}
        _Fontes: a; b_
        {body}

    `sources` volta como prosa porque é conteúdo de grounding — o agente cita a fonte.
    O resto do frontmatter era metadado de ingestão e não tinha por que ocupar janela.

    Consequência aceita: o texto muda de tamanho, então o corte por `DOSSIER_MAX_CHARS`
    cai em outro caractere. O CAP em si continua sendo aplicado pelo motor
    (`engine/loader`), que é de quem essa política é.

    Fail-loud: dossiê inexistente LEVANTA. O loader de arquivo devolvia `""` para pasta
    ausente, e era assim que um agente perdia sua âncora factual sem ninguém notar. A FK
    `fk_crew_squad_manifest_members_dossier_slug` já torna esse estado impossível de
    ingerir, então chegar aqui com slug morto significa corpus fora de sincronia.
    """
    return await db.read(lambda s: fetch_dossier_parts(s, slug))


# ── Método / rubrica ────────────────────────────────────────────────────────


async def fetch_rubric(s, slug: Optional[str]) -> Optional[str]:
    """Idem `load_rubric`, na sessão RECEBIDA. `slug` None não consulta nada."""
    if not slug:
        return None
    row = await s.get(CrewMethodORM, slug)
    if row is None:
        raise CorpusNotFound("método", slug)
    return row.body


async def load_rubric(slug: Optional[str]) -> Optional[str]:
    """Rubrica de domínio para o quality-gate: `crew_methods.body`.

    `slug` None devolve None — é o "manifesto sem rubrica", que o verificador trata
    caindo nas dimensões canônicas. Slug PREENCHIDO que não existe levanta: o manifesto
    pediu uma rubrica específica, e silenciar isso é trocar a verificação pedida por
    outra sem avisar. (O loader de arquivo logava warning e seguia; a FK
    `fk_crew_squad_manifests_quality_gate_rubric` agora impede ingerir o estado.)
    """
    if not slug:
        return None
    return await db.read(lambda s: fetch_rubric(s, slug))


# ── Artefatos visuais (templates do entregável) ─────────────────────────────


async def fetch_visual_bundle(s, path: str) -> Optional[VisualBundle]:
    """Idem `load_visual_bundle`, na sessão RECEBIDA."""
    alvo = await s.get(CrewVisualArtifactORM, path)
    if alvo is None:
        return None
    partials = (
        await s.execute(
            select(CrewVisualArtifactORM)
            .where(CrewVisualArtifactORM.category == "partial")
            .order_by(CrewVisualArtifactORM.path)
        )
    ).scalars().all()

    templates: dict[str, str] = {}
    for row in [alvo, *partials]:
        base = os.path.basename(row.path)
        anterior = templates.get(base)
        if anterior is not None and anterior != row.html:
            # Dois artefatos com o mesmo nome de arquivo em pastas diferentes: um
            # venceria em silêncio e o readout renderizaria com o partial errado.
            raise CorpusNotFound("artefato visual (basename ambíguo)", base)
        templates[row.path] = row.html
        templates[base] = row.html

    return VisualBundle(
        templates=templates,
        context_schema=_jobj(alvo.context_schema),
        entry=os.path.basename(alvo.path),
    )


async def load_visual_bundle(path: str) -> Optional[VisualBundle]:
    """Artefato do `path` + TODOS os partials, para o `DictLoader` do entregável.

    Devolve None quando o template não existe — e essa é a ÚNICA exceção ao fail-loud
    desta camada. É proposital: o readout é o último passo de uma sessão que já gastou
    dezenas de chamadas de LLM, e o chamador (`engine/deliverable.build`) já degrada
    para o fallback markdown. Matar a sessão aqui perderia o trabalho inteiro por causa
    da apresentação.

    Os partials (`category='partial'`) vêm sempre, todos: são dois no corpus e
    compartilhados por todos os readouts. Descobrir quais o template referencia exigiria
    parsear o Jinja — mais caro que carregar os dois.
    """
    return await db.read(lambda s: fetch_visual_bundle(s, path))
