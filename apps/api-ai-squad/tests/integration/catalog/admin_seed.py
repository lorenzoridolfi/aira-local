"""Seeds the ``ai_crew`` library THROUGH the admin write path (``SaveEntityUseCase`` over the
SQL unit of work), the same one ``POST /api/v1/admin/{agents,methods,dossiers,squads}`` runs.

``opportunity_committee`` builds a squad shaped like the legacy ``opportunity-committee``:
a frame-challenge phase with a gate, a parallel phase seated by ``role_id``, a round-robin
seated by agent slug, an ``all`` phase and a synthesis, with agents that carry methods,
declared slices, whole dossiers and a seat dossier.
"""

from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.modules.admin.application.use_cases.entities import SaveEntityUseCase
from app.modules.admin.domain.entities import (
    AgentBody,
    AgentDossierLink,
    AgentMethodLink,
    AgentSliceLink,
    Archetype,
    DossierBody,
    DossierSlice,
    EntityBody,
    MethodBody,
    MethodKind,
    SquadBody,
    SquadPhase,
    SquadSeat,
)
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.infrastructure.persistence.unit_of_work import (
    SqlAlchemyLibraryUnitOfWorkFactory,
)
from app.shared.application.principal import Principal
from tests.fakes.admin_ports import (
    RecordingCatalogChangeListener,
    RecordingDossierSliceSync,
    SimpleSchemaChecker,
)

ADMIN = Principal(sub="admin-1", tenant_id="mjv", roles=frozenset({"mjv-admin"}))
SHARED = LibraryScope.shared()

SWOT_BODY = "---\nname: Matriz SWOT\nmodes: [divergir]\n---\n# Matriz SWOT\n\nPasso 1: forças."
PREMORTEM_BODY = "# Pre-mortem\n\nImagine que falhou."
ESTRUTURA_BODY = (
    "---\ndossier: setor-financeiro\nslice: estrutura\nsources:\n  - BCB 2025\n---\n"
    "<!-- Binding agente↔slice vive em ## Seus dossiês -->\n# Estrutura\n\nBancos dominam."
)


@dataclass
class AdminSeeder:
    """Admin ``create`` for each body, plus the reads the tests need from ``ai_crew``."""

    engine: AsyncEngine
    sessions: async_sessionmaker[AsyncSession]

    def _save(self) -> SaveEntityUseCase:
        return SaveEntityUseCase(
            uow_factory=SqlAlchemyLibraryUnitOfWorkFactory(self.sessions),
            schema_checker=SimpleSchemaChecker(),
            listener=RecordingCatalogChangeListener(),
            slice_sync=RecordingDossierSliceSync(),
        )

    async def create(
        self, body: EntityBody, *, scope: LibraryScope = SHARED, draft: bool = False
    ) -> None:
        await self._save().create(body, ADMIN, scope, draft=draft)

    async def open_to_every_customer(self, slug: str) -> None:
        """Squad audience "Geral" (``all_clients``, D-6): a squad the admin created without a
        customer is Interno (D-2) and no customer could run it."""
        async with self.engine.begin() as conn:
            await conn.execute(
                text("UPDATE ai_crew.squad SET all_clients = true WHERE slug = :s"), {"s": slug}
            )

    async def published_squad_version(self, slug: str) -> int:
        """The slug of a squad is global (``v4_0004``, D-8)."""
        async with self.engine.begin() as conn:
            value = (
                await conn.execute(
                    text("SELECT published_version_id FROM ai_crew.squad WHERE slug = :s"),
                    {"s": slug},
                )
            ).scalar_one()
        return int(value)

    async def visual_artifact(
        self,
        path: str,
        html: str,
        *,
        category: str,
        context_schema: str | None = None,
        published: bool = True,
    ) -> int:
        """A ``visual_artifact`` with one version, by SQL: the admin has NO write path for
        visual artifacts (it only links an existing readout by path, ``readout_template``), so
        the rows the ingestion would hold are seeded here, test fixture only."""
        async with self.engine.begin() as conn:
            artifact_id = (
                await conn.execute(
                    text(
                        "INSERT INTO ai_crew.visual_artifact (path, category)"
                        " VALUES (:p, :c) RETURNING id"
                    ),
                    {"p": path, "c": category},
                )
            ).scalar_one()
            version_id = (
                await conn.execute(
                    text(
                        "INSERT INTO ai_crew.visual_artifact_version (visual_artifact_id,"
                        " filename, html, context_schema, source_path, version, status,"
                        " content_hash, published_at) VALUES (:a, :f, :h, :cs, :p, 1, :st, 'h',"
                        " CASE WHEN :pub THEN now() END) RETURNING id"
                    ),
                    {
                        "a": artifact_id,
                        "f": path.rsplit("/", 1)[-1],
                        "h": html,
                        "cs": context_schema,
                        "p": path,
                        "st": "published" if published else "draft",
                        "pub": published,
                    },
                )
            ).scalar_one()
            if published:
                await conn.execute(
                    text(
                        "UPDATE ai_crew.visual_artifact SET published_version_id = :v WHERE id = :a"
                    ),
                    {"v": version_id, "a": artifact_id},
                )
        return int(artifact_id)

    async def set_system_prompt(self, agent_slug: str, prompt: str) -> None:
        """``orch_expert_settings.system_prompt`` (the admin writes the row, not this column)."""
        async with self.engine.begin() as conn:
            await conn.execute(
                text(
                    "UPDATE ai_crew.orch_expert_settings SET system_prompt = :p"
                    " WHERE expert_version_id = (SELECT published_version_id FROM ai_crew.expert"
                    " WHERE slug = :s AND tenant_id IS NULL)"
                ),
                {"p": prompt, "s": agent_slug},
            )


def method(slug: str, body: str, *, name: str | None = None) -> MethodBody:
    return MethodBody(slug=slug, name=name or slug, kind=MethodKind.TECHNIQUE, body=body)


def dossier(slug: str, *files: tuple[str, str]) -> DossierBody:
    return DossierBody(
        slug=slug,
        name=slug.title(),
        slices=tuple(
            DossierSlice(filename=filename, slice=filename.removesuffix(".md"), ordinal=i, body=b)
            for i, (filename, b) in enumerate(files)
        ),
    )


def agent(slug: str, name: str, **kw: object) -> AgentBody:
    return AgentBody(slug=slug, name=name, archetype=Archetype.EXPERT, **kw)  # type: ignore[arg-type]


async def opportunity_committee(seeder: AdminSeeder) -> int:
    """Seeds the whole library and returns the published squad version id (workflow id)."""
    await seeder.create(method("matriz-swot", SWOT_BODY, name="Matriz SWOT"))
    await seeder.create(method("pre-mortem", PREMORTEM_BODY))
    await seeder.create(
        dossier(
            "setor-financeiro",
            ("tendencias.md", "# Tendências\nOpen finance."),
            ("estrutura.md", ESTRUTURA_BODY),
            ("regulacao.md", "# Regulação\nResolução 1."),
        )
    )
    await seeder.create(
        dossier("oportunidade", ("mercado.md", "# Mercado"), ("contexto.md", "# Contexto"))
    )
    await seeder.create(
        agent(
            "estrategista",
            "Estrategista",
            persona="Persona do estrategista",
            uses_methods=True,
            uses_dossiers=True,
            methods=(
                AgentMethodLink("matriz-swot", 0, "Mapear o terreno", ("Divergir", "convergir")),
                AgentMethodLink("pre-mortem", 1),
            ),
            dossiers=(
                AgentDossierLink(
                    "setor-financeiro",
                    (
                        AgentSliceLink("tendencias.md", "Para ler o movimento"),
                        AgentSliceLink("estrutura.md", "Para o mapa"),
                    ),
                ),
            ),
        )
    )
    await seeder.create(
        agent(
            "cetico",
            "Cético",
            persona="Persona do cético",
            uses_methods=True,
            uses_dossiers=True,
            methods=(AgentMethodLink("pre-mortem", 0, "Atacar a tese"),),
            dossiers=(AgentDossierLink("setor-financeiro"),),
        )
    )
    await seeder.create(
        agent(
            "analista-financeiro",
            "Analista financeiro",
            persona="Persona do analista",
            uses_methods=False,
            uses_dossiers=False,
            methods=(AgentMethodLink("matriz-swot", 0),),
            dossiers=(AgentDossierLink("setor-financeiro"),),
        )
    )
    await seeder.create(
        agent(
            "voz-do-usuario",
            "Voz do usuário",
            persona="Persona do usuário",
            uses_dossiers=True,
            dossiers=(AgentDossierLink("setor-financeiro"),),
        )
    )
    await seeder.create(agent("sintetizador", "Sintetizador", persona="Persona do sintetizador"))
    await seeder.create(
        SquadBody(
            slug="opportunity-committee",
            name="Comitê de oportunidade",
            language="pt-BR",
            orchestrator_title="Presidente do comitê",
            context="Banco médio avaliando open finance.",
            posture=("Seja direto", "Sem jargão"),
            synthesizer_fallback_agent_slug="sintetizador",
            seats=(
                SquadSeat(0, "estrategista", legacy_role_id="estrategia"),
                SquadSeat(1, "cetico", dossier_slug="oportunidade", legacy_role_id="critica"),
                SquadSeat(2, "analista-financeiro", legacy_role_id="financas"),
                SquadSeat(3, "voz-do-usuario", legacy_role_id="usuario"),
            ),
            phases=(
                SquadPhase(
                    "enquadrar",
                    0,
                    name="Enquadrar",
                    primitive="frame-challenge",
                    gate="Briefing aprovado",
                    tasks={"orchestrator": "Reformule o desafio", "orchestrator_auto": "Siga"},
                ),
                SquadPhase(
                    "divergir",
                    1,
                    name="Divergir",
                    primitive="diverge",
                    seat_ordinals=(0, 1),  # the "estrategia" and "critica" roles
                    tasks={"estrategia": "Mapeie", "cetico": "Ataque", "extra": 3},
                    budget=2,
                    artifact="02-divergencia",
                ),
                SquadPhase(
                    "debate",
                    2,
                    name="Debate",
                    primitive="round-robin",
                    seat_ordinals=(0, 2),  # by agent: "estrategista", "analista-financeiro"
                    rounds=("abertura", "replica"),
                    variant="duelo",
                    consolidate="record",
                    writer="orchestrator",
                ),
                SquadPhase(
                    "todos",
                    3,
                    name="Todos",
                    primitive="converge",
                    participants_all=True,
                    consolidate="none",
                ),
                SquadPhase("sintese", 4, name="Síntese", primitive="synthesis"),
            ),
        )
    )
    # "Geral": the fixture committee is run by customers (tenant-a…) in the engine tests
    await seeder.open_to_every_customer("opportunity-committee")
    return await seeder.published_squad_version("opportunity-committee")


async def readout_squad(
    seeder: AdminSeeder,
    slug: str,
    *,
    readout_template: str | None,
    rubric: tuple[str, str] | None = None,
    recipe_origin: str | None = None,
    quality_gate_enabled: bool = False,
    scope: LibraryScope = SHARED,
    agent_method: tuple[str, str] | None = None,
) -> int:
    """A one-seat squad linked by the admin to a readout template (already seeded with
    ``AdminSeeder.visual_artifact``) and, optionally, to a ``quality_gate_rubric`` method
    ``(slug, body)`` created through the admin too. Returns the published version id.

    ``agent_method`` ``(slug, body)`` gives the agent a method, so the squad can be RUN
    (``StartRunUseCase`` refuses a workflow without a participant method)."""
    methods: tuple[AgentMethodLink, ...] = ()
    # D-9: a squad's references resolve in the shared library; ``scope`` only associates the
    # squad with its customer (AUD-12).
    if agent_method is not None:
        await seeder.create(method(agent_method[0], agent_method[1]))
        methods = (AgentMethodLink(agent_method[0], 0),)
    await seeder.create(
        agent(f"{slug}-agente", "Agente", persona="p", uses_methods=bool(methods), methods=methods)
    )
    if rubric is not None:
        await seeder.create(method(rubric[0], rubric[1]))
    await seeder.create(
        SquadBody(
            slug=slug,
            name=slug,
            seats=(SquadSeat(0, f"{slug}-agente", legacy_role_id="r"),),
            phases=(SquadPhase("unica", 0, name="unica", seat_ordinals=(0,)),),
            recipe_origin=recipe_origin,
            quality_gate_enabled=quality_gate_enabled,
            quality_gate_rubric=rubric[0] if rubric is not None else None,
            readout_template=readout_template,
        ),
        scope=scope,
    )
    if scope.is_shared:
        # "Geral": a shared fixture squad is run by customers in the engine tests (D-6)
        await seeder.open_to_every_customer(slug)
    return await seeder.published_squad_version(slug)
