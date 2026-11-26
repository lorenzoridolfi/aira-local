"""Validate the public summary API with the real configured Azure provider."""

import asyncio
from dataclasses import replace
from typing import Literal

import pytest
from pydantic import BaseModel, ConfigDict

from live_support import observed_model
from service_support import service_configuration

from domain.agent_memory import (
    ContextRequest,
    ConversationIdentity,
    MemoryMessage,
    MemoryToolCall,
    SummaryRequest,
)
from infrastructure.configuration import load_configuration
from infrastructure.langmem_adapter import LangMemAdapter
from infrastructure.model_provider import create_chat_model


class HealthSummary(BaseModel):
    """Represent the corrected health proposition and its source tool."""

    model_config = ConfigDict(extra="forbid", strict=True)

    tool: Literal["lookup_health"]
    subject: Literal["Atlas connections"]
    healthy: bool
    postgresql_blocking_caused_timeouts: bool


class DeadlineSummary(BaseModel):
    """Represent the old and current deadline proposition and its source tool."""

    model_config = ConfigDict(extra="forbid", strict=True)

    tool: Literal["lookup_deadline"]
    subject: Literal["Atlas deadline"]
    previous_hours: int
    current_hours: int


class CorrectedSummary(BaseModel):
    """Represent every fact required from the real summary scenario."""

    model_config = ConfigDict(extra="forbid", strict=True)

    health: HealthSummary
    deadline: DeadlineSummary


def assert_corrected_summary(text: str) -> None:
    """Require exact typed propositions without accepting keyword coincidence."""
    try:
        summary = CorrectedSummary.model_validate_json(text)
    except ValueError as error:
        raise AssertionError(f"Invalid structured summary: {text}") from error
    assert summary.health.healthy is True, (
        f"Atlas connection health was not supported: {text}"
    )
    assert summary.health.postgresql_blocking_caused_timeouts is False, (
        f"The refuted PostgreSQL blocking cause was not preserved: {text}"
    )
    assert summary.deadline.previous_hours == 48, (
        f"The previous Atlas deadline was not 48 hours: {text}"
    )
    assert summary.deadline.current_hours == 72, (
        f"The current Atlas deadline was not 72 hours: {text}"
    )


@pytest.mark.real_llm
def test_real_azure_summary_honors_completion_token_parameter() -> None:
    """Trigger native LangMem summarization, retaining coverage and current input."""
    providers = service_configuration()
    configuration = load_configuration(
        "crew_memory",
        overrides=(
            "memory.summary.model=summary",
            "memory.summary.trigger_tokens=100",
            "memory.summary.input_tokens=4000",
            "memory.summary.max_summary_tokens=512",
            "memory.context.window_tokens=8000",
            "memory.context.response_tokens=512",
            "memory.context.material_tokens=1000",
        ),
    )
    configuration = replace(configuration, memory=replace(
        configuration.memory, summary=replace(
            configuration.memory.summary, initial_prompt=(
                "Return only JSON with this exact shape: "
                '{"health":{"tool":"lookup_health","subject":"Atlas connections",'
                '"healthy":true,"postgresql_blocking_caused_timeouts":false},'
                '"deadline":{"tool":"lookup_deadline","subject":"Atlas deadline",'
                '"previous_hours":48,"current_hours":72}}. Preserve the corrected '
                "facts and tool associations from the supplied reference data."
            ),
        ),
    ))
    history = (
        MemoryMessage(
            message_id="hypothesis",
            role="user",
            content=(
                "A hipótese inicial era que bloqueios PostgreSQL causavam os timeouts, "
                "mas essa hipótese ainda não estava confirmada. "
            )
            * 10,
        ),
        MemoryMessage(
            message_id="tool-request",
            role="assistant",
            content="",
            tool_calls=(
                MemoryToolCall(
                    call_id="tool-call-health",
                    name="lookup_health",
                    arguments={"service": "Atlas"},
                ),
            ),
        ),
        MemoryMessage(
            message_id="tool-result",
            role="tool",
            content=(
                "A verificação correlacionada mostrou conexões saudáveis; bloqueios "
                "PostgreSQL não foram a causa dos timeouts."
            ),
            tool_call_id="tool-call-health",
        ),
        MemoryMessage(
            message_id="correction",
            role="user",
            content=(
                "Correção: o prazo do Atlas não é 48 horas; "
                "o prazo atual é 72 horas."
            ),
        ),
        MemoryMessage(
            message_id="deadline-request", role="assistant", content="",
            tool_calls=(MemoryToolCall(
                call_id="tool-call-deadline", name="lookup_deadline",
                arguments={"service": "Atlas"},
            ),),
        ),
        MemoryMessage(
            message_id="deadline-result", role="tool",
            content=("lookup_deadline confirms previous deadline 48 hours was "
                     "replaced; current Atlas deadline is 72 hours."),
            tool_call_id="tool-call-deadline",
        ),
        MemoryMessage(
            message_id="current", role="user", content="Qual evidência falta?"
        ),
    )

    async def run() -> None:
        """Use owned real clients and the adapter consumed by the application."""
        model = observed_model(create_chat_model(providers), "summary")
        with model.root_client:
            async with model.root_async_client:
                adapter = LangMemAdapter(
                    configuration.memory, models={"summary": model}
                )
                await adapter.open()
                try:
                    result = await adapter.summarize_history(
                        SummaryRequest(
                            identity=ConversationIdentity(
                                session_id="summary-contract",
                                participant_id="problem_discovery",
                                branch_id="real-provider",
                            ),
                            messages=history,
                        )
                    )
                    assert result.summary is not None
                    assert result.summary.text.strip()
                    assert result.summary.covered_message_ids == tuple(
                        message.message_id for message in history[:-1]
                    )
                    assert result.messages[-1] == history[-1]
                    assert_corrected_summary(result.summary.text)
                    prepared = await adapter.prepare_context(
                        ContextRequest(
                            identity=ConversationIdentity(
                                session_id="summary-contract",
                                participant_id="problem_discovery",
                                branch_id="real-provider",
                            ),
                            messages=history,
                            previous_summary=result.summary,
                            instructions="Answer only from corrected evidence.",
                        )
                    )
                    assert prepared.summary == result.summary
                    assert prepared.messages[-1] == history[-1]
                finally:
                    await adapter.close()

    asyncio.run(run())
