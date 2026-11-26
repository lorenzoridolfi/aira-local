"""Templates para os papéis da pesquisa hierárquica."""

from importlib.resources import files


def _load_prompt(filename: str) -> str:
    """Load one packaged prompt without changing its contents.

    Args:
        filename: Name of the UTF-8 prompt resource.

    Returns:
        Exact text stored in the resource.
    """
    return (
        files("pesquisa_web")
        .joinpath("prompts", filename)
        .read_text(encoding="utf-8")
    )


PREPARATION_PROMPT = _load_prompt("preparation.txt")
PLANNER_PROMPT = _load_prompt("planner.txt")
EVALUATOR_PROMPT = _load_prompt("evaluator.txt")
CONSOLIDATOR_PROMPT = _load_prompt("consolidator.txt")
SYNTHESIZER_PROMPT = _load_prompt("synthesizer.txt")
INPUT_INTERPRETATION_PROMPT = _load_prompt("input_interpretation.txt")
PROMPT_VALIDACAO_INICIAL = _load_prompt("initial_validation.txt")
POSTPROCESS_PROMPT = _load_prompt("postprocess.txt")
GPT_POSTPROCESS_REQUIREMENTS = _load_prompt("postprocess_gpt.txt")
NON_GPT_POSTPROCESS_REQUIREMENTS = _load_prompt("postprocess_non_gpt.txt")
POSTPROCESS_STRUCTURING_PROMPT = _load_prompt("postprocess_structuring.txt")
POSTPROCESS_REDACTION_PROMPT = _load_prompt("postprocess_redaction.txt")
PARTICIPANT_SYSTEM_PROMPT = _load_prompt("participant_system.txt")
INTEGRATED_RESEARCH_ROLE = _load_prompt("integrated_research_role.txt")
