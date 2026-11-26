"""``/api/v1/admin/workflows``: versions, executable view, publish and activate (A11)."""

from app.modules.admin.application.ports.integrations import (
    ExecutableMethod,
    ExecutableStep,
    ExecutableWorkflow,
)
from app.modules.admin.domain.entities import (
    AgentBody,
    Archetype,
    SquadBody,
    SquadPhase,
    SquadSeat,
    VersionStatus,
)

from .admin_http import BASE, Env

WF = f"{BASE}/workflows"


def _squad(description: str) -> SquadBody:
    return SquadBody(
        slug="comite",
        name="Comitê",
        description=description,
        seats=(SquadSeat(0, "analista", legacy_role_id="r"),),
        phases=(SquadPhase("p1", 0, seat_ordinals=(0,)),),
    )


def _draft_beside_published(env: Env) -> int:
    env.store.seed(AgentBody(slug="analista", name="Analista", archetype=Archetype.EXPERT))
    identity = env.store.seed(_squad("v1"))
    env.store.add_version(identity, _squad("v2"), status=VersionStatus.DRAFT)
    return identity


async def test_get_workflow_lists_versions_and_the_active_one(env: Env) -> None:
    _draft_beside_published(env)
    response = await env.http.get(f"{WF}/comite", headers=env.admin())
    assert response.status_code == 200
    body = response.json()
    assert body["key"] == "comite"
    assert body["active"]["version"] == 1
    assert [(v["version"], v["status"], v["is_active"]) for v in body["versions"]] == [
        (1, "published", True),
        (2, "draft", False),
    ]


async def test_get_workflow_missing_is_404(env: Env) -> None:
    response = await env.http.get(f"{WF}/nope", headers=env.admin())
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


async def test_get_version_with_and_without_executable_view(env: Env) -> None:
    _draft_beside_published(env)
    versions = (await env.http.get(f"{WF}/comite", headers=env.admin())).json()["versions"]
    v1 = versions[0]["version_id"]
    env.view.workflows[v1] = ExecutableWorkflow(
        workflow_id=v1,
        key="comite",
        version=1,
        name="Comitê",
        steps=(
            ExecutableStep(
                key="p1",
                name="Fase 1",
                goal="Analisar",
                completion_criteria="ok",
                max_delegations=2,
                methods=(
                    ExecutableMethod(
                        participant_key="analista",
                        method_key="swot",
                        method_name="SWOT",
                        output_schema={"type": "object"},
                    ),
                ),
            ),
        ),
    )
    one = (await env.http.get(f"{WF}/comite/versions/1", headers=env.admin())).json()
    assert one["info"]["version"] == 1
    assert one["executable"]["steps"][0]["methods"][0]["method_key"] == "swot"
    assert "model" not in str(one["executable"])
    two = (await env.http.get(f"{WF}/comite/versions/2", headers=env.admin())).json()
    assert two["info"]["status"] == "draft"
    assert two["executable"] is None
    missing = await env.http.get(f"{WF}/comite/versions/9", headers=env.admin())
    assert missing.status_code == 404


async def test_publish_draft_then_activate_back(env: Env) -> None:
    _draft_beside_published(env)
    published = await env.http.post(f"{WF}/comite/versions/2/publish", headers=env.admin())
    assert published.status_code == 200
    assert (published.json()["status"], published.json()["is_active"]) == ("published", True)
    again = await env.http.post(f"{WF}/comite/versions/2/publish", headers=env.admin())
    assert again.status_code == 409
    back = await env.http.post(f"{WF}/comite/versions/1/activate", headers=env.admin())
    assert back.status_code == 200
    assert back.json()["is_active"] is True
    assert len(env.listener.calls) == 2


async def test_activate_a_draft_is_409(env: Env) -> None:
    _draft_beside_published(env)
    response = await env.http.post(f"{WF}/comite/versions/2/activate", headers=env.admin())
    assert response.status_code == 409


async def test_publish_with_blockers_is_422_with_problems(env: Env) -> None:
    env.store.seed(AgentBody(slug="analista", name="Analista", archetype=Archetype.EXPERT))
    identity = env.store.seed(_squad("v1"))
    # The draft references an archived agent: INV-11 blocks the publication.
    env.store.seed(
        AgentBody(slug="sumido", name="Sumido", archetype=Archetype.EXPERT), archived=True
    )
    draft = SquadBody(
        slug="comite",
        name="Comitê",
        seats=(SquadSeat(0, "analista", legacy_role_id="r"), SquadSeat(1)),
        phases=(),
    )
    env.store.add_version(identity, draft, status=VersionStatus.DRAFT)
    response = await env.http.post(f"{WF}/comite/versions/2/publish", headers=env.admin())
    assert response.status_code == 422
    assert (
        "seat 1 has no agent: publishing requires an agent in every seat"
        in (response.json()["problems"])
    )


async def test_workflow_routes_require_mjv_admin(env: Env) -> None:
    _draft_beside_published(env)
    member = env.issuer.bearer(roles=("mjv-member",))
    assert (await env.http.get(f"{WF}/comite", headers=member)).status_code == 403
    publish = await env.http.post(f"{WF}/comite/versions/2/publish", headers=member)
    assert publish.status_code == 403
    assert (await env.http.get(f"{WF}/comite")).status_code == 401


async def test_unpublish_leaves_no_active_version(env: Env) -> None:
    _draft_beside_published(env)
    response = await env.http.post(f"{WF}/comite/unpublish", headers=env.admin())
    assert response.status_code == 200, response.text
    assert (response.json()["version"], response.json()["status"]) == (2, "draft")
    body = (await env.http.get(f"{WF}/comite", headers=env.admin())).json()
    assert body["active"] is None
    again = await env.http.post(f"{WF}/comite/unpublish", headers=env.admin())
    assert again.status_code == 409
