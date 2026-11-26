"""RL-22/RL-23: ``render_prompt`` and the frozen copy in migration ``v4_0006``."""

import importlib.util
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from typing import cast

import pytest

from app.modules.orchestration.application.ports.outbound.llm_call_log import render_prompt

APP_ROOT = Path(__file__).resolve().parents[5]
MIGRATION = APP_ROOT / "migrations" / "versions" / "20261016_v4_0006_llm_call_prompt.py"

type Messages = Sequence[Mapping[str, object]]

ROUND_TRIP: list[Mapping[str, object]] = [
    {"role": "system", "content": "sys"},
    {"role": "user", "content": "pergunta"},
    {
        "role": "assistant",
        "content": "",
        "tool_calls": [{"id": "c1", "name": "abrir_dossie", "arguments": {"z": 1, "a": "ç"}}],
    },
    {"role": "tool", "content": "dossie", "tool_call_id": "c1"},
    {"role": "assistant", "content": "pronto"},
]


def test_system_and_user() -> None:
    messages = [{"role": "system", "content": "sys"}, {"role": "user", "content": "oi"}]
    assert render_prompt(messages) == "### system\nsys\n\n### user\noi"


def test_tool_round_trip_resolves_the_tool_name() -> None:
    assert render_prompt(ROUND_TRIP) == (
        "### system\nsys\n\n"
        "### user\npergunta\n\n"
        '### assistant\n→ abrir_dossie({"a": "ç", "z": 1})\n\n'
        "### tool abrir_dossie (c1)\ndossie\n\n"
        "### assistant\npronto"
    )


def test_tool_result_with_unresolved_or_missing_id() -> None:
    messages = [
        {"role": "tool", "content": "x", "tool_call_id": "nope"},
        {"role": "tool", "content": "y"},
    ]
    assert render_prompt(messages) == "### tool (nope)\nx\n\n### tool\ny"


def test_assistant_with_content_and_tool_calls() -> None:
    messages = [
        {
            "role": "assistant",
            "content": "vou buscar",
            "tool_calls": [
                {"id": "a", "name": "um", "arguments": {}},
                {"id": "b", "name": "dois", "arguments": {"q": "x"}},
            ],
        }
    ]
    assert render_prompt(messages) == ('### assistant\nvou buscar\n→ um({})\n→ dois({"q": "x"})')


def test_content_is_verbatim() -> None:
    content = '  espaços\n\n```json\n{"a": 1}\n```\n\t fim  \n'
    assert render_prompt([{"role": "user", "content": content}]) == f"### user\n{content}"


def test_empty_message_list() -> None:
    assert render_prompt([]) == ""


def _frozen_render() -> Callable[[Messages], str]:
    spec = importlib.util.spec_from_file_location("v4_0006_llm_call_prompt", MIGRATION)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return cast(Callable[[Messages], str], module.render_prompt)


@pytest.mark.parametrize(
    "messages",
    [
        ROUND_TRIP,
        [{"role": "user", "content": "  ```x```  \n"}],
        [{"role": "tool", "content": "x", "tool_call_id": "nope"}, {"role": "tool", "content": ""}],
        [{"role": "assistant", "content": "a", "tool_calls": [{"id": "i", "name": "n"}]}],
        [],
    ],
)
def test_migration_frozen_copy_agrees(messages: Messages) -> None:
    assert _frozen_render()(messages) == render_prompt(messages)
