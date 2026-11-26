"""Pytest safety controls for tests that consume real Azure OpenAI tokens."""

import pytest


def pytest_addoption(parser: pytest.Parser) -> None:
    """Register the explicit opt-in required by real-LLM tests.

    Args:
        parser: Pytest command-line parser.
    """
    parser.addoption(
        "--run-real-llm",
        action="store_true",
        default=False,
        help="Run tests marked real_llm; these tests consume Azure OpenAI tokens.",
    )


def pytest_collection_modifyitems(
    config: pytest.Config,
    items: list[pytest.Item],
) -> None:
    """Skip every real-LLM test unless the operator explicitly opts in.

    Args:
        config: Active pytest configuration.
        items: Collected test items.

    Raises:
        pytest.UsageError: If opt-in is not paired with exact marker selection.
    """
    run_real_llm = config.getoption("--run-real-llm")
    marker_expression = config.getoption("markexpr").strip()
    if run_real_llm and marker_expression != "real_llm":
        raise pytest.UsageError(
            "--run-real-llm requires the exact marker selection: -m real_llm"
        )
    if run_real_llm:
        return
    skip = pytest.mark.skip(reason="requires both -m real_llm and --run-real-llm")
    for item in items:
        if "real_llm" in item.keywords:
            item.add_marker(skip)
