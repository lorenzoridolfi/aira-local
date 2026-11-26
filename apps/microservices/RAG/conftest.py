"""Register project test options before pytest discovers positional directories."""

from pathlib import Path

import pytest

from infrastructure.configuration import DEFAULT_CONFIGURATION_PATH
from tests.live_support import DEFAULT_OUTPUT_LIMIT, DEFAULT_TOKEN_THRESHOLD


def pytest_addoption(parser: pytest.Parser) -> None:
    """Register the existing service and real-provider options at the project root."""
    parser.addoption(
        "--hydra-config-dir",
        type=Path,
        default=DEFAULT_CONFIGURATION_PATH,
        help="Directory containing native Hydra YAML nodes.",
    )
    parser.addoption(
        "--run-real-llm",
        action="store_true",
        default=False,
        help="Run tests marked real_llm; these tests consume Azure OpenAI tokens.",
    )
    parser.addoption(
        "--rag-config",
        help="Hydra ConfigStore name for real graph-RAG tests.",
    )
    parser.addoption(
        "--config-override",
        action="append",
        default=[],
        help="Repeatable explicit Hydra override for integration settings.",
    )
    parser.addoption(
        "--real-llm-max-calls",
        type=int,
        default=None,
        help="Per-test request cap (default: 3; full workflow: 20).",
    )
    parser.addoption(
        "--real-llm-max-output-tokens",
        type=int,
        default=DEFAULT_OUTPUT_LIMIT,
        help="Provider output-token cap per request.",
    )
    parser.addoption(
        "--real-llm-token-threshold",
        type=int,
        default=DEFAULT_TOKEN_THRESHOLD,
        help="Stop subsequent requests after this reported token total.",
    )
