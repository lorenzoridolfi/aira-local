"""The convocation prompts (CONV-01, CONV-16)."""

from dataclasses import replace

from app.modules.orchestration.application.engine.phases.convene_prompts import (
    NO_METHODS,
    NO_PRIOR,
    ROLE_TASKS_HEADING,
    build_convene_prompt_builder,
)
from app.modules.orchestration.application.engine.phases.prompts import (
    SessionPromptConfig,
    build_session_prompt_builder,
)
from app.modules.orchestration.application.engine.prompt_files import (
    convene_prompts_root,
    session_prompts_root,
)
from app.modules.orchestration.domain.convocation import Candidate, CandidateMethod
from app.modules.orchestration.domain.session_plan import StrategicContext

from .phase_harness import ANALISTA, CRITICO, phase, plan

SESSION = build_session_prompt_builder(SessionPromptConfig(spawn_word_cap=250))
BUILDER = build_convene_prompt_builder(SESSION)
PHASE = phase("ideacao", "parallel-diverge", ANALISTA, CRITICO)
PLAN = plan(PHASE)

ANA = Candidate(
    role_id="analyst",
    expert_key="analista",
    name="Ana Analista",
    archetype="expert",
    description="Lê números.",
    role_task="Quantifique o mercado.",
    methods=(
        CandidateMethod("jtbd", "achar o job", ("inquiry",), "Jobs to be done"),
        CandidateMethod("swot"),
    ),
)
CAIO = Candidate(role_id="critic", expert_key="critico", name="Caio Crítico")


def test_system_is_the_orchestrator_system_plus_the_convocation_rules() -> None:
    system = BUILDER.system(PLAN)

    assert system.text.startswith(SESSION.orchestrator_system(PLAN).text)
    assert "CONVOCAÇÃO DA FASE" in system.text
    assert "SÓ VOCÊ VÊ ISTO" not in system.text
    assert "convene_system@v2" in system.versions
    assert "orchestrator_system@v1" in system.versions


def test_system_v2_leaves_the_method_choice_to_the_specialist() -> None:
    """MET-01: the orchestrator picks seats only; the specialist picks the method."""
    text = BUILDER.system(PLAN).text

    assert "quem escolhe o método é o especialista" in text
    assert "você decide quem do elenco trabalha nela." in text
    assert "com quais métodos" not in text
    assert "designe" not in text.lower()
    assert "para_que" not in text
    assert "metodos" not in text


def test_strategic_block_lists_only_the_declared_fields() -> None:
    strategic = StrategicContext(context_strategic="Mirar PMEs", decision="Lançar?")
    system = BUILDER.system(replace(PLAN, strategic=strategic))

    assert "SÓ VOCÊ VÊ ISTO" in system.text
    assert "Contexto estratégico: Mirar PMEs" in system.text
    assert "Decisão a apoiar: Lançar?" in system.text
    assert "Objetivo maior" not in system.text
    assert "convene_strategic@v1" in system.versions


def test_user_lists_the_phase_the_generic_task_and_each_candidate() -> None:
    user = BUILDER.user(
        challenge="  Como crescer?  ", phase=PHASE, candidates=(ANA, CAIO), prior=""
    )
    generic, generic_id = SESSION.generic_lens_task(PHASE)

    assert "Como crescer?" in user.text
    assert "Fase a convocar: Fase ideacao (forma de interação: parallel-diverge)" in user.text
    assert generic in user.text
    assert generic_id in user.versions
    assert (
        "### assento: analyst/analista · Ana Analista (papel: analyst) (arquétipo: expert)"
        in user.text
    )
    assert "Descrição: Lê números." in user.text
    assert "- `jtbd` · para quê: achar o job · modos: inquiry · Jobs to be done" in user.text
    assert "- `swot`" in user.text
    assert "### assento: critic/critico · Caio Crítico (papel: critic)" in user.text
    assert NO_METHODS in user.text
    assert f"{ROLE_TASKS_HEADING}\n- analyst/analista: Quantifique o mercado." in user.text
    assert NO_PRIOR in user.text
    assert "convene_user@v2" in user.versions


def test_user_v2_asks_only_for_seats_in_the_answer() -> None:
    """MET-01: the answer format has no ``metodos``/``para_que``. The candidate repertoire
    (``Repertório:`` and the ``NO_METHODS`` placeholder) stays as a criterion to pick seats."""
    user = BUILDER.user(challenge="c", phase=PHASE, candidates=(ANA, CAIO), prior="")
    answer = user.text.rsplit("\n", 1)[-1]

    assert answer == (
        "Responda no formato pedido: convocados (assento), dispensados (assento e motivo) "
        "e justificativa."
    )
    assert "para_que" not in user.text
    assert "metodos" not in user.text
    assert "designe" not in user.text.lower()


def test_user_without_role_tasks_has_no_guidance_heading() -> None:
    user = BUILDER.user(challenge="c", phase=PHASE, candidates=(CAIO,), prior="Fase 1: feito")

    assert ROLE_TASKS_HEADING not in user.text
    assert "Fase 1: feito" in user.text


def test_convene_templates_live_out_of_the_session_goldens() -> None:
    session = {e.name for e in session_prompts_root().iterdir()}
    convene = {e.name for e in convene_prompts_root().iterdir() if e.name.endswith(".txt")}

    assert {
        "convene_system.v1.txt",
        "convene_system.v2.txt",
        "convene_strategic.v1.txt",
        "convene_user.v1.txt",
        "convene_user.v2.txt",
    } <= convene
    assert not convene & session
