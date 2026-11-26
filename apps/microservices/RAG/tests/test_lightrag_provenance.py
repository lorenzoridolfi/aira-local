"""Verify graph provenance using the pinned native response formatter."""

import pytest
from lightrag.constants import GRAPH_FIELD_SEP
from lightrag.utils import convert_to_user_format, generate_reference_list_from_chunks

from domain.models import JSONObject
from domain.rag_and_graph import InsufficientProvenance, RetrievalRequest
from infrastructure.lightrag_adapter import LightRAGAdapter


def native_response(source_ids: str, file_path: str) -> JSONObject:
    """Produce the actual native wire format with two distinct document sources."""
    references, chunks = generate_reference_list_from_chunks(
        [
            {"chunk_id": "chunk-a", "content": "First source", "file_path": "a.txt"},
            {"chunk_id": "chunk-b", "content": "Second source", "file_path": "b.txt"},
        ]
    )
    raw = convert_to_user_format(
        [{"entity": "Aurora", "source_id": source_ids, "file_path": file_path}],
        [
            {
                "entity1": "Aurora",
                "entity2": "January",
                "source_id": source_ids,
                "file_path": file_path,
            }
        ],
        chunks,
        references,
        "hybrid",
    )
    raw["llm_response"] = {"content": "First source; Second source"}
    return raw


@pytest.mark.parametrize(
    "source_ids,file_path",
    [
        (f"chunk-b{GRAPH_FIELD_SEP}chunk-a{GRAPH_FIELD_SEP}chunk-a", "unknown_source"),
        ("omitted-chunk", f"b.txt{GRAPH_FIELD_SEP}a.txt"),
        (f"chunk-a{GRAPH_FIELD_SEP}chunk-b", f"a.txt{GRAPH_FIELD_SEP}b.txt"),
    ],
)
def test_required_graph_references_follow_native_links(
    source_ids: str,
    file_path: str,
) -> None:
    """Resolve multiple origins without relying on positional source/path pairing."""
    raw = native_response(source_ids, file_path)
    request = RetrievalRequest(query="Aurora", reference_policy="required")
    result = LightRAGAdapter._context(raw, request)
    assert result.status == "ready"
    assert result.context == raw["llm_response"]["content"]
    assert len(result.evidence) == 4
    for evidence in result.evidence[:2]:
        assert [reference.location for reference in evidence.references] == [
            "a.txt",
            "b.txt",
        ]
    assert all(evidence.references for evidence in result.evidence)


def test_required_graph_references_reject_unlinked_evidence() -> None:
    """Do not attach unrelated retrieved documents to an untraceable graph item."""
    raw = native_response("not-retrieved", "not-retrieved.txt")
    with pytest.raises(InsufficientProvenance):
        LightRAGAdapter._context(
            raw,
            RetrievalRequest(query="Aurora", reference_policy="required"),
        )
    result = LightRAGAdapter._context(raw, RetrievalRequest(query="Aurora"))
    assert all(not item.references for item in result.evidence[:2])


def test_required_chunk_references_reject_unknown_sources() -> None:
    """Keep strict validation for chunks with no native reference assignment."""
    raw = native_response("chunk-a", "a.txt")
    raw["data"]["chunks"][1]["reference_id"] = ""
    with pytest.raises(InsufficientProvenance, match="chunk"):
        LightRAGAdapter._context(
            raw,
            RetrievalRequest(query="Aurora", reference_policy="required"),
        )


def test_direct_reference_resolves_graph_evidence_without_source_strings() -> None:
    """Use explicit reference IDs; missing source/path adds no links."""
    raw = native_response("chunk-a", "a.txt")
    entity = raw["data"]["entities"][0]
    entity["reference_id"] = raw["data"]["references"][0]["reference_id"]
    entity.pop("source_id", None)
    entity.pop("file_path", None)
    result = LightRAGAdapter._context(
        raw,
        RetrievalRequest(query="Aurora", reference_policy="required"),
    )
    assert len(result.evidence[0].references) == 1
    assert result.evidence[0].references[0].location == "a.txt"
