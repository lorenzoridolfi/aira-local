"""The deterministic fake drives real ContextBuilder output to valid decisions."""

from dataclasses import replace

from app.modules.orchestration.application.engine.context_builder import ContextBuilder
from app.modules.orchestration.application.engine.phases.convene_prompts import (
    build_convene_prompt_builder,
)
from app.modules.orchestration.application.engine.phases.prompts import (
    SessionPromptConfig,
    build_session_prompt_builder,
)
from app.modules.orchestration.application.engine.prompt_files import FilePromptRepository
from app.modules.orchestration.application.engine.schemas import (
    ORCHESTRATOR_DECISION_FORMAT,
    parse_decision,
    parse_participant_output,
    participant_output_format,
)
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmMessage,
    LlmRequest,
    LlmResponseFormat,
    MessageRole,
)
from app.modules.orchestration.domain.convocation import (
    CONVENE_SCHEMA,
    CONVENE_SCHEMA_NAME,
    Candidate,
    CandidateMethod,
    validate_convocation,
)
from app.modules.orchestration.domain.decision import DecisionAction
from app.modules.orchestration.domain.gate_question import (
    GATE_QUESTION_SCHEMA,
    GATE_QUESTION_SCHEMA_NAME,
    parse_gate_question,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.services.decision_validator import DecisionValidator
from app.modules.orchestration.domain.step import RunStep
from app.modules.orchestration.domain.triage_suggestion import TriageCandidate, user_prompt
from app.modules.orchestration.domain.workflow import Workflow
from app.modules.orchestration.infrastructure.llm.fake_gateway import (
    DeterministicFakeLlmGateway,
    minimal_instance,
)
from tests.unit.orchestration.application.engine.helpers import (
    delegate,
    make_method,
    make_participant,
    make_run,
    make_workflow,
    orchestration_step,
    task_step,
)
from tests.unit.orchestration.application.engine.phases.phase_harness import (
    ANALISTA,
    PESQUISADORA,
    phase,
    plan,
)

PARTICIPANTS = (
    make_participant("analista", make_method("swot")),
    make_participant("estrategista", make_method("plano")),
)


def _orchestrator_request(
    steps: list[RunStep], *, delegations_used: int, workflow: Workflow | None = None
) -> LlmRequest:
    built = ContextBuilder(FilePromptRepository(), history_max_chars=10_000).build_orchestrator(
        run=make_run(),
        workflow=workflow or make_workflow(),
        participants=PARTICIPANTS,
        dossiers=[],
        steps=steps,
        human_requests=[],
        delegations_used=delegations_used,
    )
    return LlmRequest(
        call_role=LlmCallRole.ORCHESTRATOR,
        messages=built.messages,
        response_format=ORCHESTRATOR_DECISION_FORMAT,
    )


async def test_first_turn_delegates_to_the_first_allowed_method() -> None:
    result = await DeterministicFakeLlmGateway().complete(
        _orchestrator_request([], delegations_used=0)
    )
    assert result.output is not None
    decision = parse_decision(result.output)

    assert decision.action is DecisionAction.DELEGATE
    assert (decision.participant_key, decision.method_key) == ("analista", "swot")
    DecisionValidator().validate(
        decision,
        step=make_workflow().steps[0],
        run_dossier_ids=(1, 2),
        delegations_used=0,
    )


async def test_after_delegating_in_the_step_it_advances() -> None:
    steps = [orchestration_step(1, delegate(), "delegou"), task_step(2, "feito")]
    result = await DeterministicFakeLlmGateway().complete(
        _orchestrator_request(steps, delegations_used=1)
    )
    assert result.output is not None
    assert parse_decision(result.output).action is DecisionAction.ADVANCE_STEP


async def test_a_step_named_differently_from_its_key_still_advances_after_delegating() -> None:
    # The header shows "<name> [<key>]" while the history refers to the key (squad_phase
    # name vs phase_id); reading the name made the fake delegate forever (loop_detected).
    base = make_workflow()
    workflow = replace(
        base, steps=(replace(base.steps[0], name="Diagnóstico do mercado"), *base.steps[1:])
    )
    steps = [orchestration_step(1, delegate(), "delegou"), task_step(2, "feito")]
    result = await DeterministicFakeLlmGateway().complete(
        _orchestrator_request(steps, delegations_used=1, workflow=workflow)
    )
    assert result.output is not None
    assert parse_decision(result.output).action is DecisionAction.ADVANCE_STEP


async def test_without_remaining_delegations_it_advances() -> None:
    result = await DeterministicFakeLlmGateway().complete(
        _orchestrator_request([], delegations_used=3)
    )
    assert result.output is not None
    assert parse_decision(result.output).action is DecisionAction.ADVANCE_STEP


async def test_participant_answer_is_valid_for_the_method_schema() -> None:
    schema: JsonObject = {
        "type": "object",
        "properties": {
            "itens": {"type": "array", "items": {"type": "string"}, "minItems": 2},
            "nota": {"type": "integer", "minimum": 3},
            "tipo": {"type": "string", "enum": ["a", "b"]},
            "obs": {"type": ["string", "null"]},
            "ok": {"type": "boolean"},
        },
        "required": ["itens", "nota", "tipo", "obs", "ok"],
        "additionalProperties": False,
    }
    request = LlmRequest(
        call_role=LlmCallRole.PARTICIPANT,
        messages=(
            LlmMessage(
                role=MessageRole.USER,
                content='<trecho id="c-1" dossie="1">texto</trecho>',
            ),
        ),
        response_format=participant_output_format(schema),
    )
    result = await DeterministicFakeLlmGateway().complete(request)
    assert result.output is not None
    output = parse_participant_output(result.output)

    assert output.result == {
        "itens": ["simulado", "simulado"],
        "nota": 3,
        "tipo": "a",
        "obs": "simulado",
        "ok": False,
    }
    assert output.citations == ("c-1",)
    assert result.usage.llm_calls == 1


def test_minimal_instance_handles_non_schemas() -> None:
    assert minimal_instance(None) is None
    assert minimal_instance({"type": "null"}) is None
    assert minimal_instance({"const": 7}) == 7


async def test_authoring_seats_the_nth_agent_in_the_nth_seat_and_declares_the_rest_gaps() -> None:
    """AD-22: the Studio's cast request, as ``admin.domain.cast.user_prompt`` renders it."""
    prompt = (
        "## O que a pessoa respondeu no bloco 1 do plano\nSquad: Comitê\n\n"
        "## Assentos vagos (assento N [arquétipo]: o que se espera dele)\n"
        "- assento 0 [expert]: lê\n- assento 2 [—]: —\n- assento 3 [evaluator]: julga\n\n"
        "## Acervo de agentes (slug — nome [arquétipo]: descrição · tensões)\n"
        "- analista-fin — Analista [expert]: — · tensões: —\n"
        "- cetico-x — Cético [—]: — · tensões: —\n\n"
        "## Responda com o JSON das escolhas, um item por assento"
    )
    request = LlmRequest(
        call_role=LlmCallRole.AUTHORING,
        messages=(
            LlmMessage(MessageRole.SYSTEM, "sistema"),
            LlmMessage(MessageRole.USER, prompt),
        ),
        response_format=LlmResponseFormat("studio_cast", {"type": "object"}),
    )
    output = (await DeterministicFakeLlmGateway().complete(request)).output
    assert output is not None
    choices = output["escolhas"]
    assert isinstance(choices, list)
    assert [(c["assento"], c["agente"]) for c in choices if isinstance(c, dict)] == [
        (0, "analista-fin"),
        (2, "cetico-x"),
        (3, None),
    ]
    last = choices[2]
    assert isinstance(last, dict) and isinstance(last["novo"], dict)
    assert last["novo"]["nome"] == "Assento 3"


async def test_triage_picks_the_first_limit_squads_of_the_listed_catalog() -> None:
    """TSG-01: the triage request, as ``domain.triage_suggestion.user_prompt`` renders it."""
    candidates = (
        TriageCandidate("churn", "Churn", "Reduzir cancelamentos"),
        TriageCandidate("filas", "Filas", ""),
        TriageCandidate("vendas", "Vendas", "Vender mais"),
    )
    request = LlmRequest(
        call_role=LlmCallRole.TRIAGE,
        messages=(
            LlmMessage(MessageRole.SYSTEM, "sistema"),
            LlmMessage(MessageRole.USER, user_prompt("Desafio\n\ncom parágrafos", candidates, 2)),
        ),
        response_format=LlmResponseFormat("triage_suggestion", {"type": "object"}),
    )
    output = (await DeterministicFakeLlmGateway().complete(request)).output
    assert output is not None
    choices = output["choices"]
    assert isinstance(choices, list)
    assert [c["squad_id"] for c in choices if isinstance(c, dict)] == ["churn", "filas"]


# --- the phase convocation of the graph engine (CONV-*) ----------------------------------------


async def test_a_convocation_convenes_every_listed_seat_without_methods() -> None:
    candidates = (
        Candidate("analyst", "analista", "Ana"),
        Candidate(
            "researcher",
            "pesquisadora",
            "Pia",
            methods=(CandidateMethod("swot", "matriz"), CandidateMethod("jtbd")),
        ),
    )
    inquiry = phase("leituras", "parallel-inquiry", ANALISTA, PESQUISADORA)
    builder = build_convene_prompt_builder(build_session_prompt_builder(SessionPromptConfig()))
    request = LlmRequest(
        call_role=LlmCallRole.ORCHESTRATOR,
        messages=(
            LlmMessage(MessageRole.SYSTEM, builder.system(plan(inquiry)).text),
            LlmMessage(
                MessageRole.USER,
                builder.user(challenge="c", phase=inquiry, candidates=candidates, prior="").text,
            ),
        ),
        response_format=LlmResponseFormat(CONVENE_SCHEMA_NAME, CONVENE_SCHEMA),
    )

    result = await DeterministicFakeLlmGateway().complete(request)

    convocation = validate_convocation(result.output, candidates)
    assert convocation.convened_keys() == frozenset(c.key for c in candidates)
    assert convocation.discards == ()
    # MET-01/07: only the seat; the lens picks its own methods.
    assert result.output == {
        "convocados": [
            {"assento": "analyst/analista"},
            {"assento": "researcher/pesquisadora"},
        ],
        "dispensados": [],
        "justificativa": result.output["justificativa"],  # type: ignore[index]
    }


async def test_a_gate_question_is_a_valid_question() -> None:
    request = LlmRequest(
        call_role=LlmCallRole.ORCHESTRATOR,
        messages=(LlmMessage(MessageRole.USER, "## Pergunta do gate\nDesafio."),),
        response_format=LlmResponseFormat(GATE_QUESTION_SCHEMA_NAME, GATE_QUESTION_SCHEMA),
    )

    result = await DeterministicFakeLlmGateway().complete(request)

    question = parse_gate_question(result.output)
    assert [o.id for o in question.options] == ["seguir", "ajustar"]
