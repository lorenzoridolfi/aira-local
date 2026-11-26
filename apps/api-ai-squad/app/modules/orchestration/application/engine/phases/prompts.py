"""Prompt builders of the ``graph`` session engine (LG-11 to LG-17, LG-21, LG-22; design §6).

``SessionPromptBuilder`` renders, from the domain objects (``SessionPlan``, ``PhaseSpec``,
``Seat``) and the texts the engine already has (challenge, prior, briefing, contributions),
the SAME bytes the legacy v2 engine sent to the LLM (``apps/api-ai-squad/src/v2/engine/
runner.py``, ``toolbox.py``, ``dossier.py``, ``methods.py``). The texts live verbatim in
``prompts/session/*.v1.txt`` and only the placeholders are filled here, with
``string.Template``; the goldens in ``tests/.../prompts_golden`` pin the result.

Every builder returns a :class:`RenderedPrompt`: the text and the ids (``name@vN``) of every
template and data file used, for ``RunStep.prompt_version``.

Decisions applied (``context.md``):

- D-6: the primitives are not on disk, so the phase ``mode`` is ``""`` by default: the
  no-verdict rule always enters, every method passes the mode filter and the tag grounding
  rule applies. ``mode`` stays a parameter for parity with the legacy texts.
- D-9: the lens word cap is ``SPAWN_WORD_CAP`` (``SessionPromptConfig.spawn_word_cap``).
- D-10: no ``fields``/``inject``/``units``: no output contract on the lens, no phase-level
  fields on the record header, no inject policy (opening limits default to the catalog size).
- The engine runs autonomously (no user present), so ``auto`` defaults to ``True``: a gate
  phase without ``tasks.orchestrator_auto`` gets the legacy ``_AUTO_GATE_GUIDANCE``.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from string import Template
from typing import Any

from app.modules.orchestration.application.engine.phases.toolbox import (
    ContentLoader,
    KnowledgeSearch,
    LensToolbox,
    MaterialInventory,
    ToolBudget,
    ToolTexts,
    method_block,
    method_eligible,
    slice_block,
)
from app.modules.orchestration.application.engine.prompt_files import (
    load_session_data,
    session_prompt_repository,
)
from app.modules.orchestration.application.ports.outbound.prompts import PromptRepository
from app.modules.orchestration.domain.session_plan import (
    ConsolidateMode,
    PhaseSpec,
    Seat,
    SeatMethod,
    SeatSlice,
    SessionPlan,
)
from app.modules.orchestration.domain.session_text import (
    DEFAULT_ORCH_CONTEXT_MAX_CHARS,
    DEFAULT_ORCH_SECTION_MAX_CHARS,
    RECORD_HEADING,
    ContributionLike,
    cap,
    compile_record,
    join_contribs,
    strip_declarations,
)
from app.shared.domain.errors import ValidationError

#: Catalog block of the client corpus tool (RAG-05), only when the search is on.
KNOWLEDGE_TOOLS_TEMPLATE = "material_tools_knowledge"

# Legacy defaults (``v2/config.py``).
DEFAULT_DOSSIER_FILE_MAX_CHARS = 45000
DEFAULT_DOSSIER_AGENT_MAX_CHARS = 100000
DEFAULT_METHOD_FILE_MAX_CHARS = 6500
DEFAULT_METHOD_AGENT_MAX_CHARS = 9000

# Phase mode in which the consolidation may decide (legacy ``_no_verdict_rule``).
CONVERGENCE_MODE = "convergence"
DIVERGENCE_MODE = "divergence"

# Round-robin without ``rounds`` (legacy ``_run_round_robin``).
DEFAULT_DEBATE_ROUND = "rodada única"
_ROUND_ROBIN_TASK_KEY = "round-robin"

# Ordinal of the phase-level item in the record header (legacy ``_phase_level_rule(phase, "3")``).
_RECORD_PHASE_LEVEL_ORDINAL = "3"

# Placeholders of an empty prior, per prompt (legacy, verbatim).
_EMPTY_LENS_PRIOR = "(nenhum ainda)"
_EMPTY_ORCHESTRATOR_PRIOR = "(vazio)"
_EMPTY_DEBATE_PRIOR = "(nenhum)"
_EMPTY_DEBATE = "(início do debate)"


@dataclass(frozen=True, slots=True)
class SessionPromptConfig:
    """Caps that shape the prompt texts (design §8; legacy ``v2/config.py`` names)."""

    spawn_word_cap: int = 0
    orch_section_max_chars: int = DEFAULT_ORCH_SECTION_MAX_CHARS
    orch_context_max_chars: int = DEFAULT_ORCH_CONTEXT_MAX_CHARS
    dossier_file_max_chars: int = DEFAULT_DOSSIER_FILE_MAX_CHARS
    dossier_agent_max_chars: int = DEFAULT_DOSSIER_AGENT_MAX_CHARS
    method_file_max_chars: int = DEFAULT_METHOD_FILE_MAX_CHARS
    method_agent_max_chars: int = DEFAULT_METHOD_AGENT_MAX_CHARS

    def __post_init__(self) -> None:
        if self.spawn_word_cap < 0:
            raise ValidationError("spawn_word_cap must be >= 0 (0 = no cap)")
        for name in (
            "orch_section_max_chars",
            "orch_context_max_chars",
            "dossier_file_max_chars",
            "dossier_agent_max_chars",
            "method_file_max_chars",
            "method_agent_max_chars",
        ):
            if getattr(self, name) <= 0:
                raise ValidationError(f"{name} must be > 0")


@dataclass(frozen=True, slots=True)
class RenderedPrompt:
    """A prompt text plus the ids of the templates/data it was rendered from."""

    text: str
    versions: tuple[str, ...] = ()

    @property
    def prompt_version(self) -> str:
        """Value for ``RunStep.prompt_version``."""
        return "+".join(self.versions)


EMPTY_PROMPT = RenderedPrompt(text="")


def merge_versions(*prompts: RenderedPrompt) -> str:
    """``prompt_version`` of a step made of several prompts (system + user), deduplicated."""
    seen: list[str] = []
    for prompt in prompts:
        seen.extend(v for v in prompt.versions if v not in seen)
    return "+".join(seen)


@dataclass(frozen=True, slots=True)
class PromptData:
    """A static JSON data file of the session prompts (``<name>.v<N>.json``)."""

    name: str
    version: int
    data: Mapping[str, Any]

    @property
    def id(self) -> str:
        return f"{self.name}@v{self.version}"


@dataclass(frozen=True, slots=True)
class DebateTurn:
    """One turn of a round-robin debate."""

    round: str
    agent_name: str
    role: str
    text: str


@dataclass(slots=True)
class LensTools:
    """Tool path of a lens (LG-13): the catalog for the user prompt and the toolbox.

    ``toolbox`` is ``None`` when the seat has nothing to open: then no tool is offered and
    ``material`` is empty.
    """

    material: RenderedPrompt
    toolbox: LensToolbox | None


@dataclass(slots=True)
class PreinjectedMaterial:
    """Pre-injection path of a lens (provider without tools): dossier + methods in the prompt."""

    material: RenderedPrompt
    inventory: MaterialInventory = field(default_factory=MaterialInventory)


def with_context(text: str, added_context: str) -> str:
    """``text`` followed by the block of contexts the user added during the session (CTX-16,
    AD-22). Without a block, ``text`` is returned as is, so the prompt stays byte for byte."""
    return f"{text.rstrip()}\n\n{added_context}" if added_context else text


def debate_rounds(phase: PhaseSpec) -> tuple[str, ...]:
    """The rounds of a round-robin phase (legacy default: one round, ``rodada única``)."""
    return phase.rounds or (DEFAULT_DEBATE_ROUND,)


def debate_transcript(turns: Sequence[DebateTurn]) -> str:
    """The accumulated debate, as the legacy builds it (each turn opens with a blank line)."""
    return "".join(f"\n\n### [{t.round}] {t.agent_name} ({t.role})\n{t.text}" for t in turns)


def record_artifact(header: str, contributions: Sequence[ContributionLike]) -> str:
    """The ``consolidate: record`` artifact: orchestrator header + contributions verbatim."""
    return f"{header.strip()}\n\n{RECORD_HEADING}\n\n{compile_record(contributions)}"


class _Render:
    """Renders templates of one prompt and collects their ids, in order of first use."""

    def __init__(self, prompts: PromptRepository) -> None:
        self._prompts = prompts
        self.used: list[str] = []

    def mark(self, version_id: str) -> None:
        if version_id not in self.used:
            self.used.append(version_id)

    def __call__(self, name: str, **values: str) -> str:
        template = self._prompts.get(name)
        self.mark(template.id)
        return Template(template.text).substitute(values)

    def done(self, text: str) -> RenderedPrompt:
        return RenderedPrompt(text=text, versions=tuple(self.used))


@dataclass(frozen=True, slots=True)
class _GenericTasks:
    lens_tasks: Mapping[str, str]
    lens_default: str
    orchestrator_phase_tasks: Mapping[str, str]
    orchestrator_phase_default: str

    @classmethod
    def from_data(cls, data: Mapping[str, Any]) -> "_GenericTasks":
        try:
            return cls(
                lens_tasks={str(k): str(v) for k, v in data["lens_tasks"].items()},
                lens_default=str(data["lens_default"]),
                orchestrator_phase_tasks={
                    str(k): str(v) for k, v in data["orchestrator_phase_tasks"].items()
                },
                orchestrator_phase_default=str(data["orchestrator_phase_default"]),
            )
        except (KeyError, TypeError, AttributeError) as exc:
            raise ValidationError(f"invalid session generic tasks data: {exc}") from exc


def _catalog_lines(items: Sequence[tuple[str, str]]) -> str:
    """Tool catalog lines (legacy ``toolbox._linhas``): items sharing a description are grouped
    on one line, each key in backticks."""
    groups: list[tuple[str, list[str]]] = []
    for key, purpose in items:
        if groups and groups[-1][0] == purpose:
            groups[-1][1].append(key)
        else:
            groups.append((purpose, [key]))
    return "\n".join(
        "- " + ", ".join(f"`{k}`" for k in keys) + (f" — {purpose}" if purpose else "")
        for purpose, keys in groups
    )


def _dossier_lines(slices: Sequence[SeatSlice]) -> str:
    """Pre-injected dossier header lines (legacy ``dossier._header``): grouped, no backticks."""
    groups: list[tuple[str, list[str]]] = []
    for s in slices:
        if groups and groups[-1][0] == s.purpose:
            groups[-1][1].append(s.ref)
        else:
            groups.append((s.purpose, [s.ref]))
    return "\n".join(
        "- " + ", ".join(refs) + (f" — {purpose}" if purpose else "") for purpose, refs in groups
    )


def _method_lines(methods: Sequence[SeatMethod]) -> str:
    """Pre-injected methods header lines (legacy ``methods._header``): one per method."""
    return "\n".join(f"- {m.slug}: {m.purpose}" if m.purpose else f"- {m.slug}" for m in methods)


class SessionPromptBuilder:
    """Every prompt of the ``graph`` engine, rendered from domain objects (no file IO)."""

    def __init__(
        self,
        *,
        prompts: PromptRepository,
        generic_tasks: PromptData,
        tools: PromptData,
        config: SessionPromptConfig,
    ) -> None:
        self._prompts = prompts
        self._generic = _GenericTasks.from_data(generic_tasks.data)
        self._generic_id = generic_tasks.id
        self._tool_texts = ToolTexts.from_data(tools.data)
        self._tools_id = tools.id
        self._config = config

    @property
    def config(self) -> SessionPromptConfig:
        return self._config

    @property
    def tool_texts(self) -> ToolTexts:
        return self._tool_texts

    # ── system prompts (LG-22) ───────────────────────────────────────────────

    def orchestrator_system(self, plan: SessionPlan) -> RenderedPrompt:
        """Legacy ``_ORCH_SYSTEM`` + ``_squad_system_extras`` (context, then posture)."""
        render = _Render(self._prompts)
        text = render("orchestrator_system", title=plan.orchestrator_title, language=plan.language)
        if plan.context:
            text += render("orchestrator_context", context=plan.context)
        if plan.posture:
            text += render("posture", posture_lines=self._posture_lines(plan.posture))
        return render.done(text)

    @staticmethod
    def persona(seat: Seat) -> str:
        """The seat persona without the declaration tables (legacy ``_strip_declarations``)."""
        return strip_declarations(seat.persona)

    def lens_system(
        self, plan: SessionPlan, seat: Seat, *, word_cap: int | None = None, mode: str = ""
    ) -> RenderedPrompt:
        """Legacy ``_agent_system``. ``word_cap=None`` is the configured ``SPAWN_WORD_CAP``
        (the round-robin turn calls it so); ``0`` means no cap (the depth rule instead)."""
        render = _Render(self._prompts)
        context_block = render("lens_context", context=plan.context) if plan.context else ""
        posture_block = (
            render("posture", posture_lines=self._posture_lines(plan.posture))
            if plan.posture
            else ""
        )
        grounding = render("grounding_divergence" if mode == DIVERGENCE_MODE else "grounding_tag")
        limit = self._config.spawn_word_cap if word_cap is None else word_cap
        depth = render("depth_cap", cap=str(limit)) if limit > 0 else render("depth_free")
        text = render(
            "lens_system",
            persona=self.persona(seat),
            context_block=context_block,
            posture_block=posture_block,
            language=plan.language,
            grounding_rule=grounding,
            depth=depth,
        )
        return self._reorder(render, text, first="lens_system@")

    # ── lens (LG-12, LG-13) ──────────────────────────────────────────────────

    def lens_task(self, phase: PhaseSpec, seat: Seat) -> tuple[str, str | None]:
        """``(task, data id)``: authored task of the seat, else the primitive's generic one."""
        authored = phase.task_for(seat)
        if authored:
            return authored, None
        return self.generic_lens_task(phase)

    def generic_lens_task(self, phase: PhaseSpec) -> tuple[str, str]:
        """``(task, data id)``: what a lens of ``phase`` gets without an authored task."""
        generic = self._generic.lens_tasks.get(phase.primitive, self._generic.lens_default)
        return generic, self._generic_id

    def lens_user(
        self,
        *,
        challenge: str,
        phase: PhaseSpec,
        seat: Seat,
        prior: str,
        material: RenderedPrompt = EMPTY_PROMPT,
        added_context: str = "",
    ) -> RenderedPrompt:
        """Legacy ``_uma_lente`` user: challenge, material, prior, task (no output contract,
        D-10). ``material`` comes from :meth:`lens_tools` or :meth:`preinjected_material`.
        ``added_context`` (the user's new context, CTX-16) follows the prior."""
        render = _Render(self._prompts)
        for version in material.versions:
            render.mark(version)
        task, data_id = self.lens_task(phase, seat)
        if data_id:
            render.mark(data_id)
        text = render(
            "lens_user",
            challenge=challenge,
            material=material.text,
            prior=with_context(prior or _EMPTY_LENS_PRIOR, added_context),
            phase_name=phase.name,
            task=task,
        )
        return self._reorder(render, text, first="lens_user@")

    def lens_tools(
        self,
        seat: Seat,
        *,
        open_slice: ContentLoader,
        open_method: ContentLoader,
        mode: str = "",
        dossier_limit: int | None = None,
        methods_limit: int | None = None,
        search_knowledge: KnowledgeSearch | None = None,
        knowledge_searches: int = 0,
    ) -> LensTools:
        """Tool path (legacy ``toolbox.build``): the closed catalog of the seat and its toolbox.

        ``dossier_limit``/``methods_limit`` are the legacy ``inject:`` opening caps:
        ``None`` = the catalog size, ``0`` = the tool is not offered, N = the whole catalog
        with N openings (legacy ``toolbox._arma_metodos``). ``methods_limit`` is the phase's
        authored ``inject_methods`` (MET-12..14).

        ``search_knowledge`` (client corpus, RAG-05): with it and ``knowledge_searches > 0``
        the catalog gains the knowledge block and the toolbox ``buscar_conhecimento``, even
        for a seat with nothing to open. Without it the prompt is exactly the legacy one.
        """
        slices = () if dossier_limit == 0 else seat.dossier_slices
        methods = () if methods_limit == 0 else self._eligible(seat.methods, mode)
        knowledge = (
            search_knowledge
            if search_knowledge is not None
            and knowledge_searches > 0
            and self._tool_texts.knowledge is not None
            else None
        )
        if not slices and not methods and knowledge is None:
            return LensTools(material=EMPTY_PROMPT, toolbox=None)
        render = _Render(self._prompts)
        render.mark(self._tools_id)
        dossier_left = len(slices) if dossier_limit is None else dossier_limit
        method_left = len(methods) if methods_limit is None else methods_limit
        parts: list[str] = []
        if slices:
            parts.append(
                render(
                    "material_tools_dossier",
                    limit=str(dossier_left),
                    lines=_catalog_lines([(s.ref, s.purpose) for s in slices]),
                )
            )
        if methods:
            parts.append(
                render(
                    "material_tools_methods",
                    mode_scope=self._mode_scope(render, mode),
                    limit=str(method_left),
                    lines=_catalog_lines([(m.slug, m.purpose) for m in methods]),
                )
            )
        if knowledge is not None:
            parts.append(render(KNOWLEDGE_TOOLS_TEMPLATE, limit=str(knowledge_searches)))
        catalog = render("material_tools", catalog="\n\n".join(parts))
        toolbox = LensToolbox(
            texts=self._tool_texts,
            slices=slices,
            methods=methods,
            budget=ToolBudget(
                dossier_openings=dossier_left,
                method_openings=method_left,
                dossier_chars=self._config.dossier_agent_max_chars,
                method_chars=self._config.method_agent_max_chars,
                dossier_file_max_chars=self._config.dossier_file_max_chars,
                method_file_max_chars=self._config.method_file_max_chars,
                knowledge_searches=knowledge_searches if knowledge is not None else 0,
            ),
            open_slice=open_slice,
            open_method=open_method,
            search_knowledge=knowledge,
        )
        material = self._reorder(render, f"{catalog}\n", first="material_tools@")
        return LensTools(material=material, toolbox=toolbox)

    async def preinjected_material(
        self,
        seat: Seat,
        *,
        open_slice: ContentLoader,
        open_method: ContentLoader,
        mode: str = "",
        methods_limit: int | None = None,
    ) -> PreinjectedMaterial:
        """Pre-injection path (legacy ``dossier.resolve`` + ``methods.resolve`` in
        ``_material_da_lente``): the dossier block BEFORE the methods block (it is stable per
        seat, which keeps the prompt prefix cacheable), each capped per file and per agent.

        The agent cap is measured on the WHOLE trial text (header + separators + bodies), so
        what goes out never exceeds it; an item that would exceed it is dropped and the next
        one is still tried, as in the legacy. ``methods_limit`` is the phase's authored
        ``inject_methods`` (MET-15): ``None`` = every eligible method, ``0`` = no methods
        block, N = the first N in ``ordinal`` order (legacy ``methods.resolve`` with ``limit``).
        """
        render = _Render(self._prompts)
        inventory = MaterialInventory()
        dossier = await self._preinjected_dossier(
            render, seat.dossier_slices, open_slice, inventory
        )
        eligible = self._eligible(seat.methods, mode)
        cut = eligible if methods_limit is None else eligible[:methods_limit]
        methods = await self._preinjected_methods(render, cut, mode, open_method, inventory)
        text = (f"{dossier}\n\n" if dossier else "") + (f"{methods}\n\n" if methods else "")
        return PreinjectedMaterial(material=render.done(text), inventory=inventory)

    async def _preinjected_dossier(
        self,
        render: _Render,
        slices: Sequence[SeatSlice],
        open_slice: ContentLoader,
        inventory: MaterialInventory,
    ) -> str:
        injected: list[SeatSlice] = []
        blocks: list[str] = []
        template = self._prompts.get("material_dossier")
        for s in slices:
            body = await open_slice(s.ref) or ""
            if not body:
                inventory.missing_slices.append(s.ref)
                continue
            block = slice_block(s.ref, body, file_max_chars=self._config.dossier_file_max_chars)
            trial = Template(template.text).substitute(
                lines=_dossier_lines([*injected, s]), bodies="\n\n".join([*blocks, block])
            )
            if len(trial) > self._config.dossier_agent_max_chars:
                inventory.dropped_slices.append(s.ref)
                continue
            injected.append(s)
            blocks.append(block)
        if not blocks:
            return ""
        text = render(
            "material_dossier", lines=_dossier_lines(injected), bodies="\n\n".join(blocks)
        )
        inventory.opened_slices.extend(s.ref for s in injected)
        inventory.chars += len(text)
        return text

    async def _preinjected_methods(
        self,
        render: _Render,
        methods: Sequence[SeatMethod],
        mode: str,
        open_method: ContentLoader,
        inventory: MaterialInventory,
    ) -> str:
        if not methods:
            return ""
        scope = self._mode_scope(render, mode)
        injected: list[SeatMethod] = []
        blocks: list[str] = []
        template = self._prompts.get("material_methods")
        for m in methods:
            body = await open_method(m.slug) or ""
            if not body:
                inventory.missing_methods.append(m.slug)
                continue
            block = method_block(m.slug, body, file_max_chars=self._config.method_file_max_chars)
            trial = Template(template.text).substitute(
                mode_scope=scope,
                lines=_method_lines([*injected, m]),
                bodies="\n\n".join([*blocks, block]),
            )
            if len(trial) > self._config.method_agent_max_chars:
                inventory.dropped_methods.append(m.slug)
                continue
            injected.append(m)
            blocks.append(block)
        if not blocks:
            return ""
        text = render(
            "material_methods",
            mode_scope=scope,
            lines=_method_lines(injected),
            bodies="\n\n".join(blocks),
        )
        inventory.opened_methods.extend(m.slug for m in injected)
        inventory.chars += len(text)
        return text

    # ── orchestrator phases (LG-11, LG-15, LG-17) ────────────────────────────

    def frame_challenge(
        self, *, phase: PhaseSpec, challenge: str, auto: bool = True, added_context: str = ""
    ) -> RenderedPrompt:
        """``frame-challenge`` (legacy ``_fase_de_orquestrador``); ``added_context`` (CTX-16)
        follows the challenge, the last line of the template."""
        render = _Render(self._prompts)
        guidance = self._phase_guidance(render, phase, auto=auto)
        text = render("frame_challenge", phase_guidance=guidance, challenge=challenge)
        if added_context:
            text = with_context(text, added_context) + "\n"
        return self._reorder(render, text, first="frame_challenge@")

    def synthesis(
        self, *, phase: PhaseSpec, prior: str, auto: bool = True, added_context: str = ""
    ) -> RenderedPrompt:
        """``synthesis``: the decisive readout over the prior (legacy ``_fase_de_orquestrador``)."""
        render = _Render(self._prompts)
        guidance = self._phase_guidance(render, phase, auto=auto)
        text = render(
            "synthesis",
            phase_guidance=guidance,
            prior=with_context(prior or _EMPTY_ORCHESTRATOR_PRIOR, added_context),
        )
        return self._reorder(render, text, first="synthesis@")

    def phase_without_members(
        self, *, phase: PhaseSpec, prior: str, auto: bool = True, added_context: str = ""
    ) -> RenderedPrompt:
        """Orchestrator-only consolidation of a phase with no member (legacy
        ``_consolida_sem_membros``): authored guidance, else the primitive's generic one."""
        render = _Render(self._prompts)
        instruction = self._orchestrator_task(render, phase, auto=auto)
        if not instruction:
            render.mark(self._generic_id)
            instruction = self._generic.orchestrator_phase_tasks.get(
                phase.primitive, self._generic.orchestrator_phase_default
            )
        variant_hint = (
            " " + render("phase_guidance_variant", variant=phase.variant) if phase.variant else ""
        )
        text = render(
            "phase_without_members",
            instruction=instruction,
            variant_hint=variant_hint,
            prior=with_context(prior or _EMPTY_ORCHESTRATOR_PRIOR, added_context),
        )
        return self._reorder(render, text, first="phase_without_members@")

    # ── consolidation (LG-14) ────────────────────────────────────────────────

    def join_contribs(self, contributions: Sequence[ContributionLike]) -> str:
        """Contributions as consolidation input, with the configured caps."""
        return join_contribs(
            contributions,
            section_max_chars=self._config.orch_section_max_chars,
            context_max_chars=self._config.orch_context_max_chars,
        )

    def consolidate(
        self,
        *,
        phase: PhaseSpec,
        contributions: Sequence[ContributionLike],
        challenge: str,
        briefing: str,
        prior: str = "",
        mode: str = "",
        units: bool = False,
        auto: bool = True,
        added_context: str = "",
    ) -> RenderedPrompt:
        """Consolidation prompt of a lens phase (legacy ``_consolidate``).

        ``synthesize`` renders the v2 consolidation; ``record`` renders the header request
        (the artifact is then :func:`record_artifact`). ``none`` has no prompt: the artifact
        is ``compile_record`` and calling this is an error. ``units`` is the legacy
        ``inject.record`` (absent from the v4, D-10): the prior enters as "Unidades da fase
        anterior". ``added_context`` (CTX-16) closes the context section (challenge,
        briefing): a lens phase has no prior of its own.
        """
        if phase.consolidate is ConsolidateMode.NONE:
            raise ValueError(f"phase {phase.key}: consolidate=none has no prompt")
        render = _Render(self._prompts)
        context = self._consolidation_context(
            render, challenge=challenge, briefing=briefing, prior=prior, units=units
        )
        if added_context:
            context += f"{added_context}\n\n"
        guidance = self._phase_guidance(render, phase, auto=auto)
        no_verdict = "" if mode == CONVERGENCE_MODE else render("no_verdict_rule")
        joined = self.join_contribs(contributions)
        if phase.consolidate is ConsolidateMode.RECORD:
            level = render("phase_level_rule", ordinal=_RECORD_PHASE_LEVEL_ORDINAL)
            text = render(
                "consolidate_record",
                context=context,
                phase_name=phase.name,
                phase_guidance=guidance,
                phase_level_rule=level,
                no_verdict_rule=no_verdict,
                joined=joined,
            )
            return self._reorder(render, text, first="consolidate_record@")
        text = render(
            "consolidate_synthesize",
            context=context,
            phase_name=phase.name,
            phase_guidance=guidance,
            no_verdict_rule=no_verdict,
            joined=joined,
        )
        return self._reorder(render, text, first="consolidate_synthesize@")

    def _consolidation_context(
        self, render: _Render, *, challenge: str, briefing: str, prior: str, units: bool
    ) -> str:
        """Common context: challenge, session briefing (capped) and, with ``units``, the
        prior capped at the CONTEXT window (legacy, not the section cap)."""
        context = render("consolidate_context_challenge", challenge=challenge) if challenge else ""
        capped_briefing = cap(briefing, self._config.orch_section_max_chars)
        if capped_briefing:
            context += render("consolidate_context_briefing", briefing=capped_briefing)
        if units and prior.strip():
            context += render(
                "consolidate_context_units",
                units=cap(prior, self._config.orch_context_max_chars),
            )
        return context

    # ── round-robin (LG-16) ──────────────────────────────────────────────────

    def round_robin_turn(
        self,
        *,
        challenge: str,
        phase: PhaseSpec,
        seat: Seat,
        round_name: str,
        prior: str,
        previous_turns: Sequence[DebateTurn],
        added_context: str = "",
    ) -> RenderedPrompt:
        """One debate turn (legacy ``_uma_fala``); its system is :meth:`lens_system` with
        ``word_cap=None`` and no mode."""
        render = _Render(self._prompts)
        task = phase.task_for(seat)
        if not task:
            render.mark(self._generic_id)
            task = self._generic.lens_tasks.get(_ROUND_ROBIN_TASK_KEY, self._generic.lens_default)
        seen = cap(debate_transcript(previous_turns), self._config.orch_context_max_chars)
        text = render(
            "round_robin_turn",
            challenge=challenge,
            prior=with_context(prior or _EMPTY_DEBATE_PRIOR, added_context),
            transcript=seen or _EMPTY_DEBATE,
            round=round_name,
            task=task,
        )
        return self._reorder(render, text, first="round_robin_turn@")

    def round_robin_consolidate(
        self, *, phase: PhaseSpec, turns: Sequence[DebateTurn], added_context: str = ""
    ) -> RenderedPrompt:
        """Consolidation of the debate (legacy ``_run_round_robin``); ``added_context``
        (CTX-16) follows the transcript."""
        render = _Render(self._prompts)
        text = render(
            "round_robin_consolidate",
            phase_name=phase.name,
            transcript=with_context(
                cap(debate_transcript(turns), self._config.orch_context_max_chars), added_context
            ),
        )
        return render.done(text)

    # ── helpers ──────────────────────────────────────────────────────────────

    @staticmethod
    def _posture_lines(posture: Sequence[str]) -> str:
        return "\n".join(f"- {p}" for p in posture)

    @staticmethod
    def _eligible(methods: Sequence[SeatMethod], mode: str) -> tuple[SeatMethod, ...]:
        return tuple(m for m in methods if method_eligible(m, mode))

    @staticmethod
    def _mode_scope(render: _Render, mode: str) -> str:
        return render("mode_scope", mode=mode) if mode else ""

    def _orchestrator_task(self, render: _Render, phase: PhaseSpec, *, auto: bool) -> str | None:
        """Legacy ``_orch_task``: ``orchestrator_auto`` in auto mode, the auto-gate guidance
        for a gate phase without it, else ``tasks.orchestrator``."""
        if phase.needs_auto_gate_guidance(auto=auto):
            return render("auto_gate_guidance")
        return phase.orchestrator_task(auto=auto)

    def _phase_guidance(self, render: _Render, phase: PhaseSpec, *, auto: bool) -> str:
        """Legacy ``_phase_guidance``: orchestrator guidance + variant, with a leading space."""
        parts: list[str] = []
        task = self._orchestrator_task(render, phase, auto=auto)
        if task:
            parts.append(render("phase_guidance_orchestrator", orchestrator_task=task))
        if phase.variant:
            parts.append(render("phase_guidance_variant", variant=phase.variant))
        return " " + " ".join(parts) if parts else ""

    @staticmethod
    def _reorder(render: _Render, text: str, *, first: str) -> RenderedPrompt:
        """The main template id first, then the pieces in order of use."""
        main = [v for v in render.used if v.startswith(first)]
        rest = [v for v in render.used if not v.startswith(first)]
        return RenderedPrompt(text=text, versions=tuple(main + rest))


def build_session_prompt_builder(
    config: SessionPromptConfig, *, prompts: PromptRepository | None = None
) -> SessionPromptBuilder:
    """The builder over the packaged session prompts and data (the composition helper)."""
    generic_version, generic_data = load_session_data("generic_tasks")
    tools_version, tools_data = load_session_data("tools")
    return SessionPromptBuilder(
        prompts=prompts if prompts is not None else session_prompt_repository(),
        generic_tasks=PromptData("generic_tasks", generic_version, generic_data),
        tools=PromptData("tools", tools_version, tools_data),
        config=config,
    )
