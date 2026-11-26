"""Renderização determinística do texto final (estágio 4).

O fluxo GPT monta a prosa na ordem do contrato, inclui os enunciados
das hipóteses e anexa a bibliografia.
Os layouts legados continuam a compor o corpo diretamente de afirmações,
lacunas e vereditos. Ambos leem o pedido de Stage3Output.request.

Layout:
- Um título por bloco do contrato de saída, na ordem do contrato. Sem blocos
  no contrato, o corpo sai sem títulos.
- Dentro de cada bloco, as claims na ordem em que aparecem, uma por parágrafo:
    fact       → "{texto}"
    inference  → "{texto} ({inference}: {rationale})"
    premise    → "{premise}: {texto}"
- Lacunas: no fluxo legado, cada pergunta com status diferente de "answered" gera
  "{gap}: {texto da lacuna}" no fim de cada bloco que ela sustenta; sem
  supports_fields, no fim do último bloco (ou do corpo).
- No perfil GPT legado, limitações e hipóteses ficam em subseções, preferindo
  premissas ou, quando ausente, o bloco pertinente.
- Quando houver referências, uma seção final "## Referências" com título e URL.
Uso: python -m pesquisa_web.fixtures.render <dir>
    (imprime o Markdown de <dir>/stage-4-output.json)
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import cast

from .schemas import (
    Claim,
    HypothesisVerdict,
    QuestionCoverage,
    Reference,
    RenderOptions,
    Stage3Output,
    Stage4Output,
    Stage4Response,
)

DEFAULT_LABELS = {
    "inference": "inferência",
    "premise": "Premissa",
    "gap": "Lacuna",
}

GPT_COVERAGE_LABELS = {
    "partial": "Cobertura parcial",
    "not_found": "Dado público não localizado",
}

def render(
    s2: Stage3Output,
    claims: list[Claim],
    coverage: list[QuestionCoverage],
    opts: RenderOptions,
    hypothesis_verdicts: list[HypothesisVerdict] | None = None,
    references: list[Reference] | None = None,
) -> str:
    """Renderiza o Markdown final de forma determinística.

    Args:
        s2: Output do estágio 3, autoridade de request, evidências e contrato.
        claims: Afirmações na ordem em que devem aparecer.
        coverage: Cobertura das perguntas, origem das lacunas.
        opts: Opções de renderização (nível de título e rótulos).
        hypothesis_verdicts: Vereditos exibidos somente no perfil GPT.
        references: Entradas bibliográficas opcionais do relatório.

    Returns:
        O Markdown final, com títulos por bloco, lacunas e referências opcionais.
    """
    s1 = s2.request
    lb = {**DEFAULT_LABELS, **opts.labels}
    gpt_profile = all(
        run.config.engine in {"web-researcher", "gpt-researcher"}
        for run in s2.researches
    )
    def line(c: Claim) -> str:
        """Formata a afirmação conforme seu tipo.

        Args:
            c: Afirmação a apresentar com seu tipo e justificativa.

        Returns:
            Texto da afirmação, com justificativa para inferências.
        """
        if c.kind == "inference":
            return f"{c.text} ({lb['inference']}: {c.rationale})"
        if c.kind == "premise":
            return f"{lb['premise']}: {c.text}"
        return c.text

    fields = s1.output_contract.fields
    qs = {q.id: q for q in s1.questions}
    gaps: dict[str | None, list[str]] = {}
    limitations: dict[str | None, list[str]] = {}
    hypotheses: dict[str | None, list[str]] = {}
    for cov in coverage:
        if cov.status == "answered":
            continue
        q = qs.get(cov.question_id)
        supported_fields = [
            f for f in (q.supports_fields if q else []) if f in fields
        ]
        targets: list[str | None]
        if gpt_profile:
            if "premissas" in fields:
                targets = ["premissas"]
            elif supported_fields:
                targets = [supported_fields[0]]
            else:
                targets = [fields[-1] if fields else None]
            label = GPT_COVERAGE_LABELS[cov.status]
        else:
            targets = (
                list(supported_fields)
                if supported_fields
                else [fields[-1] if fields else None]
            )
            label = lb["gap"]
        for f in targets:
            target = limitations if gpt_profile else gaps
            target.setdefault(f, []).append(f"{label}: {cov.gap}")

    if gpt_profile and hypothesis_verdicts:
        hypothesis_lines = [
            f"Hipóteses {verdict.hypothesis_id} "
            f"({verdict.verdict}): {verdict.rationale}"
            for verdict in hypothesis_verdicts
        ]
        hypothesis_target: str | None = (
            "premissas"
            if "premissas" in fields
            else (fields[-1] if fields else None)
        )
        hypotheses.setdefault(hypothesis_target, []).extend(hypothesis_lines)

    blocks: list[str] = []
    block_fields: list[str | None] = list(fields) if fields else [None]
    for f in block_fields:
        body = [line(c) for c in claims if c.field == f] + gaps.get(f, [])
        if gpt_profile:
            subheading = "#" * min(opts.heading_level + 1, 6)
            if limitations.get(f):
                body.extend([f"{subheading} Limitações", *limitations[f]])
            if hypotheses.get(f):
                body.extend([f"{subheading} Hipóteses", *hypotheses[f]])
        head = [f"{'#' * opts.heading_level} {f}"] if f is not None else []
        blocks.append("\n\n".join(head + body))
    md = "\n\n".join(blocks)

    return _append_bibliography(md, references)


def _append_bibliography(md: str, references: list[Reference] | None) -> str:
    """Anexa a bibliografia na ordem fornecida pelo envelope.

    Args:
        md: Corpo do relatório.
        references: Referências ordenadas, quando presentes.

    Returns:
        Relatório com a bibliografia e uma quebra de linha final.
    """
    if references:
        bibliography = [
            f"{i}. {reference.title}. {reference.url}"
            for i, reference in enumerate(references, 1)
        ]
        md += "\n\n## Referências\n\n" + "\n".join(bibliography)
    return md + "\n"


def render_stage4(s2: Stage3Output, s3: Stage4Output | Stage4Response) -> str:
    """Renderiza a Etapa 4 com a prosa validada ou os dados legados.

    Args:
        s2: Pesquisa com o contrato e os enunciados originais.
        s3: Resposta GPT aprovada ou artefato persistido de qualquer formato.

    Returns:
        Markdown determinístico, com a bibliografia anexada ao corpo.
    """
    if s3.redaction is not None:
        heading = "#" * s3.render.heading_level
        fields: list[str | None] = list(s2.request.output_contract.fields) or [None]
        blocks: list[str] = []
        for section in sorted(
            s3.redaction.sections, key=lambda item: fields.index(item.field)
        ):
            if section.field is not None:
                blocks.append(f"{heading} {section.field}")
            blocks.append(section.text)
        if s3.redaction.hypotheses:
            blocks.append(f"{heading} Hipóteses")
            statements = {item.id: item.statement for item in s2.request.hypotheses}
            for hypothesis in s3.redaction.hypotheses:
                statement = statements.get(hypothesis.hypothesis_id)
                label = f"**{hypothesis.label}**"
                blocks.append(
                    f"{statement} — {label}. {hypothesis.justification}"
                    if statement is not None
                    else f"{label}. {hypothesis.justification}"
                )
        return _append_bibliography("\n\n".join(blocks), s3.references)
    return render(
        s2,
        cast(list[Claim], s3.claims),
        s3.question_coverage,
        s3.render,
        s3.hypothesis_verdicts,
        s3.references,
    )


if __name__ == "__main__":
    d = Path(sys.argv[1])
    stage3 = Stage3Output.model_validate(
        json.loads((d / "stage-3-output.json").read_text())
    )
    stage4 = Stage4Output.model_validate(
        json.loads((d / "stage-4-output.json").read_text())
    )
    sys.stdout.write(render_stage4(stage3, stage4))
