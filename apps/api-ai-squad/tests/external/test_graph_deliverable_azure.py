"""Smoke of a short ``graph`` session WITH the template deliverable against the real Azure
OpenAI via LangChain (W9, acceptance criterion 6 of spec
``api-ai-squad-v4-motor-langgraph-entregavel``).

``-m external``, off by default. The Azure settings come from the environment as in
:mod:`tests.external.test_graph_session_azure` (same capture at import, same skips)::

    uv run --env-file .env pytest -m external tests/external/test_graph_deliverable_azure.py

The database is a throwaway migrated Postgres (testcontainers), never the one of the env. The
squad (frame-challenge, one lens phase, synthesis) is written by the admin write path, linked
to the legacy ``readout-decision-council`` with its ``context.json`` and both partials, seeded
by SQL from the render goldens (the rows the ingestion would hold), and runs with the quality
gate on over a one-dimension rubric.
"""

import json
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.bootstrap.container import build_container
from app.bootstrap.secrets import SecretResolutionError
from app.modules.admin.domain.entities import (
    AgentMethodLink,
    MethodBody,
    MethodKind,
    SquadBody,
    SquadPhase,
    SquadSeat,
)
from app.modules.orchestration.application.ports.inbound.runs import StartRunCommand
from app.modules.orchestration.domain.deliverable_artifact import DeliverableArtifactContent
from app.modules.orchestration.domain.run import RunStatus
from app.shared.infrastructure.db.engine import DatabaseConfig, create_engine
from tests.external.test_graph_session_azure import azure_settings, load_run, phase_artifacts
from tests.integration.catalog.admin_seed import AdminSeeder, agent, method
from tests.integration.catalog.conftest import migrated_database  # noqa: F401
from tests.integration.conftest import fresh_database, postgres_server  # noqa: F401
from tests.integration.worker.conftest import PRINCIPAL
from tests.integration.worker.test_graph_engine import deliverable_artifact

pytestmark = pytest.mark.external

GOLDENS = (
    Path(__file__).parents[1] / "unit/orchestration/infrastructure/render/goldens/artifacts.json"
)
READOUT = "library/visual-artifacts/readout-decision-council.html"
PARTIALS = (
    "library/visual-artifacts/_readout.html",
    "library/visual-artifacts/_readout-base.css",
)
SQUAD = "smoke-deliverable"
PHASES = ["enquadrar", "analisar", "sintese"]
RUBRIC = "rubrica-smoke"
RUBRIC_BODY = (
    "# Rubrica do smoke\n\n"
    "| Dimensão | O que verificar | Severidade se violada |\n"
    "| --- | --- | --- |\n"
    "| Recomendação clara | A recomendação nomeia uma opção e a primeira ação | média |\n"
)


async def seed(db: AsyncEngine) -> None:
    seeder = AdminSeeder(db, async_sessionmaker(db, expire_on_commit=False))
    artifacts = {row["path"]: row for row in json.loads(GOLDENS.read_text(encoding="utf-8"))}
    for path in PARTIALS:
        await seeder.visual_artifact(path, artifacts[path]["html"], category="partial")
    await seeder.visual_artifact(
        READOUT,
        artifacts[READOUT]["html"],
        category="readout",
        context_schema=artifacts[READOUT]["context_schema"],
    )
    await seeder.create(method("riscos", "# Riscos\n\nListe os principais riscos."))
    await seeder.create(
        MethodBody(slug=RUBRIC, name="Rubrica do smoke", kind=MethodKind.RUBRIC, body=RUBRIC_BODY)
    )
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
            name="Smoke do entregável",
            language="pt-BR",
            orchestrator_title="Coordenador",
            posture=("Seja breve",),
            recipe_origin="decision-council",
            readout_template=READOUT,
            quality_gate_enabled=True,
            quality_gate_rubric=RUBRIC,
            seats=(SquadSeat(0, "analista", legacy_role_id="analise"),),
            phases=(
                SquadPhase("enquadrar", 0, name="Enquadrar", primitive="frame-challenge"),
                SquadPhase(
                    "analisar",
                    1,
                    name="Analisar",
                    primitive="diverge",
                    seat_ordinals=(0,),
                    tasks={"analise": "Liste 2 riscos e 1 opção, em uma linha cada."},
                ),
                SquadPhase("sintese", 2, name="Síntese", primitive="synthesis"),
            ),
        )
    )


async def test_a_short_session_with_a_template_ends_with_the_verified_deliverable(
    migrated_database: str,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = azure_settings(migrated_database, monkeypatch)
    db = create_engine(DatabaseConfig(url=migrated_database, pool_size=2, max_overflow=2))
    try:
        await seed(db)
        try:
            container = await build_container(settings, owner="smoke-deliverable")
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
            result = await container.run_executor.execute(started.run_id, owner="smoke-deliverable")
        finally:
            await container.aclose()

        run = await load_run(db, started.run_id)
        assert result.status is RunStatus.COMPLETED, (run.status, run.error)
        assert list(await phase_artifacts(db, started.run_id)) == PHASES
        content = DeliverableArtifactContent.from_json(
            await deliverable_artifact(db, started.run_id)
        )
        assert content.rendered and content.html and "<html" in content.html
        data: dict[str, Any] = dict(content.data or {})
        assert str(data.get("titulo") or "").strip()
        assert data["meta"]["recipe"] == "decision-council"
        verificacao = data.get("verificacao")
        assert isinstance(verificacao, dict) and verificacao.get("veredito"), verificacao
        # Fail-soft: a degraded deliverable (e.g. the judge failing the rubric) still renders;
        # the smoke reports why instead of failing on the model's judgement.
        print(
            "smoke deliverable:",
            json.dumps(
                {
                    "titulo": data["titulo"],
                    "veredito": verificacao["veredito"],
                    "degraded": content.degraded,
                    "degraded_reason": content.degraded_reason,
                    "panel": [content.panel_ok, content.panel_total],
                    "llm_calls": run.usage.llm_calls,
                },
                ensure_ascii=False,
            ),
        )
    finally:
        await db.dispose()
