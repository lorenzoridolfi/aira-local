"""``PromptRepository`` over the versioned text files packaged with the engine.

Templates live in ``engine/prompts/<name>.v<N>.txt`` (FONTE §12). ``get(name)`` returns the
highest ``N``; its id ``name@vN`` is stored in each ``RunStep`` for auditing. Files are read
once, at construction, through :mod:`importlib.resources` so they work from a wheel too.

The session engine (``graph``, LG-20) keeps its prompts in ``engine/prompts/session/``: verbatim
ports of the legacy v2 texts (LG-21), where a trailing newline or space can be part of the prompt.
Each of those files is the prompt plus ONE terminal newline, which
:func:`session_prompt_repository` strips. Static data (generic tasks, tool texts) lives next to
them as ``<name>.v<N>.json`` and is read with :func:`load_session_data`.

The deliverable (wave 2) keeps its prompts, with the same conventions, in
``engine/deliverable/prompts/``: :func:`deliverable_prompt_repository` and
:func:`load_deliverable_data`.

The phase convocation (``api-ai-squad-v4-convocacao-da-fase``) keeps its prompts, with the same
conventions, in ``engine/prompts/convene/``: :func:`convene_prompt_repository`. They are NOT
ports of the legacy, so they live out of ``session/``, whose every template has a legacy golden.

The gate question (what a phase that pauses asks the user) keeps its prompt in
``engine/prompts/gate/``: :func:`gate_prompt_repository`. It IS a port, but of the local fork of
the legacy engine, which the golden generator of ``session/`` does not read; its golden lives
next to its own test.

The chat's message classifier (``chat_intent``, spec ``api-ai-squad-v4-pausar-sessao``, AD-12)
keeps its prompts in ``engine/prompts/chat/``: :func:`chat_prompt_repository`. Not a port.
"""

import json
import re
from importlib.resources import files
from importlib.resources.abc import Traversable
from pathlib import Path
from typing import Any

from app.modules.orchestration.application.ports.outbound.prompts import PromptTemplate
from app.shared.domain.errors import NotFoundError

ORCHESTRATOR_SYSTEM_PROMPT = "orchestrator_system"
PARTICIPANT_ENVELOPE_PROMPT = "participant_envelope"

_PACKAGE = "app.modules.orchestration.application.engine.prompts"
_SESSION_DIR = "session"
_CONVENE_DIR = "convene"
_GATE_DIR = "gate"
_CHAT_DIR = "chat"
_DELIVERABLE_PACKAGE = "app.modules.orchestration.application.engine.deliverable"
_DELIVERABLE_DIR = "prompts"
_FILE_NAME = re.compile(r"^(?P<name>[a-z0-9_]+)\.v(?P<version>[1-9][0-9]*)\.txt$")
_DATA_FILE_NAME = re.compile(r"^(?P<name>[a-z0-9_]+)\.v(?P<version>[1-9][0-9]*)\.json$")


class FilePromptRepository:
    def __init__(
        self, root: Traversable | Path | None = None, *, strip_final_newline: bool = False
    ) -> None:
        directory = root if root is not None else files(_PACKAGE)
        latest: dict[str, PromptTemplate] = {}
        for entry in directory.iterdir():
            match = _FILE_NAME.match(entry.name)
            if match is None or not entry.is_file():
                continue
            name, version = match["name"], int(match["version"])
            current = latest.get(name)
            if current is None or version > current.version:
                text = entry.read_text(encoding="utf-8")
                if strip_final_newline and text.endswith("\n"):
                    text = text[:-1]
                latest[name] = PromptTemplate(name=name, version=version, text=text)
        self._templates = latest

    def get(self, name: str) -> PromptTemplate:
        try:
            return self._templates[name]
        except KeyError:
            raise NotFoundError(f"prompt template {name} not found") from None


def session_prompts_root() -> Traversable:
    """Directory of the session engine prompts (``engine/prompts/session``)."""
    return files(_PACKAGE).joinpath(_SESSION_DIR)


def session_prompt_repository(root: Traversable | Path | None = None) -> FilePromptRepository:
    """The session prompts, with the file terminator newline stripped from each template."""
    directory = root if root is not None else session_prompts_root()
    return FilePromptRepository(directory, strip_final_newline=True)


def load_session_data(name: str, root: Traversable | Path | None = None) -> tuple[int, Any]:
    """``(version, parsed JSON)`` of the highest ``<name>.v<N>.json`` among the session prompts."""
    directory = root if root is not None else session_prompts_root()
    return _load_data(name, directory, kind="session")


def convene_prompts_root() -> Traversable:
    """Directory of the phase convocation prompts (``engine/prompts/convene``)."""
    return files(_PACKAGE).joinpath(_CONVENE_DIR)


def convene_prompt_repository(root: Traversable | Path | None = None) -> FilePromptRepository:
    """The convocation prompts, with the file terminator newline stripped from each template."""
    directory = root if root is not None else convene_prompts_root()
    return FilePromptRepository(directory, strip_final_newline=True)


def gate_prompts_root() -> Traversable:
    """Directory of the gate question prompt (``engine/prompts/gate``)."""
    return files(_PACKAGE).joinpath(_GATE_DIR)


def gate_prompt_repository(root: Traversable | Path | None = None) -> FilePromptRepository:
    """The gate question prompt, with the file terminator newline stripped."""
    directory = root if root is not None else gate_prompts_root()
    return FilePromptRepository(directory, strip_final_newline=True)


def chat_prompts_root() -> Traversable:
    """Directory of the chat intent prompts (``engine/prompts/chat``)."""
    return files(_PACKAGE).joinpath(_CHAT_DIR)


def chat_prompt_repository(root: Traversable | Path | None = None) -> FilePromptRepository:
    """The chat intent prompts, with the file terminator newline stripped from each template."""
    directory = root if root is not None else chat_prompts_root()
    return FilePromptRepository(directory, strip_final_newline=True)


def deliverable_prompts_root() -> Traversable:
    """Directory of the deliverable prompts (``engine/deliverable/prompts``)."""
    return files(_DELIVERABLE_PACKAGE).joinpath(_DELIVERABLE_DIR)


def deliverable_prompt_repository(root: Traversable | Path | None = None) -> FilePromptRepository:
    """The deliverable prompts, with the file terminator newline stripped from each template."""
    directory = root if root is not None else deliverable_prompts_root()
    return FilePromptRepository(directory, strip_final_newline=True)


def load_deliverable_data(name: str, root: Traversable | Path | None = None) -> tuple[int, Any]:
    """``(version, parsed JSON)`` of the highest ``<name>.v<N>.json`` among the deliverable
    prompts (section hints, judge data, defect texts)."""
    directory = root if root is not None else deliverable_prompts_root()
    return _load_data(name, directory, kind="deliverable")


def _load_data(name: str, directory: Traversable | Path, *, kind: str) -> tuple[int, Any]:
    best: tuple[int, Traversable | Path] | None = None
    for entry in directory.iterdir():
        match = _DATA_FILE_NAME.match(entry.name)
        if match is None or match["name"] != name or not entry.is_file():
            continue
        version = int(match["version"])
        if best is None or version > best[0]:
            best = (version, entry)
    if best is None:
        raise NotFoundError(f"{kind} data {name} not found")
    return best[0], json.loads(best[1].read_text(encoding="utf-8"))
