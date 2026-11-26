"""Wave 2 (W3): the synthesis, judge and chat roles and the optional temperature (QG-04, RT-01).

Runs the routing contract against the SDK adapter (Responses and Chat Completions) and the
LangChain adapter over a mocked HTTP transport, plus the deterministic fake's answers to the
real deliverable prompts (the legacy goldens).
"""

import json
from pathlib import Path
from typing import Any

import pytest

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmMessage,
    LlmRequest,
    LlmResponseFormat,
    MessageRole,
)
from app.modules.orchestration.infrastructure.llm.fake_gateway import DeterministicFakeLlmGateway
from app.modules.orchestration.infrastructure.llm.routing import (
    is_reasoning_model,
    temperature_for,
)
from tests.unit.orchestration.infrastructure.llm.test_azure_openai import Recorder
from tests.unit.orchestration.infrastructure.llm.test_text_tool_choice_terminal import (
    ALL_GATEWAYS,
    MakeGateway,
    text_reply,
)

RUN_OUTPUT_ROLES = [LlmCallRole.SYNTHESIS, LlmCallRole.JUDGE, LlmCallRole.CHAT]
GOLDEN_DIR = Path(__file__).parents[2] / "application" / "engine" / "deliverable" / "prompts_golden"


def request(role: LlmCallRole, user: str = "escreva", **overrides: Any) -> LlmRequest:
    values: dict[str, Any] = {
        "call_role": role,
        "messages": (
            LlmMessage(role=MessageRole.SYSTEM, content="sistema"),
            LlmMessage(role=MessageRole.USER, content=user),
        ),
    }
    values.update(overrides)
    return LlmRequest(**values)


def golden(name: str) -> str:
    return (GOLDEN_DIR / name / "expected.txt").read_text(encoding="utf-8")


def reasoning_of(body: dict[str, Any]) -> Any:
    return body.get("reasoning") or body.get("reasoning_effort")


# --- deployment and reasoning effort ----------------------------------------------------------


@ALL_GATEWAYS
@pytest.mark.parametrize("role", RUN_OUTPUT_ROLES)
async def test_run_output_roles_run_on_the_orchestrator_deployment_and_effort(
    make: MakeGateway, role: LlmCallRole
) -> None:
    recorder = Recorder(text_reply(make))
    result = await make(recorder).complete(request(role))

    assert recorder.body()["model"] == "gpt-54-orq"
    assert reasoning_of(recorder.body()) in ({"effort": "medium"}, "medium")
    assert result.deployment == "gpt-54-orq"


@ALL_GATEWAYS
async def test_judge_model_is_taken_as_a_deployment(make: MakeGateway) -> None:
    recorder = Recorder(text_reply(make))
    result = await make(recorder).complete(request(LlmCallRole.JUDGE, model_id="gpt-54-juiz"))

    assert recorder.body()["model"] == "gpt-54-juiz"
    assert result.deployment == "gpt-54-juiz"


# --- temperature ------------------------------------------------------------------------------


@ALL_GATEWAYS
async def test_temperature_is_dropped_for_a_reasoning_deployment(make: MakeGateway) -> None:
    recorder = Recorder(text_reply(make))
    await make(recorder).complete(request(LlmCallRole.JUDGE, temperature=0.0))

    assert "temperature" not in recorder.body()


@ALL_GATEWAYS
@pytest.mark.parametrize("temperature", [0.0, 0.3])
async def test_temperature_is_sent_to_a_non_reasoning_model(
    make: MakeGateway, temperature: float
) -> None:
    recorder = Recorder(text_reply(make))
    await make(recorder).complete(
        request(LlmCallRole.JUDGE, model_id="llama-juiz", temperature=temperature)
    )

    assert recorder.body()["model"] == "llama-juiz"
    assert recorder.body()["temperature"] == temperature


@ALL_GATEWAYS
async def test_no_temperature_sends_no_parameter(make: MakeGateway) -> None:
    recorder = Recorder(text_reply(make))
    await make(recorder).complete(request(LlmCallRole.JUDGE, model_id="llama-juiz"))

    assert "temperature" not in recorder.body()


@pytest.mark.parametrize(
    ("model", "reasoning"),
    [
        ("gpt-5.4", True),
        ("GPT-5-mini", True),
        ("gpt-54-orq", True),
        ("o1-preview", True),
        ("o3", True),
        ("o4-mini", True),
        ("aira-gpt-5.4", True),
        ("azure/gpt-5.4", True),
        ("aira-gpt-4o-mini", False),
        ("aira-sonnet", False),
        ("gpt-4o", False),
        ("gpt-4.1", False),
        ("llama3.2:3b", False),
        ("", False),
    ],
)
def test_reasoning_models_follow_the_v2_rule(model: str, reasoning: bool) -> None:
    assert is_reasoning_model(model) is reasoning
    assert temperature_for(request(LlmCallRole.JUDGE, temperature=0.0), model) == (
        None if reasoning else 0.0
    )


# --- deterministic fake -----------------------------------------------------------------------


async def test_fake_synthesis_answers_the_fragment_example() -> None:
    prompt = golden("section_decisao_members")
    result = await DeterministicFakeLlmGateway().complete(request(LlmCallRole.SYNTHESIS, prompt))

    assert result.text is not None
    schema = prompt.split("<schema>\n", 1)[1].rsplit("\n</schema>", 1)[0]
    assert json.loads(result.text) == json.loads(schema)
    assert set(json.loads(result.text)) == {"decisao"}


@pytest.mark.parametrize("prompt", ["sem bloco de schema", "<schema>\n[1, 2]\n</schema>"])
async def test_fake_synthesis_without_an_object_schema_answers_empty(prompt: str) -> None:
    result = await DeterministicFakeLlmGateway().complete(request(LlmCallRole.SYNTHESIS, prompt))

    assert result.text == "{}"


async def test_fake_synthesis_with_a_broken_schema_answers_empty() -> None:
    result = await DeterministicFakeLlmGateway().complete(
        request(LlmCallRole.SYNTHESIS, "<schema>\n{não é json\n</schema>")
    )

    assert result.text == "{}"


async def test_fake_judge_text_passes_every_listed_dimension() -> None:
    prompt = golden("judge_user_text_plain")
    result = await DeterministicFakeLlmGateway().complete(request(LlmCallRole.JUDGE, prompt))

    assert result.text is not None
    verdict = json.loads(result.text)
    assert verdict["veredito"] == "pass"
    assert verdict["itens"] == []
    assert [d["dimensao"] for d in verdict["dimensoes"]] == [
        "Completude vs. contrato",
        "Consistência interna",
        "Dimensão sem ajuda",
    ]
    assert {d["status"] for d in verdict["dimensoes"]} == {"ok"}


async def test_fake_judge_structured_passes_every_enum_dimension() -> None:
    response_format = json.loads(golden("judge_response_format"))["json_schema"]
    result = await DeterministicFakeLlmGateway().complete(
        request(
            LlmCallRole.JUDGE,
            golden("judge_user_structured_rubric"),
            response_format=LlmResponseFormat(
                name=response_format["name"], schema=response_format["schema"]
            ),
        )
    )

    assert result.output is not None
    dimensions = result.output["dimensoes"]
    assert isinstance(dimensions, list)
    enum = response_format["schema"]["properties"]["dimensoes"]["items"]["properties"]["dimensao"][
        "enum"
    ]
    assert [d["dimensao"] for d in dimensions if isinstance(d, dict)] == enum
    assert result.output["veredito"] == "pass"


async def test_fake_judge_structured_without_enum_has_no_dimensions() -> None:
    result = await DeterministicFakeLlmGateway().complete(
        request(
            LlmCallRole.JUDGE,
            response_format=LlmResponseFormat(name="x", schema={"type": "object"}),
        )
    )

    assert result.output == {"veredito": "pass", "dimensoes": [], "itens": []}


async def test_fake_grounding_supports_every_claim() -> None:
    result = await DeterministicFakeLlmGateway().complete(
        request(LlmCallRole.JUDGE, golden("grounding_user"))
    )

    assert result.text is not None
    claims = json.loads(result.text)["claims"]
    assert [c["claim"] for c in claims] == [
        "A carteira PME no SFN é de R$ 1,1 tri em 2026.",
        "O limite pré-aprovado venceu a priorização com 90.",
    ]
    assert {c["suporte"] for c in claims} == {"suportada"}


async def test_fake_chat_answers_short_text() -> None:
    result = await DeterministicFakeLlmGateway().complete(
        request(LlmCallRole.CHAT, golden("chat_user_with_history"))
    )

    assert result.text is not None
    assert result.text.startswith("Resposta simulada")
    assert result.output is None
    assert result.deployment == "fake"
