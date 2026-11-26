"""Build the complete Linux-compatible AWS Lambda deployment package."""

import argparse
import json
import subprocess
import sys
import tempfile
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Self

from build_package import (
    COMPRESSED_LIMIT_BYTES,
    UNCOMPRESSED_LIMIT_BYTES,
    build_package,
)

from services.catalog import load_catalog

PROJECT_ROOT = Path(__file__).resolve().parents[1]


@dataclass(frozen=True)
class BuildConfig:
    """Represent validated inputs for one Lambda package build.

    Attributes:
        python_version: Lambda Python version used for dependency resolution.
        python_platform: Linux wheel platform accepted by Lambda.
        source_directory: Application source root.
        application_config_directory: Authored Crew configuration root.
        build_directory: Project-local temporary build directory.
        output_zip: Published deployment package path.
        output_manifest: Published package-manifest path.
        compressed_limit_bytes: Maximum ZIP size in bytes.
        uncompressed_limit_bytes: Maximum expanded package size in bytes.
    """

    python_version: str
    python_platform: str
    source_directory: Path
    application_config_directory: Path
    build_directory: Path
    output_zip: Path
    output_manifest: Path
    compressed_limit_bytes: int
    uncompressed_limit_bytes: int

    @classmethod
    def load(cls, path: Path) -> Self:
        """Load a strict JSON build configuration relative to the project root.

        Args:
            path: Project-confined JSON configuration path.

        Returns:
            Validated build configuration.

        Raises:
            ValueError: If keys, values, paths, or limits are invalid.
        """
        config_path = _project_path(path, "config file")
        data = json.loads(config_path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            raise ValueError("Build configuration must be a JSON object")

        expected = {
            "python_version",
            "python_platform",
            "source_directory",
            "application_config_directory",
            "build_directory",
            "output_zip",
            "output_manifest",
            "compressed_limit_bytes",
            "uncompressed_limit_bytes",
        }
        missing = expected - data.keys()
        unknown = data.keys() - expected
        if missing:
            raise ValueError(f"Missing build configuration keys: {sorted(missing)}")
        if unknown:
            raise ValueError(f"Unknown build configuration keys: {sorted(unknown)}")

        string_keys = expected - {
            "compressed_limit_bytes",
            "uncompressed_limit_bytes",
        }
        values: dict[str, str] = {}
        for key in string_keys:
            value = data[key]
            if not isinstance(value, str) or not value.strip():
                raise ValueError(f"Build configuration key {key!r} must be a string")
            values[key] = value.strip()

        return cls(
            python_version=values["python_version"],
            python_platform=values["python_platform"],
            source_directory=_project_path(
                Path(values["source_directory"]), "source directory"
            ),
            application_config_directory=_project_path(
                Path(values["application_config_directory"]),
                "application config directory",
            ),
            build_directory=_project_path(
                Path(values["build_directory"]), "build directory"
            ),
            output_zip=_project_path(Path(values["output_zip"]), "output ZIP"),
            output_manifest=_project_path(
                Path(values["output_manifest"]), "output manifest"
            ),
            compressed_limit_bytes=_positive_int(
                data["compressed_limit_bytes"],
                "compressed_limit_bytes",
                COMPRESSED_LIMIT_BYTES,
            ),
            uncompressed_limit_bytes=_positive_int(
                data["uncompressed_limit_bytes"],
                "uncompressed_limit_bytes",
                UNCOMPRESSED_LIMIT_BYTES,
            ),
        )


def _project_path(path: Path, name: str) -> Path:
    """Resolve and require a path confined to the standalone project root."""
    resolved = (
        (PROJECT_ROOT / path).resolve() if not path.is_absolute() else path.resolve()
    )
    if not resolved.is_relative_to(PROJECT_ROOT):
        raise ValueError(f"{name} must remain inside the project root: {path}")
    return resolved


def _positive_int(value: object, name: str, maximum: int) -> int:
    """Return a strict positive integer no larger than the AWS quota."""
    if not isinstance(value, int) or isinstance(value, bool) or value < 1:
        raise ValueError(f"Build configuration key {name!r} must be a positive integer")
    if value > maximum:
        raise ValueError(
            f"Build configuration key {name!r} cannot exceed {maximum} bytes"
        )
    return value


def run(command: list[str]) -> None:
    """Run one build command from the standalone project root.

    Args:
        command: Executable and argument vector.

    Raises:
        subprocess.CalledProcessError: If the command exits unsuccessfully.
    """
    subprocess.run(command, cwd=PROJECT_ROOT, check=True)


def build(config: BuildConfig) -> dict[str, str | int]:
    """Install locked Linux dependencies and publish a validated ZIP.

    Args:
        config: Validated package-build settings.

    Returns:
        Package manifest fields.

    Raises:
        FileNotFoundError: If a required source or configuration directory is absent.
        ValueError: If authored configuration or package limits are invalid.
        subprocess.CalledProcessError: If dependency installation or validation fails.
    """
    if not config.source_directory.is_dir():
        raise FileNotFoundError(
            f"Source directory does not exist: {config.source_directory}"
        )
    if not config.application_config_directory.is_dir():
        raise FileNotFoundError(
            "Application config directory does not exist: "
            f"{config.application_config_directory}"
        )
    validate_application_config(config.application_config_directory)

    config.build_directory.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(
        dir=config.build_directory
    ) as temporary_directory:
        temporary_root = Path(temporary_directory)
        requirements = temporary_root / "requirements.txt"
        staging = temporary_root / "staging"
        staging.mkdir()
        run(
            [
                "uv",
                "export",
                "--frozen",
                "--no-dev",
                "--no-emit-project",
                "--output-file",
                str(requirements),
            ]
        )
        run(
            [
                "uv",
                "pip",
                "install",
                "--target",
                str(staging),
                "--requirements",
                str(requirements),
                "--python-version",
                config.python_version,
                "--python-platform",
                config.python_platform,
                "--only-binary",
                ":all:",
            ]
        )
        summary = build_package(
            staging,
            config.output_zip,
            config.output_manifest,
            source=config.source_directory,
            config=config.application_config_directory,
            compressed_limit_bytes=config.compressed_limit_bytes,
            uncompressed_limit_bytes=config.uncompressed_limit_bytes,
        )
    verify_isolated_package(config.output_zip)
    return summary


def validate_application_config(config_directory: Path) -> None:
    """Load every packaged squad and all resources it references.

    Args:
        config_directory: Application configuration root copied into the ZIP.

    Raises:
        FileNotFoundError: If no squad definitions exist or a resource is absent.
        ValueError: If any packaged catalog contract is invalid.
    """
    squad_files = sorted(config_directory.glob("squads/*/squad.json"))
    if not squad_files:
        raise FileNotFoundError("Application config contains no squad definitions.")
    root = config_directory.parent
    for squad_file in squad_files:
        load_catalog(squad_file.parent.name, root=root)


def verify_isolated_package(package: Path) -> None:
    """Import the handler and native dependencies using only ZIP contents.

    Args:
        package: Built Lambda ZIP path.

    Raises:
        subprocess.CalledProcessError: If isolated startup or catalog loading fails.
    """
    with tempfile.TemporaryDirectory(dir=package.parent) as temporary_directory:
        extraction_root = Path(temporary_directory)
        with zipfile.ZipFile(package) as archive:
            archive.extractall(extraction_root)
        command = (
            "import sys; from pathlib import Path; "
            f"sys.path.insert(0, {str(extraction_root)!r}); "
            "from services.lambda_handler import handler; "
            "import cryptography, psycopg, tiktoken; "
            "from services.catalog import load_catalog; "
            "load_catalog('technical-incident-triage', "
            f"root=Path({str(extraction_root)!r}))"
        )
        subprocess.run(
            [sys.executable, "-I", "-c", command],
            cwd=extraction_root,
            check=True,
        )


def main() -> None:
    """Load build parameters and print the resulting package manifest."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True)
    arguments = parser.parse_args()
    summary = build(BuildConfig.load(arguments.config))
    print(json.dumps(summary, sort_keys=True, separators=(",", ":")))


if __name__ == "__main__":
    main()
