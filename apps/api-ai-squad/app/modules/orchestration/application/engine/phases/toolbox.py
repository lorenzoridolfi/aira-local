"""Lens material tools: ``abrir_dossie`` / ``abrir_metodo`` (LG-13) and, with the client
corpus on, ``buscar_conhecimento`` (RAG-05, spec ``api-ai-squad-v4-rag-do-cliente``).

Port of the legacy ``apps/api-ai-squad/src/v2/engine/toolbox.py`` (``SpawnTools``): the lens
gets a CLOSED catalog (only what the admin wrote for its seat) and opens what the task needs,
one call per item. The caps become an opening BUDGET, never a silent cut: whatever does not fit
comes back as an explicit refusal the model can read.

The texts (tool descriptions and dispatch answers) are verbatim in ``prompts/session/
tools.v1.json``. Loading the content is not done here: the toolbox receives async loaders
(T5's ``SessionMaterial``) with the contract ``async (ref) -> str | None``, where ``None`` (or
an empty body) means "missing"; a loader exception is an infrastructure error and propagates
to the caller (the phase service decides the fail-soft of the lens).

``buscar_conhecimento`` is the one open-ended tool: the model only writes the QUERY; whose
corpus is searched (the run's tenant), which shared dossiers count and how many passages come
back are fixed by the caller's :data:`KnowledgeSearch`. What comes back is framed as reference
data to cite, never as instructions (RAG-12). A search failure is answered as text, as every
other refusal, so a provider hiccup does not kill the lens.
"""

import json
import logging
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass, field
from string import Template
from typing import Any

from app.modules.orchestration.application.ports.outbound.knowledge import SpacedPassages
from app.modules.orchestration.application.ports.outbound.llm import LlmTool
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.session_plan import SeatMethod, SeatSlice
from app.shared.domain.errors import ValidationError

logger = logging.getLogger(__name__)

type ContentLoader = Callable[[str], Awaitable[str | None]]
"""``async (ref) -> body | None``: a slice ref (``'<dossier>/<file>'``) or a method slug."""

type KnowledgeSearch = Callable[[str], Awaitable[SpacedPassages]]
"""``async (query) -> passages`` of the run's client corpus in its two spaces, the session's
attachments and the squad's dossiers (scope and top-K of each fixed by the caller, D-11)."""

DOSSIER_TOOL = "abrir_dossie"
METHOD_TOOL = "abrir_metodo"
KNOWLEDGE_TOOL = "buscar_conhecimento"

# Dispatch answers, keys of ``tools.v1.json["messages"]``.
_MESSAGE_KEYS = frozenset(
    {
        "dossier_not_in_catalog",
        "dossier_already_open",
        "dossier_limit_reached",
        "dossier_missing",
        "dossier_over_budget",
        "method_not_in_repertoire",
        "method_already_open",
        "method_limit_reached",
        "method_missing",
        "method_over_budget",
        "unknown_tool",
    }
)
# Only required when ``tools.v1.json`` declares the ``knowledge`` tool.
_KNOWLEDGE_MESSAGE_KEYS = frozenset(
    {
        "knowledge_header",
        "knowledge_query_empty",
        "knowledge_limit_reached",
        "knowledge_no_results",
        "knowledge_unavailable",
    }
)

# Label of each space in the source heading of a passage (ANX-44): attachments first.
_ATTACHMENT_LABEL = "anexo"
_DOSSIER_LABEL = "dossiê"

# Legacy per-file cut (``dossier._cap`` / ``methods._cap``): ONE blank line before the mark,
# unlike the prior cap of ``session_text.cap``.
_FILE_CUT_MARK = "\n[…]"


def cap_file(text: str, max_chars: int) -> str:
    """Per-file cap of a material block (legacy ``dossier._cap``/``methods._cap``)."""
    if len(text) <= max_chars:
        return text
    return text[:max_chars].rstrip() + _FILE_CUT_MARK


def slice_file_name(ref: str) -> str:
    """The file part of a slice ref (legacy ``SliceRef.arquivo`` / ``os.path.basename``)."""
    return ref.rsplit("/", 1)[-1]


def slice_block(ref: str, body: str, *, file_max_chars: int) -> str:
    """What the model reads for one slice (legacy ``dossier.read_slice``)."""
    return cap_file(f"### {slice_file_name(ref)}\n{body}", file_max_chars)


def method_block(slug: str, body: str, *, file_max_chars: int) -> str:
    """What the model reads for one method card (legacy ``methods.read_card``)."""
    return cap_file(f"### {slug}\n{body}", file_max_chars)


def method_eligible(method: SeatMethod, mode: str) -> bool:
    """Legacy ``MethodRef.eligible``: no declared modes or no phase mode = always eligible."""
    if not method.modes or not mode:
        return True
    return mode.strip().lower() in {m.strip().lower() for m in method.modes}


@dataclass(frozen=True, slots=True)
class ToolSpec:
    """One function-tool text set (``tools.v1.json["dossier"|"method"]``)."""

    name: str
    description: str
    param: str
    param_description: str

    def free_text_definition(self) -> LlmTool:
        """A strict function with ONE free string parameter (the knowledge query)."""
        parameters: JsonObject = {
            "type": "object",
            "properties": {
                self.param: {"type": "string", "description": self.param_description},
            },
            "required": [self.param],
            "additionalProperties": False,
        }
        return LlmTool(name=self.name, description=self.description, parameters=parameters)

    def definition(self, values: Sequence[str]) -> LlmTool:
        """The strict function definition, with a closed ``enum`` of the catalog.

        The ``enum`` is deliberate (legacy ``_tool``): without it the model invents file
        names, and a failed opening is a wasted tool round.
        """
        parameters: JsonObject = {
            "type": "object",
            "properties": {
                self.param: {
                    "type": "string",
                    "enum": list(values),
                    "description": self.param_description,
                },
            },
            "required": [self.param],
            "additionalProperties": False,
        }
        return LlmTool(name=self.name, description=self.description, parameters=parameters)


@dataclass(frozen=True, slots=True)
class ToolTexts:
    """``tools.v1.json``, validated."""

    dossier: ToolSpec
    method: ToolSpec
    messages: Mapping[str, str]
    knowledge: ToolSpec | None = None

    @classmethod
    def from_data(cls, data: Mapping[str, Any]) -> "ToolTexts":
        try:
            dossier = ToolSpec(**{k: str(v) for k, v in data["dossier"].items()})
            method = ToolSpec(**{k: str(v) for k, v in data["method"].items()})
            knowledge = (
                ToolSpec(**{k: str(v) for k, v in data["knowledge"].items()})
                if "knowledge" in data
                else None
            )
            messages = {str(k): str(v) for k, v in data["messages"].items()}
        except (KeyError, TypeError, AttributeError) as exc:
            raise ValidationError(f"invalid session tools data: {exc}") from exc
        required = _MESSAGE_KEYS | (_KNOWLEDGE_MESSAGE_KEYS if knowledge else frozenset())
        missing = required - set(messages)
        if missing:
            raise ValidationError(f"session tools data lacks messages: {sorted(missing)}")
        if dossier.name != DOSSIER_TOOL or method.name != METHOD_TOOL:
            raise ValidationError("session tools data renamed a tool")
        if knowledge is not None and knowledge.name != KNOWLEDGE_TOOL:
            raise ValidationError("session tools data renamed a tool")
        return cls(dossier=dossier, method=method, messages=messages, knowledge=knowledge)

    def message(self, message_key: str, /, **values: str) -> str:
        return Template(self.messages[message_key]).substitute(values)


@dataclass(slots=True)
class MaterialInventory:
    """What a lens REALLY received and what stayed out, and why (legacy ``DossierInjection``
    / ``MethodInjection``): the same shape for the tool path and the pre-injection."""

    opened_slices: list[str] = field(default_factory=list)
    opened_methods: list[str] = field(default_factory=list)
    missing_slices: list[str] = field(default_factory=list)
    missing_methods: list[str] = field(default_factory=list)
    dropped_slices: list[str] = field(default_factory=list)
    dropped_methods: list[str] = field(default_factory=list)
    knowledge_queries: int = 0
    knowledge_sources: list[str] = field(default_factory=list)
    """Titles of the client-corpus documents the lens received (RAG-05), in order."""
    chars: int = 0

    @property
    def citable_refs(self) -> frozenset[str]:
        """Citable keys of the opened slices: ``'dossier/file.md'`` AND ``'file.md'``."""
        out: set[str] = set()
        for ref in self.opened_slices:
            out.add(ref)
            out.add(slice_file_name(ref))
        return frozenset(out)


def lens_citations(inventory: MaterialInventory) -> tuple[str, ...]:
    """What the LENS step persists in ``citations`` (IN-02): the citable refs of the slices
    the lens really received, sorted for a stable row. Empty when it got no material."""
    return tuple(sorted(inventory.citable_refs))


@dataclass(frozen=True, slots=True)
class ToolBudget:
    """Opening budget of ONE lens call: how many openings and how many characters."""

    dossier_openings: int
    method_openings: int
    dossier_chars: int
    method_chars: int
    dossier_file_max_chars: int
    method_file_max_chars: int
    knowledge_searches: int = 0
    """How many ``buscar_conhecimento`` calls one lens may make (0 = not offered)."""


def _slice_index(slices: Sequence[SeatSlice]) -> dict[str, SeatSlice]:
    """Resolution index of the dispatch (legacy ``_chaves_das_slices``): the full ref and,
    when unambiguous, the bare file name (the model tends to drop the folder)."""
    by_ref: dict[str, SeatSlice] = {s.ref: s for s in slices}
    by_file: dict[str, list[SeatSlice]] = {}
    for s in slices:
        by_file.setdefault(slice_file_name(s.ref), []).append(s)
    for file_name, refs in by_file.items():
        if len(refs) == 1:
            by_ref.setdefault(file_name, refs[0])
    return by_ref


class LensToolbox:
    """The tools of ONE lens call plus the inventory of what it opened.

    One instance per lens call, never shared: the consumed budget and the openings are the
    state of that call. :meth:`dispatch` never raises on a model mistake (unknown tool, bad
    arguments, closed catalog, budget): the model handles a textual refusal better than an
    exception that kills the tool loop.
    """

    def __init__(
        self,
        *,
        texts: ToolTexts,
        slices: Sequence[SeatSlice],
        methods: Sequence[SeatMethod],
        budget: ToolBudget,
        open_slice: ContentLoader,
        open_method: ContentLoader,
        search_knowledge: KnowledgeSearch | None = None,
    ) -> None:
        self._texts = texts
        self._slices = _slice_index(slices)
        self._methods = {m.slug: m for m in methods}
        self._slice_refs = sorted({s.ref for s in slices})
        self._open_slice = open_slice
        self._open_method = open_method
        self._dossier_left = budget.dossier_openings
        self._method_left = budget.method_openings
        self._dossier_chars = budget.dossier_chars
        self._method_chars = budget.method_chars
        self._dossier_file_max = budget.dossier_file_max_chars
        self._method_file_max = budget.method_file_max_chars
        self._search_knowledge = (
            search_knowledge
            if texts.knowledge is not None and budget.knowledge_searches > 0
            else None
        )
        self._knowledge_left = budget.knowledge_searches
        self.inventory = MaterialInventory()

    @property
    def searches_knowledge(self) -> bool:
        return self._search_knowledge is not None

    @property
    def has_catalog(self) -> bool:
        """Something to OPEN (dossier or method). Only then is the first round forced: the
        knowledge search alone stays the model's choice, so a lens with no material does
        not pay one more model round for it."""
        return bool(self._slice_refs or self._methods)

    @property
    def tools(self) -> tuple[LlmTool, ...]:
        """Definitions offered to the model: dossier first, then methods, each only when its
        catalog is not empty. The enum holds the FULL refs, once each."""
        out: list[LlmTool] = []
        if self._slice_refs:
            out.append(self._texts.dossier.definition(self._slice_refs))
        if self._methods:
            out.append(self._texts.method.definition(sorted(self._methods)))
        if self._search_knowledge is not None and self._texts.knowledge is not None:
            out.append(self._texts.knowledge.free_text_definition())
        return tuple(out)

    async def dispatch(self, name: str, arguments: Mapping[str, Any] | str | None) -> str:
        """Run one tool call and return the text the model reads back."""
        args = _parse_arguments(arguments)
        if name == DOSSIER_TOOL:
            key = self._texts.dossier.param
            return await self._open_dossier(str(args.get(key) or "").strip())
        if name == METHOD_TOOL:
            key = self._texts.method.param
            return await self._open_method_card(str(args.get(key) or "").strip())
        if name == KNOWLEDGE_TOOL and self._texts.knowledge is not None:
            key = self._texts.knowledge.param
            return await self._search(str(args.get(key) or "").strip())
        return self._texts.message("unknown_tool", name=name)

    async def _search(self, query: str) -> str:
        if self._search_knowledge is None:
            return self._texts.message("unknown_tool", name=KNOWLEDGE_TOOL)
        if not query:
            return self._texts.message("knowledge_query_empty")
        if self._knowledge_left <= 0:
            return self._texts.message("knowledge_limit_reached")
        self._knowledge_left -= 1
        self.inventory.knowledge_queries += 1
        try:
            found = await self._search_knowledge(query)
        except Exception as exc:  # provider or database: the lens goes on without it
            logger.warning("knowledge_search_failed", extra={"error_type": type(exc).__name__})
            return self._texts.message("knowledge_unavailable")
        if not found.attachments and not found.dossiers:
            return self._texts.message("knowledge_no_results", query=query)
        # One answer, one char budget: the attachments section first, then the dossiers one,
        # each labelled so the model never mixes the session's files with the squad's corpus.
        budget = self._dossier_file_max
        blocks: list[str] = []
        for label, passages in (
            (_ATTACHMENT_LABEL, found.attachments),
            (_DOSSIER_LABEL, found.dossiers),
        ):
            for passage in passages:
                heading = f"### [fonte: {label} · {passage.title}]"
                block = cap_file(f"{heading}\n{passage.content}", budget)
                if len(block) > budget:
                    break
                budget -= len(block)
                blocks.append(block)
                if passage.title not in self.inventory.knowledge_sources:
                    self.inventory.knowledge_sources.append(passage.title)
        text = "\n\n".join([self._texts.message("knowledge_header"), *blocks])
        self.inventory.chars += len(text)
        return text

    async def _open_dossier(self, key: str) -> str:
        found = self._slices.get(key) or self._slices.get(slice_file_name(key))
        if found is None:
            return self._texts.message("dossier_not_in_catalog", key=key)
        ref = found.ref
        if ref in self.inventory.opened_slices:
            return self._texts.message("dossier_already_open", ref=ref)
        if self._dossier_left <= 0:
            self.inventory.dropped_slices.append(ref)
            return self._texts.message("dossier_limit_reached")
        body = await self._open_slice(ref) or ""
        if not body:
            self.inventory.missing_slices.append(ref)
            return self._texts.message("dossier_missing", ref=ref)
        block = slice_block(ref, body, file_max_chars=self._dossier_file_max)
        if len(block) > self._dossier_chars:
            self.inventory.dropped_slices.append(ref)
            return self._texts.message("dossier_over_budget", ref=ref)
        self._dossier_chars -= len(block)
        self._dossier_left -= 1
        self.inventory.opened_slices.append(ref)
        self.inventory.chars += len(block)
        return block

    async def _open_method_card(self, slug: str) -> str:
        found = self._methods.get(slug)
        if found is None:
            return self._texts.message("method_not_in_repertoire", slug=slug)
        slug = found.slug
        if slug in self.inventory.opened_methods:
            return self._texts.message("method_already_open", slug=slug)
        if self._method_left <= 0:
            self.inventory.dropped_methods.append(slug)
            return self._texts.message("method_limit_reached")
        body = await self._open_method(slug) or ""
        if not body:
            self.inventory.missing_methods.append(slug)
            return self._texts.message("method_missing", slug=slug)
        block = method_block(slug, body, file_max_chars=self._method_file_max)
        if len(block) > self._method_chars:
            self.inventory.dropped_methods.append(slug)
            return self._texts.message("method_over_budget", slug=slug)
        self._method_chars -= len(block)
        self._method_left -= 1
        self.inventory.opened_methods.append(slug)
        self.inventory.chars += len(block)
        return block


def _parse_arguments(arguments: Mapping[str, Any] | str | None) -> Mapping[str, Any]:
    """Legacy leniency: unparsable or non-object arguments count as no argument."""
    if arguments is None or isinstance(arguments, Mapping):
        return arguments or {}
    try:
        parsed = json.loads(arguments or "{}")
    except (TypeError, ValueError):
        return {}
    return parsed if isinstance(parsed, dict) else {}
