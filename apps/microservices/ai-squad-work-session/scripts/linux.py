"""Run repeatable development operations on the authoritative Linux host."""

import argparse
import json
import shlex
import subprocess
from dataclasses import dataclass
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]


@dataclass(frozen=True)
class LinuxConfig:
    """Validated Linux development host configuration.

    Attributes:
        ssh_target: SSH user and host accepted by OpenSSH.
        project_directory: Absolute project directory on the Linux host.
        uv_path: Absolute path to the remote uv executable.
        executable_path: Explicit PATH inherited by remote child processes.
        python_version: Python version selected by uv.
        build_config: Project-relative Lambda build configuration.
        provision_config: Project-relative MiniStack configuration.
        sync_excludes: Project-relative patterns excluded from rsync.
    """

    ssh_target: str
    project_directory: str
    uv_path: str
    executable_path: str
    python_version: str
    build_config: str
    provision_config: str
    sync_excludes: tuple[str, ...]

    @classmethod
    def load(cls, path: Path) -> "LinuxConfig":
        """Load a strict Linux development configuration.

        Args:
            path: JSON configuration path.

        Returns:
            Validated Linux host settings.

        Raises:
            ValueError: If the document shape or any value is invalid.
        """
        payload = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("Linux development configuration must be an object.")
        expected = set(cls.__annotations__)
        if set(payload) != expected:
            raise ValueError(
                "Linux development configuration keys differ: "
                f"expected {sorted(expected)}, received {sorted(payload)}."
            )
        string_fields = expected - {"sync_excludes"}
        for name in string_fields:
            if not isinstance(payload[name], str) or not payload[name].strip():
                raise ValueError(f"Linux setting {name} must be non-empty.")
        if not Path(payload["project_directory"]).is_absolute():
            raise ValueError("project_directory must be absolute.")
        if not Path(payload["uv_path"]).is_absolute():
            raise ValueError("uv_path must be absolute.")
        excludes = payload["sync_excludes"]
        if (
            not isinstance(excludes, list)
            or not excludes
            or any(not isinstance(item, str) or not item for item in excludes)
        ):
            raise ValueError("sync_excludes must be a non-empty string array.")
        return cls(
            **{name: payload[name] for name in string_fields},
            sync_excludes=tuple(excludes),
        )


def run(command: list[str], *, check: bool = True) -> subprocess.CompletedProcess[str]:
    """Execute one visible local command without invoking a shell.

    Args:
        command: Command and arguments.
        check: Whether a nonzero exit must raise immediately.

    Returns:
        Completed subprocess result.
    """
    print("+", subprocess.list2cmdline(command), flush=True)
    return subprocess.run(command, check=check, text=True)


def remote(config: LinuxConfig, command: list[str]) -> None:
    """Execute one argument-safe command through SSH.

    Args:
        config: Linux host configuration.
        command: Remote executable and arguments.
    """
    run(["ssh", config.ssh_target, shlex.join(command)])


def sync(config: LinuxConfig) -> None:
    """Synchronize project sources without deleting remote state.

    Args:
        config: Linux host and exclusion settings.
    """
    remote(config, ["mkdir", "-p", config.project_directory])
    command = ["rsync", "-a"]
    for pattern in config.sync_excludes:
        command.extend(("--exclude", pattern))
    command.extend(
        (
            f"{PROJECT_ROOT}/",
            f"{config.ssh_target}:{config.project_directory}/",
        )
    )
    run(command)


def bootstrap(config: LinuxConfig) -> None:
    """Prepare dependencies, environment file, and MiniStack.

    Args:
        config: Linux development settings.
    """
    environment_path = f"{config.project_directory}/.env"
    result = run(
        ["ssh", config.ssh_target, "test", "-f", environment_path],
        check=False,
    )
    if result.returncode != 0:
        remote(
            config,
            [
                "cp",
                f"{config.project_directory}/.env.example",
                environment_path,
            ],
        )
    remote(
        config,
        [
            config.uv_path,
            "--directory",
            config.project_directory,
            "sync",
            "--frozen",
            "--python",
            config.python_version,
        ],
    )
    remote(
        config,
        [
            "docker",
            "compose",
            "--project-directory",
            config.project_directory,
            "-f",
            f"{config.project_directory}/compose.yaml",
            "up",
            "-d",
            "--wait",
        ],
    )


def uv_python(config: LinuxConfig, arguments: list[str]) -> None:
    """Run a Python command in the remote locked environment.

    Args:
        config: Linux development settings.
        arguments: Arguments following `uv run python`.
    """
    remote(
        config,
        [
            "env",
            f"PATH={config.executable_path}",
            config.uv_path,
            "--directory",
            config.project_directory,
            "run",
            "python",
            *arguments,
        ],
    )


def build(config: LinuxConfig) -> None:
    """Build and validate the Lambda ZIP on Linux.

    Args:
        config: Linux development settings.
    """
    uv_python(
        config,
        [
            "scripts/build_lambda.py",
            "--config",
            config.build_config,
        ],
    )


def provision(config: LinuxConfig) -> None:
    """Provision the current ZIP and MiniStack resources.

    Args:
        config: Linux development settings.
    """
    uv_python(
        config,
        [
            "scripts/provision.py",
            "--build-config",
            config.build_config,
            "--config",
            config.provision_config,
        ],
    )


def test(config: LinuxConfig) -> None:
    """Run the complete Linux test and lint gates.

    Args:
        config: Linux development settings.
    """
    uv_python(config, ["-m", "pytest", "-q"])
    remote(
        config,
        [
            "env",
            f"PATH={config.executable_path}",
            config.uv_path,
            "--directory",
            config.project_directory,
            "run",
            "ruff",
            "check",
            ".",
        ],
    )


def real_llm(config: LinuxConfig) -> None:
    """Run the opt-in Azure tests once inside the Compose test container.

    Args:
        config: Linux development settings.
    """
    remote(
        config,
        [
            "docker",
            "compose",
            "--project-directory",
            config.project_directory,
            "-f",
            f"{config.project_directory}/compose.yaml",
            "--profile",
            "tests",
            "run",
            "--rm",
            "test-runner",
            "-q",
            "-p",
            "no:cacheprovider",
            "-m",
            "real_llm",
            "--run-real-llm",
        ],
    )


def main() -> None:
    """Dispatch one repeatable Linux development operation."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "operation",
        choices=(
            "sync",
            "bootstrap",
            "build",
            "provision",
            "test",
            "real-llm",
            "all",
        ),
    )
    parser.add_argument("--config", type=Path, required=True)
    arguments = parser.parse_args()
    config = LinuxConfig.load(arguments.config)
    if arguments.operation in {"sync", "all"}:
        sync(config)
    if arguments.operation in {"bootstrap", "all"}:
        bootstrap(config)
    if arguments.operation in {"build", "all"}:
        build(config)
    if arguments.operation in {"provision", "all"}:
        provision(config)
    if arguments.operation in {"test", "all"}:
        test(config)
    if arguments.operation == "real-llm":
        real_llm(config)


if __name__ == "__main__":
    main()
