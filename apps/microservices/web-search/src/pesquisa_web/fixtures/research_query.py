"""Monta consultas de pesquisa a partir do Stage2Output.

- plano normalizado: a tarefa (se houver) e todas as perguntas, cada uma com os
  parâmetros que tiver (janela, tipos de fonte, já coberto).
- query do GPT Researcher: resumo final produzido pela LLM para uma pergunta.

Nenhum budget de buscas ou palavras entra aqui. Os rótulos são parâmetro
(`labels`).
"""

from __future__ import annotations

from ..prompts import INTEGRATED_RESEARCH_ROLE as INTEGRATED_RESEARCH_ROLE
from .schemas import RESEARCH_QUERY_MAX_LENGTH, Question, Stage2Output

DEFAULT_LABELS = {
    "task": "Tarefa: {}",
    "questions": "Perguntas:",
    "question": "- [{id}] {text}",
    "window": "  Período: {start:%d/%m/%Y} a {end:%d/%m/%Y}.",
    "sources": "  Priorize fontes do tipo: {}.",
    "covered": "  Já coberto, não pesquisar de novo: {}",
}
def _question_lines(q: Question, lb: dict[str, str]) -> list[str]:
    out = [lb["question"].format(id=q.id, text=q.text)]
    if q.time_window:
        out.append(
            lb["window"].format(start=q.time_window.start, end=q.time_window.end)
        )
    if q.source_types:
        out.append(lb["sources"].format(", ".join(q.source_types)))
    if q.already_covered:
        out.append(lb["covered"].format(q.already_covered))
    return out


def build_integrated(
    request: Stage2Output, labels: dict[str, str] | None = None
) -> tuple[str, str]:
    """Monta a consulta e as instruções da pesquisa integrada.

    Args:
        request: Saída da etapa 2 consumida pelo GPT Researcher.
        labels: Rótulos opcionais usados na consulta.

    Returns:
        Par com consulta e instruções, incluindo materiais fornecidos.
    """
    lb = {**DEFAULT_LABELS, **(labels or {})}
    parts = [lb["task"].format(request.task)] if request.task else []
    parts.append(lb["questions"])
    for q in request.questions:
        parts += _question_lines(q, lb)
    instruction_parts = [request.context.text]
    if request.materials:
        material_lines = ["Materiais fornecidos pela solicitação:"]
        for index, material in enumerate(request.materials, start=1):
            label = material.reference or f"material-{index}"
            material_lines.append(f"- {label}")
            if material.description:
                material_lines.append(f"  Descrição: {material.description}")
            material_lines.append(f"  Conteúdo: {material.content}")
        instruction_parts.append("\n".join(material_lines))
    return "\n".join(parts), "\n\n".join(instruction_parts)


def build_gpt_researcher_query(
    request: Stage2Output,
    question: Question,
) -> str:
    """Devolve literalmente a query final produzida pela LLM.

    Args:
        request: Saída completa da etapa 2, preservada na interface existente.
        question: Pergunta projetada para esta execução.

    Returns:
        ``research_query`` sem concatenação, truncamento ou reformatação.

    Raises:
        ValueError: Se a query estiver ausente ou exceder 360 caracteres.
    """
    del request
    query = question.research_query
    if query is None:
        raise ValueError(f"{question.id}: research_query ausente.")
    if len(query) > RESEARCH_QUERY_MAX_LENGTH:
        raise ValueError(
            "research_query excede o limite de "
            f"{RESEARCH_QUERY_MAX_LENGTH} caracteres: {len(query)}."
        )
    return query
