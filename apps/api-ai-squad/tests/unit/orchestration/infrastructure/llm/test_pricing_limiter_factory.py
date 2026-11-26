import asyncio
import logging
from decimal import Decimal

import pytest

from app.modules.orchestration.infrastructure.llm.azure_openai import (
    AzureOpenAiConfig,
    AzureOpenAiLlmGateway,
)
from app.modules.orchestration.infrastructure.llm.factory import build_llm_gateway
from app.modules.orchestration.infrastructure.llm.fake_gateway import DeterministicFakeLlmGateway
from app.modules.orchestration.infrastructure.llm.langchain_azure import LangChainAzureLlmGateway
from app.modules.orchestration.infrastructure.llm.litellm import LiteLlmConfig, LiteLlmGateway
from app.modules.orchestration.infrastructure.llm.local_limiter import LocalLlmRateLimiter
from app.modules.orchestration.infrastructure.llm.pricing import PriceTable, TokenPrice


def test_price_table_from_json() -> None:
    table = PriceTable.from_json(
        '{"gpt": {"input_per_million": 1.25, "cached_input_per_million": 0.125,'
        ' "output_per_million": 10}}'
    )
    cost = table.cost("gpt", input_tokens=2_000_000, cached_tokens=1_000_000, output_tokens=0)
    assert cost == Decimal("1.375")


@pytest.mark.parametrize(
    "raw",
    [
        "not json",
        "[]",
        '{"gpt": 3}',
        '{"gpt": {"price": 1}}',
        '{"gpt": {"input_per_million": "x"}}',
    ],
)
def test_price_table_rejects_invalid_json(raw: str) -> None:
    with pytest.raises(ValueError):
        PriceTable.from_json(raw)


def test_negative_price_is_rejected() -> None:
    with pytest.raises(ValueError):
        TokenPrice(input_per_million=Decimal(-1))


def test_cached_tokens_never_exceed_input(caplog: pytest.LogCaptureFixture) -> None:
    table = PriceTable({"m": TokenPrice(Decimal(1), Decimal(0), Decimal(0))})
    assert table.cost("m", input_tokens=10, cached_tokens=50, output_tokens=0) == Decimal(0)


def test_missing_price_warns_once(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.WARNING)
    table = PriceTable({})
    for _ in range(3):
        assert table.cost("x", input_tokens=10, cached_tokens=0, output_tokens=5) == 0
    assert [r.getMessage() for r in caplog.records] == ["llm_price_missing"]


async def test_local_limiter_caps_concurrency() -> None:
    limiter = LocalLlmRateLimiter(2)
    active = 0
    peak = 0

    async def call() -> None:
        nonlocal active, peak
        async with limiter.slot():
            active += 1
            peak = max(peak, active)
            await asyncio.sleep(0.01)
            active -= 1

    await asyncio.gather(*(call() for _ in range(6)))
    assert peak == 2


def test_local_limiter_requires_positive_capacity() -> None:
    with pytest.raises(ValueError):
        LocalLlmRateLimiter(0)


async def _key() -> str:
    return "k"


def test_factory_selects_provider() -> None:
    assert isinstance(build_llm_gateway("fake"), DeterministicFakeLlmGateway)
    config = AzureOpenAiConfig(
        endpoint="https://e.openai.azure.com",
        api_version="v",
        orchestrator_deployment="o",
        participant_deployment="p",
    )
    assert isinstance(
        build_llm_gateway("azure_openai", azure=config, api_key=_key), AzureOpenAiLlmGateway
    )
    assert isinstance(
        build_llm_gateway("azure_openai", azure=config, api_key=_key, client="langchain"),
        LangChainAzureLlmGateway,
    )
    with pytest.raises(ValueError, match="LLM client"):
        build_llm_gateway("azure_openai", azure=config, api_key=_key, client="other")
    with pytest.raises(ValueError):
        build_llm_gateway("azure_openai")
    with pytest.raises(ValueError):
        build_llm_gateway("ollama")
    litellm = LiteLlmConfig(
        base_url="https://gateway.example/v1", orchestrator_model="o", participant_model="p"
    )
    assert isinstance(build_llm_gateway("litellm", litellm=litellm, api_key=_key), LiteLlmGateway)
    with pytest.raises(ValueError, match="litellm"):
        build_llm_gateway("litellm", api_key=_key)
