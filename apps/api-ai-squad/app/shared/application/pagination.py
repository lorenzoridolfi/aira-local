"""Opaque cursor pagination.

A cursor is base64url-encoded JSON produced by the repository that issued it. Clients must
treat it as opaque; a cursor that does not decode is a validation error, not a 500.
"""

import base64
import binascii
import json
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from app.shared.domain.errors import ValidationError

MAX_PAGE_SIZE = 100
DEFAULT_PAGE_SIZE = 20

type CursorValue = str | int | None


def encode_cursor(position: Mapping[str, CursorValue]) -> str:
    raw = json.dumps(dict(position), separators=(",", ":"), sort_keys=True).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def decode_cursor(cursor: str) -> dict[str, CursorValue]:
    padded = cursor + "=" * (-len(cursor) % 4)
    try:
        data: Any = json.loads(base64.urlsafe_b64decode(padded.encode()))
    except (binascii.Error, ValueError, UnicodeDecodeError) as exc:
        raise ValidationError("invalid cursor") from exc
    if not isinstance(data, dict) or not all(
        isinstance(value, str | int) or value is None for value in data.values()
    ):
        raise ValidationError("invalid cursor")
    return data


@dataclass(frozen=True, slots=True)
class PageRequest:
    cursor: str | None = None
    limit: int = DEFAULT_PAGE_SIZE

    def __post_init__(self) -> None:
        if not 1 <= self.limit <= MAX_PAGE_SIZE:
            raise ValidationError(f"limit must be between 1 and {MAX_PAGE_SIZE}")

    def position(self) -> dict[str, CursorValue] | None:
        return decode_cursor(self.cursor) if self.cursor else None


@dataclass(frozen=True, slots=True)
class Page[T]:
    items: tuple[T, ...]
    next_cursor: str | None = None
