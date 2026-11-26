"""Tests for deterministic AWS Lambda ZIP packaging."""

import hashlib
import importlib.util
import json
import stat
import zipfile
from pathlib import Path
from types import ModuleType

import pytest

SCRIPT_PATH = Path(__file__).parents[1] / "scripts" / "build_package.py"


def _load_build_module() -> ModuleType:
    """Load the standalone packaging script through its filesystem interface."""
    specification = importlib.util.spec_from_file_location("build_package", SCRIPT_PATH)
    if specification is None or specification.loader is None:
        raise RuntimeError(f"Cannot load packaging script: {SCRIPT_PATH}")
    module = importlib.util.module_from_spec(specification)
    specification.loader.exec_module(module)
    return module


BUILD = _load_build_module()


def _inputs(
    root: Path, payloads: dict[str, bytes] | None = None
) -> tuple[Path, Path, Path]:
    """Create minimal staging, source, and configuration trees."""
    staging = root / "staging"
    source = root / "src"
    config = root / "config"
    staging.mkdir(parents=True)
    (source / "services").mkdir(parents=True)
    config.mkdir()
    (source / "services" / "lambda_handler.py").write_text(
        '"""Lambda handler."""\n\ndef handler(event, context):\n'
        '    """Handle one event."""\n'
        "    return {}\n",
        encoding="utf-8",
    )
    for relative_name, content in (payloads or {}).items():
        path = staging / relative_name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
    return staging, source, config


def _build(root: Path, **limits: int) -> tuple[dict[str, str | int], Path, Path]:
    """Build a package from a minimal explicit input tree."""
    staging, source, config = _inputs(root)
    output = root / "dist" / "crew.zip"
    manifest = root / "dist" / "crew-package.json"
    summary = BUILD.build_package(
        staging,
        output,
        manifest,
        source=source,
        config=config,
        **limits,
    )
    return summary, output, manifest


def test_below_and_exact_limits_are_accepted(tmp_path: Path) -> None:
    """Accept packages below both limits and exactly at either inclusive limit."""
    baseline, _, _ = _build(tmp_path / "baseline")
    compressed = int(baseline["compressed_bytes"])
    uncompressed = int(baseline["uncompressed_bytes"])

    below_root = tmp_path / "below"
    _build(
        below_root,
        compressed_limit_bytes=compressed + 1,
        uncompressed_limit_bytes=uncompressed + 1,
    )
    compressed_root = tmp_path / "compressed-exact"
    _build(
        compressed_root,
        compressed_limit_bytes=compressed,
        uncompressed_limit_bytes=uncompressed + 1,
    )
    uncompressed_root = tmp_path / "uncompressed-exact"
    _build(
        uncompressed_root,
        compressed_limit_bytes=compressed + 1,
        uncompressed_limit_bytes=uncompressed,
    )


def test_one_byte_over_each_limit_is_rejected(tmp_path: Path) -> None:
    """Reject packages one byte above compressed or uncompressed limits."""
    baseline, _, _ = _build(tmp_path / "baseline")
    compressed = int(baseline["compressed_bytes"])
    uncompressed = int(baseline["uncompressed_bytes"])

    with pytest.raises(ValueError, match="Compressed package"):
        _build(
            tmp_path / "compressed",
            compressed_limit_bytes=compressed - 1,
            uncompressed_limit_bytes=uncompressed,
        )
    with pytest.raises(ValueError, match="Uncompressed package"):
        _build(
            tmp_path / "uncompressed",
            compressed_limit_bytes=compressed,
            uncompressed_limit_bytes=uncompressed - 1,
        )


def test_compressible_aggregate_content_uses_uncompressed_sum(tmp_path: Path) -> None:
    """Reject compressible aggregate content based on summed file sizes."""
    staging, source, config = _inputs(
        tmp_path,
        {"first.txt": b"a" * 4000, "nested/second.txt": b"b" * 4000},
    )
    output = tmp_path / "crew.zip"
    manifest = tmp_path / "crew.json"
    with pytest.raises(ValueError, match="Uncompressed package"):
        BUILD.build_package(
            staging,
            output,
            manifest,
            source=source,
            config=config,
            compressed_limit_bytes=BUILD.COMPRESSED_LIMIT_BYTES,
            uncompressed_limit_bytes=7999,
        )


def test_missing_handler_and_symlink_are_rejected(tmp_path: Path) -> None:
    """Reject a missing handler module and any symbolic link."""
    missing_root = tmp_path / "missing"
    staging, source, config = _inputs(missing_root)
    (source / "services" / "lambda_handler.py").unlink()
    with pytest.raises(ValueError, match="handler is absent"):
        BUILD.build_package(
            staging,
            missing_root / "crew.zip",
            missing_root / "crew.json",
            source=source,
            config=config,
        )

    link_root = tmp_path / "link"
    staging, source, config = _inputs(link_root)
    (staging / "target.txt").write_text("target", encoding="utf-8")
    (staging / "link.txt").symlink_to(staging / "target.txt")
    with pytest.raises(ValueError, match="Symbolic links"):
        BUILD.build_package(
            staging,
            link_root / "crew.zip",
            link_root / "crew.json",
            source=source,
            config=config,
        )


def test_duplicate_archive_destination_is_rejected(tmp_path: Path) -> None:
    """Reject files from staging and source that map to the same ZIP path."""
    staging, source, config = _inputs(tmp_path)
    (staging / "services").mkdir()
    (staging / "services" / "lambda_handler.py").write_text(
        "def handler(event, context): return {}\n", encoding="utf-8"
    )
    with pytest.raises(ValueError, match="Duplicate archive destination"):
        BUILD.build_package(
            staging,
            tmp_path / "crew.zip",
            tmp_path / "crew.json",
            source=source,
            config=config,
        )


def test_manifest_hash_metrics_and_normalized_metadata(tmp_path: Path) -> None:
    """Publish a manifest matching ZIP bytes, entries, and normalized metadata."""
    summary, output, manifest = _build(tmp_path)
    stored = json.loads(manifest.read_text(encoding="utf-8"))
    with zipfile.ZipFile(output) as archive:
        entries = archive.infolist()

    assert stored == summary
    assert summary["sha256"] == hashlib.sha256(output.read_bytes()).hexdigest()
    assert summary["compressed_bytes"] == output.stat().st_size
    assert summary["uncompressed_bytes"] == sum(entry.file_size for entry in entries)
    assert summary["file_count"] == len(entries)
    assert [entry.filename for entry in entries] == sorted(
        entry.filename for entry in entries
    )
    assert all(entry.date_time == BUILD.ZIP_TIMESTAMP for entry in entries)
    assert all(stat.S_IMODE(entry.external_attr >> 16) == 0o644 for entry in entries)
    assert all(not entry.is_dir() for entry in entries)


def test_dependency_modules_named_docs_are_preserved(tmp_path: Path) -> None:
    """Retain importable dependency code located beneath a docs package."""
    staging, source, config = _inputs(
        tmp_path,
        {"botocore/docs/waiter.py": b'"""Runtime module."""\n'},
    )
    output = tmp_path / "crew.zip"

    BUILD.build_package(
        staging,
        output,
        tmp_path / "crew.json",
        source=source,
        config=config,
    )

    with zipfile.ZipFile(output) as archive:
        assert "botocore/docs/waiter.py" in archive.namelist()


def test_equivalent_builds_are_reproducible(tmp_path: Path) -> None:
    """Produce identical ZIP bytes despite differing source metadata."""
    first, first_zip, _ = _build(tmp_path / "first")
    staging, source, config = _inputs(tmp_path / "second")
    handler = source / "services" / "lambda_handler.py"
    handler.chmod(0o755)
    output = tmp_path / "second" / "dist" / "crew.zip"
    manifest = tmp_path / "second" / "dist" / "crew.json"
    second = BUILD.build_package(
        staging, output, manifest, source=source, config=config
    )

    assert first["sha256"] == second["sha256"]
    assert first_zip.read_bytes() == output.read_bytes()


def test_invalid_build_does_not_replace_valid_artifacts(tmp_path: Path) -> None:
    """Keep previously published ZIP and manifest after validation failure."""
    summary, output, manifest = _build(tmp_path)
    original_zip = output.read_bytes()
    original_manifest = manifest.read_bytes()
    staging, source, config = _inputs(tmp_path / "invalid", {"large": b"x" * 100})

    with pytest.raises(ValueError, match="Uncompressed package"):
        BUILD.build_package(
            staging,
            output,
            manifest,
            source=source,
            config=config,
            uncompressed_limit_bytes=int(summary["uncompressed_bytes"]),
        )

    assert output.read_bytes() == original_zip
    assert manifest.read_bytes() == original_manifest


def test_injected_limits_cannot_exceed_production_quotas(tmp_path: Path) -> None:
    """Prevent the Python API from weakening official Lambda limits."""
    staging, source, config = _inputs(tmp_path)
    with pytest.raises(ValueError, match="compressed_limit_bytes"):
        BUILD.build_package(
            staging,
            tmp_path / "crew.zip",
            tmp_path / "crew.json",
            source=source,
            config=config,
            compressed_limit_bytes=BUILD.COMPRESSED_LIMIT_BYTES + 1,
        )
