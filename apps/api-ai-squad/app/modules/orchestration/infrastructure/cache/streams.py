"""Parsing of ``XREAD`` replies, whose shape depends on the protocol (RESP2 list of
``[stream, entries]`` pairs, RESP3 mapping ``{stream: entries}``).
"""

from collections.abc import Mapping, Sequence
from typing import Any

from app.shared.infrastructure.cache.client import StreamEntry


def parse_xread(response: Any, key: str) -> list[StreamEntry]:
    """Entries of ``key`` in the ``XREAD`` reply, oldest first; empty when nothing arrived."""
    if not response:
        return []
    if isinstance(response, Mapping):
        raw = response.get(key)
        entries: Sequence[Any] = _unwrap_resp3(raw)
    else:
        entries = []
        for stream_name, stream_entries in response:
            if stream_name == key:
                entries = stream_entries
    return [(str(entry_id), dict(fields)) for entry_id, fields in entries]


def _unwrap_resp3(raw: Any) -> Sequence[Any]:
    if raw is None:
        return []
    # Some RESP3 replies nest the entries one level deeper: ``{key: [[entries]]}``.
    if raw and isinstance(raw[0], list) and raw[0] and isinstance(raw[0][0], list | tuple):
        return list(raw[0])
    return list(raw)
