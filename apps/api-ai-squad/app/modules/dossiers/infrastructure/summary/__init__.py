"""Prompts of the attachment summary (ANX-41), packaged as versioned text files.

``prompts/attachment_summary_{map,reduce}.v1.txt`` are read through :mod:`importlib.resources`
(as the orchestration's ``FilePromptRepository`` does) and handed to the pure
``application.summarize`` service as :class:`SummaryPrompts`, which keeps ``application`` free
of ``infrastructure`` imports.
"""

from importlib.resources import files

from app.modules.dossiers.application.summarize import SummaryPrompts

MAP_PROMPT = "attachment_summary_map.v1.txt"
REDUCE_PROMPT = "attachment_summary_reduce.v1.txt"


def attachment_summary_prompts() -> SummaryPrompts:
    root = files(__name__).joinpath("prompts")
    return SummaryPrompts(
        map_system=root.joinpath(MAP_PROMPT).read_text(encoding="utf-8").strip(),
        reduce_system=root.joinpath(REDUCE_PROMPT).read_text(encoding="utf-8").strip(),
    )
