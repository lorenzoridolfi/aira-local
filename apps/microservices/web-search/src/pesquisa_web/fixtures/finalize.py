"""Fecha a saída de um estágio a partir de um rascunho.

Quem executa o estágio produz só o conteúdo (rascunho); este passo preenche
o que é calculado por código e grava a saída final, recusando sobrescrever.
Cada estágio lê somente o output imediatamente anterior.

- Estágio 3: lê stage-2-output.json; preenche request.
  Rascunho: {"researches": [...], "evidence": [...]}
- Estágio 4: lê stage-3-output.json; preenche rendered_markdown.
  Rascunho: {"claims", "question_coverage", "hypothesis_verdicts", "discards",
  "references", "render"}

Uso: python -m pesquisa_web.fixtures.finalize <dir> <3|4>
Lê <dir>/stage-N-draft.json e grava <dir>/stage-N-output.json.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from .render import render, render_stage4
from .schemas import (
    Claim,
    HypothesisVerdict,
    QuestionCoverage,
    Reference,
    RenderOptions,
    Stage2Output,
    Stage3Output,
    Stage4Output,
    Stage4Response,
)


def finalize_stage3(stage2: Stage2Output, draft: dict) -> Stage3Output:
    """Fecha o estágio 3 a partir do estágio 2 e do rascunho da pesquisa.

    Args:
        stage2: Output do estágio 2 consumido pela pesquisa.
        draft: Rascunho com "researches" e "evidence" produzidos externamente.

    Returns:
        O Stage3Output com request integral.
    """
    return Stage3Output.model_validate(
        {
            **draft,
            "request": stage2.model_dump(mode="json"),
        }
    )


def finalize_stage4(stage3: Stage3Output, draft: dict) -> Stage4Output:
    """Fecha o estágio 4 a partir do estágio 3 e do rascunho do pós-processo.

    Args:
        stage3: Output do estágio 3 consumido pelo pós-processamento.
        draft: Rascunho legado ou agregado GPT, incluindo redação e referências.

    Returns:
        O Stage4Output com Markdown calculado.

    Raises:
        ValueError: Se o rascunho for inválido ou o corpo GPT contiver citações.
    """
    if draft.get("redaction") is not None:
        response = Stage4Response.model_validate(draft)
        return Stage4Output.model_validate(
            {
                **response.model_dump(),
                "rendered_markdown": render_stage4(stage3, response),
            }
        )
    claims = [Claim.model_validate(c) for c in draft["claims"]]
    cov = [QuestionCoverage.model_validate(c) for c in draft["question_coverage"]]
    verdicts = [
        HypothesisVerdict.model_validate(verdict)
        for verdict in draft.get("hypothesis_verdicts", [])
    ]
    references = [
        Reference.model_validate(reference)
        for reference in draft.get("references", [])
    ]
    opts = RenderOptions.model_validate(draft.get("render", {}))
    return Stage4Output.model_validate(
        {
            **draft,
            "rendered_markdown": render(
                stage3, claims, cov, opts, verdicts, references
            ),
        }
    )


if __name__ == "__main__":
    d, n = Path(sys.argv[1]), int(sys.argv[2])
    if n not in (3, 4):
        sys.exit("estágio deve ser 3 ou 4")
    out = d / f"stage-{n}-output.json"
    if out.exists():
        sys.exit(f"{out} já existe; saídas não são sobrescritas")
    draft = json.loads((d / f"stage-{n}-draft.json").read_text())
    if n == 3:
        stage2 = Stage2Output.model_validate_json(
            (d / "stage-2-output.json").read_text()
        )
        serialized = finalize_stage3(stage2, draft).model_dump_json(indent=2)
    else:
        stage3 = Stage3Output.model_validate_json(
            (d / "stage-3-output.json").read_text()
        )
        serialized = finalize_stage4(stage3, draft).model_dump_json(indent=2)
    out.write_text(serialized + "\n")
    print(out)
