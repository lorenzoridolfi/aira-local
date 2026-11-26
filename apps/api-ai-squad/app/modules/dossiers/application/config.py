"""Tunables of the dossiers module, filled by the composition root from ``Settings``."""

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class DossierSettings:
    max_bytes: int = 5_242_880
    embed_batch_size: int = 96
    chunk_target_tokens: int = 800
    chunk_overlap_tokens: int = 100
    vector_candidates: int = 30
    text_candidates: int = 30
    fused_candidates: int = 40
    rrf_k: int = 60
    default_top_k: int = 8
    # Client corpus (spec api-ai-squad-v4-rag-do-cliente).
    attachment_max_bytes: int = 5_242_880
    """Size limit of the ORIGINAL file of an attachment (its text obeys ``max_bytes``)."""
    attachment_part_bytes: int = 8_388_608
    """Size of each multipart part of an attachment upload (the memory one upload holds)."""
    attachment_url_ttl_seconds: int = 300
    knowledge_top_k: int = 6
