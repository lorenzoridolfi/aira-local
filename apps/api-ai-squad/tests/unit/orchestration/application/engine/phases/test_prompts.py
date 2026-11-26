"""``SessionPromptBuilder`` behavior outside the goldens: versions, caps and edge paths."""

from typing import Any

import pytest

from app.modules.orchestration.application.engine.phases.prompts import (
    DEFAULT_DEBATE_ROUND,
    RenderedPrompt,
    SessionPromptConfig,
    build_session_prompt_builder,
    debate_rounds,
    merge_versions,
    record_artifact,
)
from app.modules.orchestration.application.engine.phases.toolbox import ContentLoader
from app.modules.orchestration.domain.session_plan import (
    ConsolidateMode,
    PhaseSpec,
    Seat,
    SeatMethod,
    SeatSlice,
    SessionPlan,
)
from app.modules.orchestration.domain.session_text import RECORD_HEADING, LensContribution
from app.shared.domain.errors import ValidationError

SEAT = Seat(
    expert_key="analista",
    version=1,
    name="Analista",
    role_id="analista",
    persona="# Analista",
    dossier_slices=(SeatSlice("d/a.md", "A"), SeatSlice("d/b.md", "B"), SeatSlice("d/c.md", "C")),
    methods=(SeatMethod("m1", "um"), SeatMethod("m2", "dois", ("convergence",))),
)
PLAN = SessionPlan(
    squad_name="s",
    orchestrator_title="Facilitador",
    language="pt-BR",
    context="Contexto",
    posture=("Postura",),
    phases=(PhaseSpec(key="p1", name="Fase", ordinal=0, primitive="parallel-inquiry"),),
)
CONTRIBS = [LensContribution(agent_name="Analista", role="analista", text="Texto.")]


def _loader(bodies: dict[str, str]) -> ContentLoader:
    async def load(ref: str) -> str | None:
        return bodies.get(ref)

    return load


def test_versions_name_every_template_main_first() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig(spawn_word_cap=200))

    system = builder.lens_system(PLAN, SEAT)
    orchestrator = builder.orchestrator_system(PLAN)

    assert system.versions == (
        "lens_system@v1",
        "lens_context@v1",
        "posture@v1",
        "grounding_tag@v1",
        "depth_cap@v1",
    )
    assert orchestrator.versions == (
        "orchestrator_system@v1",
        "orchestrator_context@v1",
        "posture@v1",
    )
    assert merge_versions(orchestrator, system).startswith(
        "orchestrator_system@v1+orchestrator_context@v1+posture@v1+lens_system@v1"
    )


def test_generic_task_marks_the_data_version() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig())
    phase = PhaseSpec(key="p", name="Fase", ordinal=0, primitive="parallel-inquiry")
    authored = PhaseSpec(
        key="p", name="Fase", ordinal=0, primitive="parallel-inquiry", tasks={"analista": "Faça."}
    )

    generic = builder.lens_user(challenge="D", phase=phase, seat=SEAT, prior="")
    own = builder.lens_user(challenge="D", phase=authored, seat=SEAT, prior="")

    assert generic.versions == ("lens_user@v1", "generic_tasks@v1")
    assert own.versions == ("lens_user@v1",)
    assert own.text.endswith("Sua tarefa nesta fase (Fase): Faça.")
    assert "(nenhum ainda)" in own.text


async def test_preinjection_drops_what_exceeds_the_agent_cap_and_keeps_trying() -> None:
    bodies = {"d/a.md": "a" * 50, "d/b.md": "b" * 500, "d/c.md": "c" * 50}
    builder = build_session_prompt_builder(SessionPromptConfig(dossier_agent_max_chars=400))

    result = await builder.preinjected_material(
        SEAT, open_slice=_loader(bodies), open_method=_loader({})
    )

    assert result.inventory.opened_slices == ["d/a.md", "d/c.md"]
    assert result.inventory.dropped_slices == ["d/b.md"]
    assert "### a.md" in result.material.text
    assert "### c.md" in result.material.text
    assert "d/b.md" not in result.material.text
    assert result.material.versions == ("material_dossier@v1",)
    assert result.material.text.endswith("\n\n")


async def test_preinjection_marks_missing_and_filters_methods_by_mode() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig())

    result = await builder.preinjected_material(
        SEAT,
        open_slice=_loader({}),
        open_method=_loader({"m1": "passo 1", "m2": "passo 2"}),
        mode="divergence",
    )

    assert result.inventory.missing_slices == ["d/a.md", "d/b.md", "d/c.md"]
    assert result.inventory.opened_methods == ["m1"]
    assert result.material.text.startswith(
        "Seu repertório de métodos para o modo desta fase (divergence)."
    )
    assert result.material.versions == ("mode_scope@v1", "material_methods@v1")


async def test_preinjection_without_material_is_empty() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig())

    result = await builder.preinjected_material(
        SEAT, open_slice=_loader({}), open_method=_loader({})
    )

    assert result.material == RenderedPrompt(text="")


def test_tools_catalog_with_limits_and_mode() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig())

    tools = builder.lens_tools(
        SEAT,
        open_slice=_loader({}),
        open_method=_loader({}),
        mode="convergence",
        dossier_limit=0,
        methods_limit=1,
    )

    assert tools.toolbox is not None
    assert [t.name for t in tools.toolbox.tools] == ["abrir_metodo"]
    assert "(até 1 aberturas)" in tools.material.text
    assert "para o modo desta fase (convergence)" in tools.material.text
    assert tools.material.versions[0] == "material_tools@v1"
    assert "tools@v1" in tools.material.versions


def test_consolidate_convergence_has_no_verdict_rule_and_none_has_no_prompt() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig())
    phase = PhaseSpec(key="p", name="Matriz", ordinal=0, primitive="converge-decision-matrix")

    decided = builder.consolidate(
        phase=phase, contributions=CONTRIBS, challenge="D", briefing="", mode="convergence"
    )
    registered = builder.consolidate(phase=phase, contributions=CONTRIBS, challenge="", briefing="")

    assert "REGISTRA, não decide" not in decided.text
    assert "no_verdict_rule@v1" not in decided.versions
    assert "REGISTRA, não decide" in registered.text
    assert registered.text.startswith("Fase: Matriz.")
    none_phase = PhaseSpec(
        key="p", name="F", ordinal=0, primitive="x", consolidate=ConsolidateMode.NONE
    )
    with pytest.raises(ValueError, match="consolidate=none"):
        builder.consolidate(phase=none_phase, contributions=CONTRIBS, challenge="D", briefing="")


def test_consolidate_caps_the_briefing_at_the_section_cap() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig(orch_section_max_chars=10))
    phase = PhaseSpec(key="p", name="F", ordinal=0, primitive="x")

    prompt = builder.consolidate(
        phase=phase, contributions=CONTRIBS, challenge="D", briefing="x" * 50
    )

    assert "x" * 10 + "\n\n[…]\n\n" in prompt.text
    assert "x" * 11 not in prompt.text


def test_auto_gate_guidance_only_in_auto_mode() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig())
    gate = PhaseSpec(
        key="p",
        name="Enq",
        ordinal=0,
        primitive="frame-challenge",
        tasks={"orchestrator": "Pergunte ao usuário."},
        gate="validar",
    )

    auto = builder.frame_challenge(phase=gate, challenge="D")
    present = builder.frame_challenge(phase=gate, challenge="D", auto=False)

    assert "Modo autônomo" in auto.text
    assert "auto_gate_guidance@v1" in auto.versions
    assert "Orientação de condução: Pergunte ao usuário." in present.text


def test_round_robin_turn_without_history() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig())
    phase = PhaseSpec(key="p", name="Debate", ordinal=0, primitive="round-robin")

    turn = builder.round_robin_turn(
        challenge="D", phase=phase, seat=SEAT, round_name="r1", prior="", previous_turns=()
    )

    assert "Debate até agora nesta fase:\n(início do debate)\n\n" in turn.text
    assert turn.versions == ("round_robin_turn@v1", "generic_tasks@v1")
    assert debate_rounds(phase) == (DEFAULT_DEBATE_ROUND,)


def test_record_artifact_keeps_contributions_verbatim() -> None:
    artifact = record_artifact("## Resumo\nCabeçalho.\n", CONTRIBS)

    assert (
        artifact == f"## Resumo\nCabeçalho.\n\n{RECORD_HEADING}\n\n### Analista (analista)\nTexto."
    )


@pytest.mark.parametrize(
    "caps", [{"spawn_word_cap": -1}, {"orch_context_max_chars": 0}, {"method_file_max_chars": -5}]
)
def test_config_is_validated(caps: dict[str, int]) -> None:
    with pytest.raises(ValidationError):
        SessionPromptConfig(**caps)


# --- the authored methods cut of the phase, ``inject_methods`` (MET-12..15) ------------------

THREE_METHODS = Seat(
    expert_key="analista",
    version=1,
    name="Analista",
    role_id="analista",
    persona="# Analista",
    dossier_slices=(SeatSlice("d/a.md", "A"),),
    methods=(SeatMethod("m1", "um"), SeatMethod("m2", "dois"), SeatMethod("m3", "três")),
)
THREE_BODIES = {"m1": "passo 1", "m2": "passo 2", "m3": "passo 3"}


def test_tools_without_limit_offer_the_whole_repertoire_with_the_catalog_text() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig())

    tools = builder.lens_tools(
        THREE_METHODS, open_slice=_loader({}), open_method=_loader({}), methods_limit=None
    )

    assert tools.toolbox is not None
    method_tool = next(t for t in tools.toolbox.tools if t.name == "abrir_metodo")
    parameters: Any = method_tool.parameters
    assert parameters["properties"]["metodo"]["enum"] == ["m1", "m2", "m3"]
    text = tools.material.text
    assert "(até 3 aberturas)" in text
    assert text.index("`m1` — um") < text.index("`m2` — dois") < text.index("`m3` — três")
    assert "material_tools_methods@v1" in tools.material.versions
    assert "`d/a.md` — A" in text


def test_tools_with_zero_limit_offer_no_method_tool() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig())

    tools = builder.lens_tools(
        THREE_METHODS, open_slice=_loader({}), open_method=_loader({}), methods_limit=0
    )

    assert tools.toolbox is not None
    assert [t.name for t in tools.toolbox.tools] == ["abrir_dossie"]
    assert "abrir_metodo" not in tools.material.text
    assert "material_tools_methods@v1" not in tools.material.versions


async def test_tools_with_limit_one_list_the_whole_catalog_and_refuse_the_second_opening() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig())

    tools = builder.lens_tools(
        THREE_METHODS,
        open_slice=_loader({}),
        open_method=_loader(THREE_BODIES),
        methods_limit=1,
    )

    assert tools.toolbox is not None
    assert "(até 1 aberturas)" in tools.material.text
    assert "`m3` — três" in tools.material.text
    first = await tools.toolbox.dispatch("abrir_metodo", {"metodo": "m3"})
    second = await tools.toolbox.dispatch("abrir_metodo", {"metodo": "m1"})
    assert "passo 3" in first
    assert second == builder.tool_texts.message("method_limit_reached")
    assert tools.toolbox.inventory.opened_methods == ["m3"]
    assert tools.toolbox.inventory.dropped_methods == ["m1"]


async def test_preinjection_without_limit_injects_every_method() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig())

    result = await builder.preinjected_material(
        THREE_METHODS,
        open_slice=_loader({}),
        open_method=_loader(THREE_BODIES),
        methods_limit=None,
    )

    assert result.inventory.opened_methods == ["m1", "m2", "m3"]
    assert result.material.versions == ("material_methods@v1",)


async def test_preinjection_with_zero_limit_has_no_methods_block() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig())

    result = await builder.preinjected_material(
        THREE_METHODS,
        open_slice=_loader({"d/a.md": "dossiê"}),
        open_method=_loader(THREE_BODIES),
        methods_limit=0,
    )

    assert result.inventory.opened_methods == []
    assert result.inventory.opened_slices == ["d/a.md"]
    assert result.material.versions == ("material_dossier@v1",)
    assert "passo 1" not in result.material.text


async def test_preinjection_with_limit_one_injects_the_first_by_ordinal() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig())

    result = await builder.preinjected_material(
        THREE_METHODS,
        open_slice=_loader({}),
        open_method=_loader(THREE_BODIES),
        methods_limit=1,
    )

    assert result.inventory.opened_methods == ["m1"]
    assert "- m1: um" in result.material.text
    assert "passo 2" not in result.material.text
    assert "passo 3" not in result.material.text
