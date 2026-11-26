"""The ONE list of tables this project owns in ``ai_crew`` (see ``docs/schema-mapping.md`` §4).

``migrations/env.py`` uses it in ``include_object``: anything not listed here is never
created, altered or dropped by Alembic. It also lists the ``dossiers`` module tables, as
plain names, so the list stays in a single place without cross-module imports.
"""

OWN_TABLES: frozenset[str] = frozenset(
    {
        # orchestration — execution
        "orch_run",
        "orch_run_step",
        "orch_artifact",
        "orch_human_request",
        "orch_chat",
        # new context brought to a session in course (v4_0020_run_context, AD-13)
        "orch_run_context",
        # superseded documents of the redone phases (v4_0021_phase_version, VER-01)
        "orch_phase_version",
        # LLM call log — one row per call (v4_0005_llm_call_log, D-2)
        "orch_llm_call",
        # orchestration — catalog extensions (per version)
        "orch_expert_settings",
        "orch_method_settings",
        "orch_phase_settings",
        # squad audience — N:N squad ↔ customer (v4_0004_squad_audience, AUD-01)
        "squad_tenant",
        # client layer — guidelines and documents per customer (v4_0014_client_layer)
        "client_layer_doc",
        # acervo conforme o vault, onda A (v4_0012_acervo_aditivo): o assento que absorve o
        # papel, quem senta na fase, a linha de dossiê do agente, as tensões e o pin do run
        "squad_seat",
        "squad_phase_seat",
        "expert_dossier_line",
        "expert_dossier_line_slice",
        "expert_tension",
        "orch_run_pin",
        # dossiers — ingestion, documents, chunks
        "orch_dossier_ingestion",
        "orch_document",
        "orch_chunk",
    }
)

ALEMBIC_VERSION_TABLE = "alembic_version_v4"
