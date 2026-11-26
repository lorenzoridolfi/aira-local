"""The Studio's cast suggestion over the in-memory library (spec SSE-02..09, AD-22)."""

from dataclasses import dataclass, field, replace

import pytest

from app.modules.admin.application.use_cases.cast import (
    ADVISOR_FAILED,
    NO_AGENTS,
    NO_SEATS,
    NOTHING_USABLE,
    SuggestCastUseCase,
)
from app.modules.admin.domain.cast import CHOICES_SCHEMA, CHOICES_SCHEMA_NAME, SYSTEM_PROMPT
from app.modules.admin.domain.entities import Archetype, SquadRole, VersionStatus
from app.modules.admin.domain.json_types import JsonObject
from app.modules.admin.domain.scope import LibraryScope
from app.shared.application.llm_call_context import CallContext, current_call_context
from app.shared.application.llm_usage import UsageScope, current_usage_scope
from app.shared.domain.errors import (
    ForbiddenError,
    NotFoundError,
    UpstreamError,
    ValidationError,
)
from tests.fakes.admin_library import LibraryStore
from tests.fakes.admin_ports import ScriptedCastAdvisor

from .conftest import ACME, ADMIN, MEMBER, SHARED, T0, agent, squad

ROLES = (
    SquadRole("analista", 0, Archetype.EXPERT, "Lê os números"),
    SquadRole("cetico", 1, None, None),
)


def make(
    output: dict[str, object] | None = None, error: str | None = None
) -> tuple[LibraryStore, ScriptedCastAdvisor, SuggestCastUseCase]:
    store = LibraryStore(now=lambda: T0)
    advisor = ScriptedCastAdvisor(error=error)
    if output is not None:
        advisor.output = output  # type: ignore[assignment]
    return store, advisor, SuggestCastUseCase(uow_factory=store.uow, advisor=advisor)


def seed_squad(store: LibraryStore, **kw: object) -> None:
    kw.setdefault("roles", ROLES)
    kw.setdefault("members", ())
    kw.setdefault("phases", ())
    store.seed(squad("comite", objective_decision="Abrir loja?", **kw), status=VersionStatus.DRAFT)  # type: ignore[arg-type]


async def test_the_model_chooses_among_library_agents_and_the_answer_comes_from_the_library() -> (
    None
):
    store, advisor, use_case = make(
        {
            "escolhas": [
                {"assento": 0, "agente": "analista", "novo": None, "motivo": "lê"},
                {
                    "assento": 1,
                    "agente": "fantasma",
                    "novo": {"nome": "Varejista", "descricao": "Conhece lojas"},
                    "motivo": "falta",
                },
            ]
        }
    )
    store.seed(agent("analista", description="Lê balanços", tensions=("rigor x prazo",)))
    store.seed(agent("arquivado"), archived=True)
    seed_squad(store)

    proposal = await use_case.execute("comite", ADMIN, SHARED)

    assert [
        (s.seat.ordinal, s.seat.role_id, s.agent.slug, s.agent.name, s.reason)
        for s in proposal.suggestions
    ] == [(0, "analista", "analista", "Analista", "lê")]
    assert [(g.seat.ordinal, g.seat.role_id, g.name, g.description) for g in proposal.gaps] == [
        (1, "cetico", "Varejista", "Conhece lojas")
    ]
    [(system, user, schema_name, schema)] = advisor.calls
    assert (system, schema_name, schema) == (SYSTEM_PROMPT, CHOICES_SCHEMA_NAME, CHOICES_SCHEMA)
    assert "Decisão que o squad ajuda a tomar: Abrir loja?" in user
    assert "- assento 0 [expert]: Lê os números\n- assento 1 [—]: —" in user
    assert "- analista — Analista [expert]: Lê balanços · tensões: rigor x prazo" in user
    assert "arquivado" not in user


async def test_candidates_are_the_shared_agents_whatever_the_customer() -> None:
    # Squad audience D-9: a squad has no library; it seats agents of the shared one, which is
    # also where its references resolve — a customer's copy is never offered.
    store, advisor, use_case = make()
    store.seed(agent("comum", description="do acervo"))
    store.seed(agent("comum", description="do cliente"), scope=ACME)
    store.seed(agent("outro-cliente"), scope=LibraryScope.of_customer("beta"))
    store.seed(squad("comite", roles=ROLES, members=(), phases=()), scope=ACME)

    with pytest.raises(UpstreamError):
        await use_case.execute("comite", ADMIN, ACME)  # the scripted answer is empty

    user = advisor.calls[0][1]
    assert "- comum — Comum [expert]: do acervo" in user
    assert "do cliente" not in user and "outro-cliente" not in user


async def test_missing_or_archived_squad_is_not_found_and_the_model_is_not_called() -> None:
    store, advisor, use_case = make()
    store.seed(agent())
    store.seed(squad("velho", roles=ROLES, members=(), phases=()), archived=True)
    for slug in ("velho", "nunca"):
        with pytest.raises(NotFoundError):
            await use_case.execute(slug, ADMIN, SHARED)
    assert advisor.calls == []


@pytest.mark.parametrize(
    "cast",
    [{"roles": ()}, {"roles": ROLES[:1], "members": ("analista",)}],
    ids=["no-seat", "table-full"],
)
async def test_squad_without_a_vacant_seat_is_422(cast: dict[str, object]) -> None:
    store, advisor, use_case = make()
    store.seed(agent("analista"))
    seed_squad(store, **cast)
    with pytest.raises(ValidationError, match=NO_SEATS):
        await use_case.execute("comite", ADMIN, SHARED)
    assert advisor.calls == []


async def test_empty_library_is_502_before_calling_the_model() -> None:
    store, advisor, use_case = make()
    seed_squad(store)
    with pytest.raises(UpstreamError, match=NO_AGENTS):
        await use_case.execute("comite", ADMIN, SHARED)
    assert advisor.calls == []


async def test_model_failure_is_502_with_a_fixed_message() -> None:
    store, _, use_case = make(error="deployment gpt-x at https://secret.azure.com failed")
    store.seed(agent())
    seed_squad(store)
    with pytest.raises(UpstreamError) as raised:
        await use_case.execute("comite", ADMIN, SHARED)
    assert raised.value.message == ADVISOR_FAILED


async def test_nothing_usable_is_502() -> None:
    store, _, use_case = make({"escolhas": [{"assento": 9, "agente": "analista"}]})
    store.seed(agent())
    seed_squad(store)
    with pytest.raises(UpstreamError, match=NOTHING_USABLE):
        await use_case.execute("comite", ADMIN, SHARED)


async def test_only_mjv_admin() -> None:
    _, advisor, use_case = make()
    with pytest.raises(ForbiddenError):
        await use_case.execute("comite", MEMBER, SHARED)
    assert advisor.calls == []


@dataclass
class _ScopeSpy(ScriptedCastAdvisor):
    """Records the usage scope the advice runs under (the bridge's gateway reads it)."""

    scopes: list[UsageScope | None] = field(default_factory=list)
    contexts: list[CallContext | None] = field(default_factory=list)

    async def advise(
        self, system: str, user: str, schema_name: str, schema: JsonObject
    ) -> JsonObject:
        self.scopes.append(current_usage_scope())
        self.contexts.append(current_call_context())
        return await super().advise(system, user, schema_name, schema)


@pytest.mark.parametrize(("scope", "tenant"), [(ACME, "acme"), (SHARED, "mjv")])
async def test_the_advice_is_charged_to_the_customer_or_to_the_admins_tenant(
    scope: LibraryScope, tenant: str
) -> None:
    """LU-06: the customer authored for pays; the shared library, the admin's own tenant."""
    store = LibraryStore(now=lambda: T0)
    advisor = _ScopeSpy()
    use_case = SuggestCastUseCase(uow_factory=store.uow, advisor=advisor)
    store.seed(agent("analista"))  # D-9: the cast comes from the shared library
    store.seed(squad("comite", roles=ROLES, members=(), phases=()), scope=scope)

    with pytest.raises(UpstreamError):
        await use_case.execute("comite", ADMIN, scope)  # the scripted answer is empty

    (bound,) = advisor.scopes
    assert bound is not None
    assert (bound.tenant_id, bound.user_id, bound.operation) == (tenant, None, None)
    assert bound.correlation_id


async def test_the_call_log_context_carries_the_admins_name() -> None:
    """RL-11: the Studio's call is logged under the requester's display name."""
    store = LibraryStore(now=lambda: T0)
    advisor = _ScopeSpy()
    use_case = SuggestCastUseCase(uow_factory=store.uow, advisor=advisor)
    store.seed(agent("analista"))
    store.seed(squad("comite", roles=ROLES, members=(), phases=()), scope=SHARED)

    with pytest.raises(UpstreamError):
        await use_case.execute("comite", replace(ADMIN, name="Ana Lima"), SHARED)

    (context,) = advisor.contexts
    assert context == CallContext(user_name="Ana Lima")
