"""``abrir_dossie``/``abrir_metodo`` dispatch: the legacy ``SpawnTools.dispatch`` rules (LG-13)."""

import json
from pathlib import Path

import pytest

from app.modules.orchestration.application.engine.phases.prompts import (
    SessionPromptConfig,
    build_session_prompt_builder,
)
from app.modules.orchestration.application.engine.phases.toolbox import (
    DOSSIER_TOOL,
    METHOD_TOOL,
    ContentLoader,
    LensToolbox,
    ToolTexts,
    cap_file,
    method_eligible,
)
from app.modules.orchestration.domain.session_plan import Seat, SeatMethod, SeatSlice
from app.shared.domain.errors import ValidationError

GOLDEN = Path(__file__).parents[1] / "prompts_golden" / "tool_messages" / "expected.txt"
ANSWERS: dict[str, str] = json.loads(GOLDEN.read_text(encoding="utf-8"))

CREDITO = "setor-financeiro/credito-pme.md"
SLICE_BODIES = {
    CREDITO: "---\ntitulo: Crédito PME\n---\n# Crédito para PMEs\n\nCarteira PME no SFN: "
    "R$ 1,1 tri em 2026.",
    "setor-financeiro/inadimplencia.md": "# Inadimplência\n\nInadimplência PME acima de 90 "
    "dias: 4,8%.",
    "setor-financeiro/open-finance.md": "# Open Finance\n\n45 milhões de consentimentos ativos.",
}
METHOD_BODIES = {
    "jobs-to-be-done": "1. Liste o progresso que o cliente busca.\n2. Separe o funcional do "
    "emocional.",
    "pre-mortem": "1. Imagine que a ideia falhou em 12 meses.\n2. Liste as causas mais prováveis.",
}
SLICES = (
    SeatSlice(CREDITO, "Números de carteira e risco de PMEs"),
    SeatSlice("setor-financeiro/inadimplencia.md", "Números de carteira e risco de PMEs"),
    SeatSlice("setor-financeiro/open-finance.md", "Regras e adesão ao Open Finance"),
)
METHODS = (
    SeatMethod("jobs-to-be-done", "Entender o trabalho que a PME contrata", ("inquiry",)),
    SeatMethod("pre-mortem", "Antecipar como a ideia falha"),
)


def _seat(
    slices: tuple[SeatSlice, ...] = SLICES, methods: tuple[SeatMethod, ...] = METHODS
) -> Seat:
    return Seat(
        expert_key="especialista-setorial",
        version=1,
        name="Especialista Setorial",
        role_id="especialista-setorial",
        persona="# Especialista",
        dossier_slices=slices,
        methods=methods,
    )


class Loader:
    def __init__(self, bodies: dict[str, str]) -> None:
        self.bodies = bodies
        self.calls: list[str] = []

    async def __call__(self, ref: str) -> str | None:
        self.calls.append(ref)
        return self.bodies.get(ref)


def _toolbox(
    *,
    seat: Seat | None = None,
    config: SessionPromptConfig | None = None,
    slices: ContentLoader | None = None,
    methods: ContentLoader | None = None,
    dossier_limit: int | None = None,
    methods_limit: int | None = None,
) -> LensToolbox:
    builder = build_session_prompt_builder(config or SessionPromptConfig())
    tools = builder.lens_tools(
        seat or _seat(),
        open_slice=slices or Loader(SLICE_BODIES),
        open_method=methods or Loader(METHOD_BODIES),
        dossier_limit=dossier_limit,
        methods_limit=methods_limit,
    )
    assert tools.toolbox is not None
    return tools.toolbox


def _args(key: str, value: str) -> str:
    return json.dumps({key: value})


async def test_dispatch_answers_match_legacy_and_track_inventory() -> None:
    box = _toolbox()

    assert (
        await box.dispatch(DOSSIER_TOOL, _args("arquivo", "outro/x.md"))
        == ANSWERS["dossier_not_in_catalog"]
    )
    assert await box.dispatch(DOSSIER_TOOL, _args("arquivo", CREDITO)) == ANSWERS["dossier_opened"]
    assert (
        await box.dispatch(DOSSIER_TOOL, {"arquivo": "open-finance.md"})
        == ANSWERS["dossier_opened_by_file_name"]
    )
    assert (
        await box.dispatch(DOSSIER_TOOL, _args("arquivo", CREDITO))
        == ANSWERS["dossier_already_open"]
    )
    assert (
        await box.dispatch(METHOD_TOOL, _args("metodo", "swot"))
        == ANSWERS["method_not_in_repertoire"]
    )
    assert (
        await box.dispatch(METHOD_TOOL, _args("metodo", "pre-mortem")) == ANSWERS["method_opened"]
    )
    assert (
        await box.dispatch(METHOD_TOOL, _args("metodo", "pre-mortem"))
        == ANSWERS["method_already_open"]
    )
    assert await box.dispatch("buscar_na_web", "{}") == ANSWERS["unknown_tool"]

    inventory = box.inventory
    assert inventory.opened_slices == [CREDITO, "setor-financeiro/open-finance.md"]
    assert inventory.opened_methods == ["pre-mortem"]
    assert inventory.chars == sum(
        len(ANSWERS[k]) for k in ("dossier_opened", "dossier_opened_by_file_name", "method_opened")
    )
    assert "credito-pme.md" in inventory.citable_refs
    assert CREDITO in inventory.citable_refs


async def test_opening_limit_reached() -> None:
    box = _toolbox(dossier_limit=1, methods_limit=1)
    await box.dispatch(DOSSIER_TOOL, _args("arquivo", CREDITO))
    await box.dispatch(METHOD_TOOL, _args("metodo", "pre-mortem"))

    assert (
        await box.dispatch(DOSSIER_TOOL, _args("arquivo", "inadimplencia.md"))
        == ANSWERS["dossier_limit_reached"]
    )
    assert (
        await box.dispatch(METHOD_TOOL, _args("metodo", "jobs-to-be-done"))
        == ANSWERS["method_limit_reached"]
    )
    assert box.inventory.dropped_slices == ["setor-financeiro/inadimplencia.md"]
    assert box.inventory.dropped_methods == ["jobs-to-be-done"]


async def test_missing_content() -> None:
    seat = _seat(
        slices=(*SLICES[:2], SeatSlice("setor-financeiro/sem-corpo.md", "x")),
        methods=(METHODS[0], SeatMethod("sem-card")),
    )
    box = _toolbox(seat=seat)

    assert (
        await box.dispatch(DOSSIER_TOOL, _args("arquivo", "sem-corpo.md"))
        == ANSWERS["dossier_missing"]
    )
    assert await box.dispatch(METHOD_TOOL, _args("metodo", "sem-card")) == ANSWERS["method_missing"]
    assert box.inventory.missing_slices == ["setor-financeiro/sem-corpo.md"]
    assert box.inventory.missing_methods == ["sem-card"]


async def test_reading_budget_refuses_what_does_not_fit() -> None:
    box = _toolbox(
        config=SessionPromptConfig(dossier_agent_max_chars=10, method_agent_max_chars=10)
    )

    assert (
        await box.dispatch(DOSSIER_TOOL, _args("arquivo", CREDITO))
        == ANSWERS["dossier_over_budget"]
    )
    assert (
        await box.dispatch(METHOD_TOOL, _args("metodo", "pre-mortem"))
        == ANSWERS["method_over_budget"]
    )
    assert box.inventory.dropped_slices == [CREDITO]
    assert box.inventory.opened_slices == []


async def test_budget_is_consumed_across_openings() -> None:
    first = len(ANSWERS["dossier_opened"])
    box = _toolbox(config=SessionPromptConfig(dossier_agent_max_chars=first + 5))

    assert await box.dispatch(DOSSIER_TOOL, _args("arquivo", CREDITO)) == ANSWERS["dossier_opened"]
    refused = await box.dispatch(DOSSIER_TOOL, _args("arquivo", "open-finance.md"))

    assert refused.endswith(
        "não cabe no que resta do seu orçamento de leitura. Escolha uma "
        "slice menor ou siga com o que já abriu."
    )


async def test_per_file_cap_applies_to_the_opened_block() -> None:
    box = _toolbox(config=SessionPromptConfig(dossier_file_max_chars=20))

    opened = await box.dispatch(DOSSIER_TOOL, _args("arquivo", CREDITO))

    assert opened == cap_file(ANSWERS["dossier_opened"], 20)
    assert opened.endswith("\n[…]")


@pytest.mark.parametrize("arguments", ["não é json", "[1, 2]", None, "{}"])
async def test_bad_arguments_count_as_no_argument(arguments: str | None) -> None:
    box = _toolbox()

    answer = await box.dispatch(DOSSIER_TOOL, arguments)

    assert answer == "'' não está no seu catálogo. Abra apenas o que foi listado."


async def test_closed_catalog_never_calls_the_loader() -> None:
    slices = Loader(SLICE_BODIES)
    box = _toolbox(slices=slices)

    await box.dispatch(DOSSIER_TOOL, _args("arquivo", "../../etc/passwd"))

    assert slices.calls == []


async def test_ambiguous_file_name_is_not_resolved() -> None:
    seat = _seat(slices=(SeatSlice("a/x.md"), SeatSlice("b/x.md")), methods=())
    box = _toolbox(seat=seat, slices=Loader({"a/x.md": "A", "b/x.md": "B"}))

    assert await box.dispatch(DOSSIER_TOOL, _args("arquivo", "x.md")) == (
        "'x.md' não está no seu catálogo. Abra apenas o que foi listado."
    )
    assert await box.dispatch(DOSSIER_TOOL, _args("arquivo", "b/x.md")) == "### x.md\nB"


def test_tools_follow_the_catalog() -> None:
    only_methods = _toolbox(seat=_seat(slices=()))
    tools = _toolbox().tools

    assert [t.name for t in tools] == [DOSSIER_TOOL, METHOD_TOOL]
    assert [t.name for t in only_methods.tools] == [METHOD_TOOL]
    enum = tools[0].parameters["properties"]["arquivo"]["enum"]  # type: ignore[call-overload,index]
    assert enum == sorted(s.ref for s in SLICES)


def test_no_material_offers_no_tool() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig())

    tools = builder.lens_tools(
        _seat(slices=(), methods=()), open_slice=Loader({}), open_method=Loader({})
    )

    assert tools.toolbox is None
    assert tools.material.text == ""


def test_method_mode_filter() -> None:
    assert method_eligible(METHODS[0], "")
    assert method_eligible(METHODS[0], "Inquiry")
    assert not method_eligible(METHODS[0], "divergence")
    assert method_eligible(METHODS[1], "divergence")


def test_tool_texts_are_validated() -> None:
    with pytest.raises(ValidationError):
        ToolTexts.from_data({"dossier": {}, "method": {}, "messages": {}})
