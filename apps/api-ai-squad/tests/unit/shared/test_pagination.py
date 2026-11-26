import base64

import pytest

from app.shared.application.pagination import (
    MAX_PAGE_SIZE,
    Page,
    PageRequest,
    decode_cursor,
    encode_cursor,
)
from app.shared.domain.errors import ValidationError


def test_cursor_round_trip() -> None:
    position = {"created_at": "2026-10-05T12:00:00+00:00", "id": "abc", "sequence": 7}

    cursor = encode_cursor(position)

    assert "=" not in cursor
    assert decode_cursor(cursor) == position


@pytest.mark.parametrize(
    "cursor", ["not-base64!!", "aGVsbG8", encode_cursor({"a": "b"})[:-3] + "@@"]
)
def test_garbage_cursor_is_a_validation_error(cursor: str) -> None:
    with pytest.raises(ValidationError):
        decode_cursor(cursor)


def test_cursor_with_nested_values_is_refused() -> None:
    cursor = base64.urlsafe_b64encode(b'{"a": {"b": 1}}').decode()

    with pytest.raises(ValidationError):
        decode_cursor(cursor)


@pytest.mark.parametrize("limit", [0, MAX_PAGE_SIZE + 1, -5])
def test_page_size_is_bounded(limit: int) -> None:
    with pytest.raises(ValidationError):
        PageRequest(limit=limit)


def test_page_request_exposes_decoded_position() -> None:
    request = PageRequest(cursor=encode_cursor({"id": 3}), limit=MAX_PAGE_SIZE)

    assert request.position() == {"id": 3}
    assert PageRequest().position() is None


def test_page_holds_items_and_next_cursor() -> None:
    page = Page(items=(1, 2), next_cursor="x")

    assert page.items == (1, 2)
    assert page.next_cursor == "x"
