"""Build a deterministic AWS Lambda ZIP package and manifest."""

import argparse
import ast
import hashlib
import json
import os
import tempfile
import zipfile
from collections.abc import Iterable
from itertools import pairwise
from pathlib import Path, PurePosixPath

PROJECT_ROOT = Path(__file__).resolve().parents[1]
COMPRESSED_LIMIT_BYTES = 50 * 1024 * 1024
UNCOMPRESSED_LIMIT_BYTES = 250 * 1024 * 1024
HANDLER_PATH = PurePosixPath("services/lambda_handler.py")
HANDLER_NAME = "services.lambda_handler.handler"
RUNTIME = "python3.13"
ZIP_TIMESTAMP = (1980, 1, 1, 0, 0, 0)
FILE_MODE = 0o100644
EXCLUDED_DIRECTORY_NAMES = {
    "__pycache__",
    ".git",
    ".mypy_cache",
    ".pytest_cache",
    ".ruff_cache",
    "tests",
}
EXCLUDED_FILE_SUFFIXES = {".pyc", ".pyo"}


def _resolve_from_project(path: Path) -> Path:
    """Resolve a path relative to the Lambda project root."""
    return path if path.is_absolute() else PROJECT_ROOT / path


def _is_excluded(relative_path: Path) -> bool:
    """Return whether a local-only path must be omitted from the package."""
    return (
        any(
            part in EXCLUDED_DIRECTORY_NAMES
            for part in relative_path.parts
        )
        or relative_path.suffix in EXCLUDED_FILE_SUFFIXES
    )


def _source_files(root: Path, destination: PurePosixPath) -> Iterable[tuple[Path, str]]:
    """Yield regular source files with normalized archive destinations.

    Raises:
        FileNotFoundError: If the source root does not exist.
        ValueError: If the source tree contains a symbolic link or special file.
    """
    if root.is_symlink():
        raise ValueError(f"Symbolic links are not allowed: {root}")
    if not root.is_dir():
        raise FileNotFoundError(f"Package source directory does not exist: {root}")

    for directory, directory_names, file_names in os.walk(root, topdown=True):
        current = Path(directory)
        relative_directory = current.relative_to(root)
        for name in sorted(directory_names):
            path = current / name
            relative_path = relative_directory / name
            if path.is_symlink():
                raise ValueError(f"Symbolic links are not allowed: {path}")
            if not _is_excluded(relative_path) and not path.is_dir():
                raise ValueError(f"Only regular files are allowed: {path}")
        directory_names[:] = [
            name
            for name in sorted(directory_names)
            if not _is_excluded(relative_directory / name)
        ]

        for name in sorted(file_names):
            path = current / name
            relative_path = relative_directory / name
            if path.is_symlink():
                raise ValueError(f"Symbolic links are not allowed: {path}")
            if _is_excluded(relative_path):
                continue
            if not path.is_file():
                raise ValueError(f"Only regular files are allowed: {path}")
            archive_path = destination.joinpath(*relative_path.parts).as_posix()
            yield path, archive_path


def _collect_files(
    staging: Path,
    source: Path,
    config: Path,
) -> list[tuple[Path, str]]:
    """Collect package files in lexical order and reject destination collisions."""
    files = [
        *_source_files(staging, PurePosixPath()),
        *_source_files(source, PurePosixPath()),
        *_source_files(config, PurePosixPath("config")),
    ]
    files.sort(key=lambda item: item[1])
    for previous, current in pairwise(files):
        if previous[1] == current[1]:
            raise ValueError(f"Duplicate archive destination: {current[1]}")
    return files


def _validate_handler(files: list[tuple[Path, str]]) -> None:
    """Require the configured Lambda handler module and function."""
    handler_sources = [path for path, name in files if name == HANDLER_PATH.as_posix()]
    if not handler_sources:
        raise ValueError(f"Required handler is absent: {HANDLER_PATH}")
    module = ast.parse(handler_sources[0].read_text(encoding="utf-8"))
    if not any(
        isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
        and node.name == "handler"
        for node in module.body
    ):
        raise ValueError(f"Required handler function is absent: {HANDLER_NAME}")


def _write_zip(path: Path, files: list[tuple[Path, str]]) -> None:
    """Write files with stable order, timestamps, permissions, and compression."""
    with zipfile.ZipFile(
        path,
        mode="w",
        compression=zipfile.ZIP_DEFLATED,
        compresslevel=9,
        strict_timestamps=True,
    ) as archive:
        for source_path, archive_path in files:
            info = zipfile.ZipInfo(archive_path, ZIP_TIMESTAMP)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3
            info.external_attr = FILE_MODE << 16
            archive.writestr(info, source_path.read_bytes(), compresslevel=9)


def _inspect_zip(path: Path) -> tuple[int, int]:
    """Return the regular-file count and summed uncompressed ZIP size."""
    with zipfile.ZipFile(path, mode="r") as archive:
        entries = archive.infolist()
        if archive.testzip() is not None:
            raise ValueError("Produced ZIP failed its integrity check")
    return len(entries), sum(entry.file_size for entry in entries if not entry.is_dir())


def _validate_limit(name: str, value: int, maximum: int) -> None:
    """Reject invalid test limits and limits above the production quota."""
    if value < 0 or value > maximum:
        raise ValueError(f"{name} must be between 0 and {maximum} bytes")


def build_package(
    staging: Path,
    output: Path,
    manifest: Path,
    *,
    source: Path = Path("src"),
    config: Path = Path("config"),
    compressed_limit_bytes: int = COMPRESSED_LIMIT_BYTES,
    uncompressed_limit_bytes: int = UNCOMPRESSED_LIMIT_BYTES,
) -> dict[str, str | int]:
    """Build, validate, and atomically publish a Lambda package.

    Relative paths are resolved from the Lambda project root, never the current
    working directory. Smaller limits may be injected by tests, but callers
    cannot weaken the production quotas.

    Args:
        staging: Directory containing installed runtime dependencies.
        output: Final ZIP path.
        manifest: Final JSON manifest path.
        source: Application source directory copied to the archive root.
        config: Configuration directory copied under ``config/``.
        compressed_limit_bytes: Maximum accepted final ZIP size.
        uncompressed_limit_bytes: Maximum accepted summed ``ZipInfo.file_size``.

    Returns:
        The validated manifest data.

    Raises:
        FileNotFoundError: If an input directory does not exist.
        ValueError: If package content or limits are invalid.
    """
    _validate_limit(
        "compressed_limit_bytes", compressed_limit_bytes, COMPRESSED_LIMIT_BYTES
    )
    _validate_limit(
        "uncompressed_limit_bytes",
        uncompressed_limit_bytes,
        UNCOMPRESSED_LIMIT_BYTES,
    )
    staging = _resolve_from_project(staging)
    source = _resolve_from_project(source)
    config = _resolve_from_project(config)
    output = _resolve_from_project(output)
    manifest = _resolve_from_project(manifest)
    if output.parent != manifest.parent:
        raise ValueError("ZIP and manifest must use the same output directory")
    files = _collect_files(staging, source, config)
    _validate_handler(files)

    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temporary_directory:
        temporary_root = Path(temporary_directory)
        temporary_zip = temporary_root / output.name
        temporary_manifest = temporary_root / manifest.name
        _write_zip(temporary_zip, files)
        file_count, uncompressed_bytes = _inspect_zip(temporary_zip)
        compressed_bytes = temporary_zip.stat().st_size
        if compressed_bytes > compressed_limit_bytes:
            raise ValueError(
                f"Compressed package is {compressed_bytes} bytes; "
                f"limit is {compressed_limit_bytes} bytes"
            )
        if uncompressed_bytes > uncompressed_limit_bytes:
            raise ValueError(
                f"Uncompressed package is {uncompressed_bytes} bytes; "
                f"limit is {uncompressed_limit_bytes} bytes"
            )

        digest = hashlib.sha256(temporary_zip.read_bytes()).hexdigest()
        summary: dict[str, str | int] = {
            "artifact": output.name,
            "sha256": digest,
            "file_count": file_count,
            "compressed_bytes": compressed_bytes,
            "uncompressed_bytes": uncompressed_bytes,
            "compressed_limit_bytes": compressed_limit_bytes,
            "uncompressed_limit_bytes": uncompressed_limit_bytes,
            "handler": HANDLER_NAME,
            "runtime": RUNTIME,
        }
        temporary_manifest.write_text(
            json.dumps(summary, sort_keys=True, separators=(",", ":")) + "\n",
            encoding="utf-8",
        )
        if hashlib.sha256(temporary_zip.read_bytes()).hexdigest() != digest:
            raise ValueError("Produced ZIP hash changed before publication")
        verified_count, verified_size = _inspect_zip(temporary_zip)
        if (verified_count, verified_size) != (file_count, uncompressed_bytes):
            raise ValueError("Produced ZIP metrics changed before publication")

        os.replace(temporary_zip, output)
        os.replace(temporary_manifest, manifest)
    return summary


def main() -> None:
    """Parse production CLI arguments and print the package manifest as JSON."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--staging", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--source", type=Path, default=Path("src"))
    parser.add_argument("--config", type=Path, default=Path("config"))
    arguments = parser.parse_args()
    summary = build_package(
        arguments.staging,
        arguments.output,
        arguments.manifest,
        source=arguments.source,
        config=arguments.config,
    )
    print(json.dumps(summary, sort_keys=True, separators=(",", ":")))


if __name__ == "__main__":
    main()
