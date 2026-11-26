from datetime import UTC

from app.shared.infrastructure.clock import SystemClock, UuidV7Generator


def test_uuid_v7_is_version_7_and_time_ordered() -> None:
    generator = UuidV7Generator()

    ids = [generator.new_id() for _ in range(500)]

    assert all(value.version == 7 for value in ids)
    assert len(set(ids)) == len(ids)
    assert ids == sorted(ids)


def test_system_clock_is_utc_aware() -> None:
    now = SystemClock().now()

    assert now.tzinfo is UTC
