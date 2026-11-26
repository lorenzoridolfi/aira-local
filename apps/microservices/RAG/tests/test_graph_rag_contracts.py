"""Verify public graph-RAG validation without importing a native mechanism."""

import ast
from datetime import datetime
from pathlib import Path

import pytest
from pydantic import ValidationError

from domain.rag_and_graph import (
    DocumentInput,
    DocumentStatus,
    GenerationRequest,
    GraphRAGError,
    RetrievalRequest,
    RetrievalResult,
)


@pytest.mark.parametrize("value", ["", "   ", 1, None])
def test_document_requires_unmodified_text(value: object) -> None:
    """Reject blank/nontext inputs without inserting implicit normalization."""
    with pytest.raises(ValidationError):
        DocumentInput(content=value)
    text = "  Original text\n"
    assert DocumentInput(content=text).content == text


@pytest.mark.parametrize("value", [0, -1, True, "10", 1.5])
def test_query_numeric_limits_are_strict(value: object) -> None:
    """Reject invalid limits rather than coercing tool-provided values."""
    with pytest.raises(ValidationError):
        RetrievalRequest(query="valid query", chunk_limit=value)


@pytest.mark.parametrize("query", ["", "   ", "\n\t"])
def test_query_rejects_blank_text(query: str) -> None:
    """Blank input cannot become an unbounded or meaningless native search."""
    with pytest.raises(ValidationError):
        RetrievalRequest(query=query)


def test_unknown_fields_and_naive_dates_are_rejected() -> None:
    """Infrastructure arguments cannot enter retrieval or ambiguous timestamps."""
    with pytest.raises(ValidationError):
        RetrievalRequest(query="valid query", workspace="foreign corpus")
    with pytest.raises(ValidationError):
        DocumentStatus(
            document_id="doc", state="ready", created_at=datetime(2026, 1, 1)
        )


@pytest.mark.parametrize("status,context", [("ready", ""), ("empty", "text")])
def test_empty_and_ready_are_distinct(status: str, context: str) -> None:
    """Completed empty results cannot be confused with usable context."""
    with pytest.raises(ValidationError):
        RetrievalResult(status=status, context=context, effective_profile="padrao")


def test_generation_is_explicit_and_errors_preserve_effects() -> None:
    """Default generation policy and public errors carry no vendor objects."""
    request = GenerationRequest(retrieval=RetrievalRequest(query="valid query"))
    assert request.on_empty == "return_empty"
    error = GraphRAGError("safe diagnostic", effects="possible", correlation_id="trace")
    assert str(error) == "safe diagnostic"
    assert error.effects == "possible"
    assert error.correlation_id == "trace"


def test_domain_has_no_vendor_imports_and_covers_specification() -> None:
    """Keep the authoritative core and capability methods vendor-independent."""
    source = Path(__file__).resolve().parents[1] / "src/domain/rag_and_graph.py"
    tree = ast.parse(source.read_text(encoding="utf-8"))
    imports = [
        node.module for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)
    ]
    assert not any(name and name.startswith("lightrag") for name in imports)
    protocol = next(
        node
        for node in tree.body
        if isinstance(node, ast.ClassDef) and node.name == "GraphRAGService"
    )
    methods = {
        node.name
        for node in protocol.body
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
    }
    assert len(methods) == 36
    assert {
        "open",
        "close",
        "get_capabilities",
        "ingest_documents",
        "get_document",
        "get_document_status",
        "query_context",
        "delete_document",
    } <= methods
