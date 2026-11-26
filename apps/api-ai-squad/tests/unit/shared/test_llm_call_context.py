"""Call context of the LLM call log (design D-1, D-4)."""

import hashlib

from app.shared.application.llm_call_context import (
    OP_EMBEDDING,
    OP_RERANK,
    OP_TOOL,
    PURPOSE_BY_OPERATION,
    CallContext,
    call_context,
    call_detail,
    challenge_digest,
    current_call_context,
    purpose_for,
)
from app.shared.application.llm_usage import KNOWN_OPERATIONS, OP_SPAWN, OP_TRIAGE


def test_digest_collapses_whitespace() -> None:
    expected = hashlib.sha256(b"Reduzir churn no varejo").hexdigest()
    assert challenge_digest("Reduzir churn no varejo") == expected
    assert challenge_digest("  Reduzir\n churn\tno   varejo  ") == expected


def test_digest_of_empty_or_none_is_none() -> None:
    assert challenge_digest(None) is None
    assert challenge_digest("") is None
    assert challenge_digest(" \n\t ") is None


def test_no_context_outside_a_block() -> None:
    assert current_call_context() is None


def test_call_context_binds_and_resets_with_nesting() -> None:
    with call_context(run_id="r-1", user_name="Ana", challenge="desafio") as outer:
        assert outer == CallContext(
            run_id="r-1", user_name="Ana", challenge_digest=challenge_digest("desafio")
        )
        assert current_call_context() is outer
        with call_context(user_name="Bia") as inner:
            assert current_call_context() is inner
            assert inner.run_id is None
            assert inner.challenge_digest is None
        assert current_call_context() is outer
    assert current_call_context() is None


def test_call_detail_without_context_is_a_noop() -> None:
    with call_detail("fase x"):
        assert current_call_context() is None
    assert current_call_context() is None


def test_call_detail_overrides_and_restores() -> None:
    with call_context(run_id="r-1", user_name="Ana"):
        with call_detail("fase a"):
            ctx = current_call_context()
            assert ctx is not None
            assert (ctx.run_id, ctx.user_name, ctx.detail) == ("r-1", "Ana", "fase a")
            with call_detail("fase b"):
                inner = current_call_context()
                assert inner is not None and inner.detail == "fase b"
            restored = current_call_context()
            assert restored is not None and restored.detail == "fase a"
        after = current_call_context()
        assert after is not None and after.detail is None


def test_every_ledger_and_call_log_operation_has_a_purpose() -> None:
    call_log_only = {OP_TOOL, OP_EMBEDDING, OP_RERANK}
    assert call_log_only.isdisjoint(KNOWN_OPERATIONS)
    assert set(PURPOSE_BY_OPERATION) == set(KNOWN_OPERATIONS) | call_log_only


def test_purpose_without_detail_is_the_description() -> None:
    assert purpose_for(OP_TRIAGE, None) == "Sugerir squads para o desafio"
    assert purpose_for(OP_TRIAGE, "") == "Sugerir squads para o desafio"


def test_purpose_with_detail_appends_it() -> None:
    assert (
        purpose_for(OP_SPAWN, "fase diagnostico · lente · cfo")
        == "Contribuição de um especialista (lente) — fase diagnostico · lente · cfo"
    )


def test_purpose_of_unknown_operation() -> None:
    assert purpose_for("squad_nova", None) == "Chamada squad_nova"
    assert purpose_for("squad_nova", "x") == "Chamada squad_nova — x"
