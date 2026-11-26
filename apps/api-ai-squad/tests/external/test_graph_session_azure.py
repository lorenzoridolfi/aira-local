"""Smoke of a short ``graph`` session against the real Azure OpenAI via LangChain (T14,
acceptance criterion 6 of spec ``api-ai-squad-v4-motor-langgraph``).

``-m external``, off by default. The Azure settings come from the environment exactly as the
app reads them (``Settings()``): the direct ``AZURE_OPENAI_*`` values, or the pointers
(``AZURE_OPENAI_SECRET_ARN`` / the shared ``AWS_SECRET_ARN``) that ``build_container``
resolves. Run it with the app's env file::

    uv run --env-file .env pytest -m external tests/external/test_graph_session_azure.py

The database is a throwaway migrated Postgres (testcontainers), never the one of the env;
the squad is written by the admin write path: a frame-challenge, one lens phase with one seat
and a synthesis.
"""

import os
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.bootstrap.container import build_container
from app.bootstrap.secrets import SecretResolutionError
from app.bootstrap.settings import LlmClient, LlmProvider, Settings
from app.modules.admin.domain.entities import (
    AgentMethodLink,
    SquadBody,
    SquadPhase,
    SquadSeat,
)
from app.modules.orchestration.application.ports.inbound.runs import StartRunCommand
from app.modules.orchestration.domain.run import Run, RunEngineKind, RunStatus
from app.modules.orchestration.infrastructure.persistence.unit_of_work import (
    orchestration_uow_factory,
)
from app.shared.infrastructure.db.engine import (
    DatabaseConfig,
    create_engine,
    create_session_factory,
)
from tests.integration.catalog.admin_seed import AdminSeeder, agent, method
from tests.integration.catalog.conftest import migrated_database  # noqa: F401
from tests.integration.conftest import fresh_database, postgres_server  # noqa: F401
from tests.integration.worker.conftest import PRINCIPAL

pytestmark = pytest.mark.external

# ``tests/conftest.py`` clears every ``Settings`` variable before each test, so the
# environment the smoke was launched with is captured at import time.
LAUNCH_ENV = {
    name: value
    for name, value in os.environ.items()
    if name.lower() in Settings.model_fields and value
}
SQUAD = "smoke-graph"
PHASES = ["enquadrar", "analisar", "sintese"]


def azure_settings(database_url: str, monkeypatch: pytest.MonkeyPatch) -> Settings:
    """The environment's settings with the test database, no Redis and the ``graph`` engine
    over the LangChain client; skips when the environment has no way to reach Azure."""
    for name, value in LAUNCH_ENV.items():
        monkeypatch.setenv(name, value)
    try:
        settings = Settings(
            **{
                "app_mode": "api",
                "database_url": database_url,
                "redis_url": None,
                "llm_provider": LlmProvider.AZURE_OPENAI,
                "llm_client": LlmClient.LANGCHAIN,
                "azure_openai_use_responses": True,
                "run_engine_default": RunEngineKind.GRAPH,
                "search_provider": "fake",
                "embedding_dimensions": 1024,
                "db_pool_size": 2,
                "db_max_overflow": 2,
            }
        )
    except Exception as exc:  # the settings validation names what is missing, never values
        pytest.skip(f"Azure OpenAI not configured: {type(exc).__name__}: {exc}")
    return settings


async def seed(db: AsyncEngine) -> None:
    seeder = AdminSeeder(db, async_sessionmaker(db, expire_on_commit=False))
    await seeder.create(method("riscos", "# Riscos\n\nListe os principais riscos."))
    await seeder.create(
        agent(
            "analista",
            "Analista",
            persona="Você é um analista de negócios objetivo. Responda em no máximo 5 linhas.",
            uses_methods=True,
            methods=(AgentMethodLink("riscos", 0),),
        )
    )
    await seeder.create(
        SquadBody(
            slug=SQUAD,
            name="Smoke",
            language="pt-BR",
            orchestrator_title="Coordenador",
            posture=("Seja breve",),
            seats=(SquadSeat(0, "analista", legacy_role_id="analise"),),
            phases=(
                SquadPhase("enquadrar", 0, name="Enquadrar", primitive="frame-challenge"),
                SquadPhase(
                    "analisar",
                    1,
                    name="Analisar",
                    primitive="diverge",
                    seat_ordinals=(0,),
                    tasks={"analise": "Liste 2 riscos, em uma linha cada."},
                ),
                SquadPhase("sintese", 2, name="Síntese", primitive="synthesis"),
            ),
        )
    )


async def test_a_short_graph_session_completes_on_real_azure_via_langchain(
    migrated_database: str,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = azure_settings(migrated_database, monkeypatch)
    db = create_engine(DatabaseConfig(url=migrated_database, pool_size=2, max_overflow=2))
    try:
        await seed(db)
        try:
            container = await build_container(settings, owner="smoke-graph")
        except SecretResolutionError as exc:
            pytest.skip(f"Azure OpenAI credentials not resolvable: {exc}")
        except Exception as exc:  # e.g. Secrets Manager endpoint unreachable
            pytest.skip(f"Azure OpenAI credentials not resolvable: {type(exc).__name__}")
        try:
            started = await container.orchestration.start_run.execute(
                StartRunCommand(
                    workflow_key=SQUAD,
                    dossier_ids=(),
                    input={"challenge": "Vale lançar um app de cashback para PMEs?"},
                ),
                PRINCIPAL,
            )
            result = await container.run_executor.execute(started.run_id, owner="smoke-graph")
        finally:
            await container.aclose()

        run = await load_run(db, started.run_id)
        assert result.status is RunStatus.COMPLETED, (run.status, run.error)
        artifacts = await phase_artifacts(db, started.run_id)
        assert list(artifacts) == PHASES
        assert all(str(content["text"]).strip() for content in artifacts.values())
        assert all(content.get("phase_ok", True) for content in artifacts.values())
        assert artifacts["analisar"]["contributors_ok"] == 1
        assert run.usage.llm_calls >= 3 and run.usage.input_tokens > 0
    finally:
        await db.dispose()


async def phase_artifacts(db: AsyncEngine, run_id: Any) -> dict[str, dict[str, Any]]:
    async with db.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT s.workflow_step_key, a.content FROM ai_crew.orch_run_step s"
                " JOIN ai_crew.orch_artifact a ON a.id = s.artifact_id"
                " WHERE s.run_id = :r AND s.kind = 'PHASE' ORDER BY s.sequence"
            ),
            {"r": run_id},
        )
        return {str(key): dict(content) for key, content in rows}


async def load_run(db: AsyncEngine, run_id: Any) -> Run:
    async with orchestration_uow_factory(create_session_factory(db))() as uow:
        run = await uow.runs.get(run_id)
    assert run is not None
    return run
