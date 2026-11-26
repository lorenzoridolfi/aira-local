"""Relatório de uso da LLM de uma sessão da v4, em Markdown (spec RL-14..19, design D-6).

Usage: ``uv run python -m scripts.llm_usage_report --session <run_id> [> relatorio.md]``

Reads ``ai_crew.orch_llm_call`` (one row per LLM call), the run
and, when found, the squad suggestion that preceded it (RL-16), and PRINTS the Markdown to
stdout — nothing is saved to disk (redirect it to keep a file); errors go to stderr. The
database comes ONLY from the ``DATABASE_URL`` environment variable. Read-only.

A thin CLI (EX-06): the reading is ``SqlLlmUsageReportReader`` and the rendering
``render_report`` of the app — the same ones the HTTP export uses —, here unscoped (any
tenant) and complete (``for_client=False``: with the model and the provider errors).
"""

import argparse
import asyncio
import os
import sys
import uuid
from datetime import UTC, datetime

from app.modules.orchestration.application.reports.llm_usage_report import (
    ReportData,
    render_report,
)
from app.modules.orchestration.infrastructure.persistence.llm_usage_report import (
    SqlLlmUsageReportReader,
)
from app.shared.infrastructure.db.engine import (
    DatabaseConfig,
    create_engine,
    create_session_factory,
)

EXIT_NOT_FOUND = 2


async def load_report(database_url: str, run_id: str) -> ReportData | None:
    """Everything the report needs, or ``None`` when the session does not exist."""
    engine = create_engine(DatabaseConfig(url=database_url, pool_size=1, max_overflow=0))
    try:
        reader = SqlLlmUsageReportReader(create_session_factory(engine))
        return await reader.load(run_id, tenant_id="", unscoped=True)
    finally:
        await engine.dispose()


# ── CLI ─────────────────────────────────────────────────────────────────────────────────


def _fail(message: str) -> int:
    print(message, file=sys.stderr)
    return EXIT_NOT_FOUND


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--session", required=True, help="id da sessão (orch_run.id)")
    args = parser.parse_args(argv)

    try:
        run_id = str(uuid.UUID(args.session))
    except ValueError:
        return _fail(f"--session não é um id de sessão válido: {args.session}")
    database_url = os.environ.get("DATABASE_URL", "").strip()
    if not database_url:
        return _fail("DATABASE_URL não está definida; o relatório lê o banco só por ela.")

    data = asyncio.run(load_report(database_url, run_id))
    if data is None:
        return _fail(f"Sessão {run_id} não encontrada em ai_crew.orch_run.")
    if not data.calls:
        return _fail(
            f"A sessão {run_id} não tem chamadas de LLM gravadas em ai_crew.orch_llm_call. "
            "Ela rodou antes de o log de chamadas ser sempre gravado?"
        )

    content = render_report(
        data.run, data.suggestion, data.calls, datetime.now(UTC), for_client=False
    )
    sys.stdout.write(content)
    return 0


if __name__ == "__main__":
    sys.exit(main())
