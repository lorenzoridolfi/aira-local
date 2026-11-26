"""Strong claims for grounding, the judge projection and the matrix legend (legacy D:1652-1865).

Claims are extracted DETERMINISTICALLY from the structured analysis; the projection is what
the independent verifier sees — only what the reader receives.
"""

import json
from typing import Any

from .comum import MISSING
from .reconcilia import SCORE_FORMULA_COM_N

CLAIM_CAP = 10


def claim_txt(v: Any) -> str | None:
    """Real text, or ``None``; ``MISSING`` is declared absence (D:1660-1663)."""
    return v.strip() if isinstance(v, str) and v.strip() and v.strip() != MISSING else None


def claims_da_recomendacao(analysis: dict[str, Any]) -> list[str]:
    """Headline + rationale, in the three per-recipe name variants (D:1666-1680)."""
    out: list[str] = []
    for sec, nome_k, rac_k in (
        ("sintese", "nome_da_recomendacao", "racional"),
        ("recomendacao", "principal", "racional"),
        ("veredito", "opcao_recomendada", "racional"),
    ):
        s_ = analysis.get(sec)
        if not isinstance(s_, dict):
            continue
        nome, rac = claim_txt(s_.get(nome_k)), claim_txt(s_.get(rac_k))
        if nome:
            out.append(f"Recomendação: {nome}" + (f". Racional: {rac}" if rac else ""))
    return out


def claims_da_recomendacao_estrategica(analysis: dict[str, Any]) -> list[str]:
    """Crisis: posture + synthesis, and the cost of inaction (D:1683-1700)."""
    re_ = analysis.get("recomendacao_estrategica")
    if not isinstance(re_, dict):
        return []
    out: list[str] = []
    postura, sint = claim_txt(re_.get("postura")), claim_txt(re_.get("sintese_executiva"))
    if postura or sint:
        out.append(
            "Recomendação estratégica"
            + (f" ({postura})" if postura else "")
            + (f": {sint}" if sint else "")
        )
    custo = claim_txt(re_.get("custo_de_inacao"))
    if custo:
        out.append(f"Custo de inação: {custo}")
    return out


def claims_dos_scores(analysis: dict[str, Any]) -> list[str]:
    """Ranking scores (D:1703-1713)."""
    d = analysis.get("decisao")
    if not isinstance(d, dict):
        return []
    return [
        f"Score na matriz: «{r['ideia']}» = {r['score']}"
        for r in d.get("ranking") or []
        if isinstance(r, dict)
        and claim_txt(r.get("ideia"))
        and isinstance(r.get("score"), (int, float))
    ]


def claims_dos_sizings(analysis: dict[str, Any]) -> list[str]:
    """Declared sizing of each concept — string or dict with ``estimativa`` (D:1716-1730)."""
    conceitos = analysis.get("conceitos")
    if not isinstance(conceitos, list):
        return []
    out: list[str] = []
    for c in conceitos:
        if not isinstance(c, dict) or not claim_txt(c.get("nome")):
            continue
        szg = c.get("sizing")
        sizing = claim_txt(szg.get("estimativa")) if isinstance(szg, dict) else claim_txt(szg)
        if sizing:
            out.append(f"Sizing de «{c['nome']}»: {sizing}")
    return out


def texto_do_risco(r: Any) -> str | None:
    """D:1733-1735."""
    return claim_txt(r.get("risco")) if isinstance(r, dict) else claim_txt(r)


def claims_do_plano(analysis: dict[str, Any]) -> list[str]:
    """``plano.riscos`` — the workshop shape (D:1738-1747)."""
    p = analysis.get("plano")
    if not isinstance(p, dict):
        return []
    return [
        f"Risco apontado: {risco}" for r in p.get("riscos") or [] if (risco := texto_do_risco(r))
    ]


def claims_por_conceito(analysis: dict[str, Any]) -> list[str]:
    """``riscos.por_conceito`` — the committee shape (D:1750-1761)."""
    ri = analysis.get("riscos")
    if not isinstance(ri, dict):
        return []
    return [
        f"Risco ({k}) de «{r.get('conceito', '?')}»: {risco}"
        for r in ri.get("por_conceito") or []
        if isinstance(r, dict)
        for k in ("regulatorio", "mercado", "tecnico")
        if (risco := texto_do_risco(r.get(k)))
    ]


def claims_dos_riscos(analysis: dict[str, Any]) -> list[str]:
    """D:1764-1766."""
    return [*claims_do_plano(analysis), *claims_por_conceito(analysis)]


def extract_claims(analysis: dict[str, Any]) -> list[str]:
    """The claims that go to grounding, capped at :data:`CLAIM_CAP` (D:1769-1781)."""
    return [
        *claims_da_recomendacao(analysis),
        *claims_da_recomendacao_estrategica(analysis),
        *claims_dos_scores(analysis),
        *claims_dos_sizings(analysis),
        *claims_dos_riscos(analysis),
    ][:CLAIM_CAP]


def projection(meta: dict[str, Any], analysis: dict[str, Any]) -> str:
    """The text the independent verifier sees: the final deliverable CONTENT (D:1794-1815)."""
    parts = [
        f"Entregável final da sessão do time «{meta.get('squad', '')}».",
        f"Desafio: {meta.get('question', '')}",
    ]
    for k, v in analysis.items():
        parts.append(f"\n## {k}\n{json.dumps(v, ensure_ascii=False, indent=1)}")
        if k == "decisao":
            parts.append(legenda_da_matriz(v))
    return "\n".join(parts)


def legenda_da_matriz(decisao: object) -> str:
    """What the RENDERED document says about the matrix and the JSON does not (D:1818-1865)."""
    if not isinstance(decisao, dict):
        return ""
    criterios = [
        str(c.get("nome", "")).strip()
        for c in (decisao.get("criterios") or [])
        if isinstance(c, dict) and str(c.get("nome", "")).strip()
    ]
    if not criterios:
        return ""
    n = len(criterios)
    linhas = [
        "\n### Legenda da matriz (como o entregável a apresenta ao leitor)",
        f"As colunas C1…C{n} são, nesta ordem e com peso igual: "
        + ", ".join(f"C{i}={c}" for i, c in enumerate(criterios, 1))
        + ".",
        "Cada célula é uma nota inteira de 1 a 5. O Total de cada conceito é o "
        "score normalizado de 0 a 100, pela fórmula "
        + SCORE_FORMULA_COM_N.format(n=n, den=5 * n)
        + ".",
    ]
    for r in decisao.get("matriz") or []:
        if not isinstance(r, dict):
            continue
        cels = [c for c in (r.get("celulas") or []) if isinstance(c, (int, float))]
        if len(cels) != n:
            continue
        soma = sum(cels)
        linhas.append(
            f"- {r.get('ideia', '')}: {' + '.join(str(c) for c in cels)} = {soma}; "
            f"round(100 × {soma} / {5 * n}) = {round(100 * soma / (5 * n))} "  # noqa: RUF001
            f"(Total declarado: {r.get('total')})"
        )
    return "\n".join(linhas)
