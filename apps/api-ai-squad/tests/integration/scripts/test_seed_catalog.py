"""The local seed publishes one runnable example squad in the shared library, through the admin
use cases, idempotently, and only locally (T34, migrated to the admin by A13)."""

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.orchestration.infrastructure.persistence.workflow_projection import (
    SqlAlchemyWorkflowRepository,
)
from app.shared.infrastructure.db.engine import create_session_factory
from scripts.seed_catalog import WORKFLOW_KEY, SeedRefusedError, seed
from tests.integration.catalog.conftest import DEFAULTS
from tests.integration.scripts.conftest import script_settings


async def test_seed_publishes_a_two_step_squad_in_the_shared_library(
    migrated_database: str, engine: AsyncEngine
) -> None:
    result = await seed(script_settings(migrated_database))

    assert result.created_workflow
    workflows = SqlAlchemyWorkflowRepository(create_session_factory(engine), defaults=DEFAULTS)
    workflow = await workflows.get_active(WORKFLOW_KEY, tenant_id="local-tenant")
    assert workflow is not None
    assert [step.key for step in workflow.steps] == ["analise", "revisao"]
    assert all(step.allowed_methods for step in workflow.steps)
    participants = {ref.participant_key for step in workflow.steps for ref in step.allowed_methods}
    assert participants == {"analista-de-mercado", "revisor-de-risco"}
    # Shared library: every tenant's runs see it, and nothing is owned by a tenant.
    assert await workflows.get_active(WORKFLOW_KEY, tenant_id="other-tenant") is not None
    async with engine.connect() as conn:
        owned = await conn.scalar(
            text(
                # a squad has no library (v4_0004): "owned" is an audience row
                "SELECT count(*) FROM ai_crew.squad_tenant"
                " UNION ALL SELECT count(*) FROM ai_crew.expert WHERE tenant_id IS NOT NULL"
                " ORDER BY 1 DESC LIMIT 1"
            )
        )
    assert owned == 0


async def test_seed_is_idempotent(migrated_database: str, engine: AsyncEngine) -> None:
    first = await seed(script_settings(migrated_database))
    second = await seed(script_settings(migrated_database))

    assert second.created_workflow is False
    assert second.workflow_version == first.workflow_version
    async with engine.connect() as conn:
        versions = await conn.scalar(
            text(
                "SELECT count(*) FROM ai_crew.squad_version v JOIN ai_crew.squad s"
                " ON s.id = v.squad_id WHERE s.slug = :k"
            ),
            {"k": WORKFLOW_KEY},
        )
        expert_versions = await conn.scalar(text("SELECT count(*) FROM ai_crew.expert_version"))
    assert versions == 1
    assert expert_versions == 2


async def test_seed_refuses_non_local_environments(migrated_database: str) -> None:
    with pytest.raises(SeedRefusedError):
        await seed(
            script_settings(
                migrated_database,
                env="dev",
                auth_enabled=True,
                jwt_issuer="iss",
                jwt_audience="aud",
                jwt_public_key="unused",
            )
        )
