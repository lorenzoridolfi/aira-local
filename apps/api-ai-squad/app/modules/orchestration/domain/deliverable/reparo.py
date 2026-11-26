"""Pure parts of the quality-gate repair cycle (legacy D:2695-2701, D:2725-2731, D:3353-3534,
D:3666-3725).

The verification travels as the legacy dict (``Verdict.model_dump()``), which is also what
lands in ``context["verificacao"]``.
"""

from typing import Any

from .reconcilia import SCORE_FORMULA, SCORE_FORMULA_PESOS
from .veredito import VERDICT_RULES


def _itens(verification: dict[str, Any] | None) -> list[Any]:
    return (verification or {}).get("itens") or []


def _e_alta(i: Any) -> bool:
    return isinstance(i, dict) and str(i.get("severidade", "")).strip().lower() == "alta"


def conta_altas(verification: dict[str, Any] | None) -> int:
    """How many ``alta`` items the verdict carries (D:2695-2701)."""
    return sum(1 for i in _itens(verification) if _e_alta(i))


def itens_alta(verification: dict[str, Any] | None) -> bool:
    """D:3353-3357."""
    return any(_e_alta(i) for i in _itens(verification))


def reprovado(verification: dict[str, Any] | None) -> bool:
    """The judge failed it: ``fail`` or a residual ``alta`` item (D:3701)."""
    return (verification or {}).get("veredito") == "fail" or itens_alta(verification)


def motivos_de_dimensao(verification: dict[str, Any] | None) -> list[str]:
    """Why each dimension FAILED, so the repair can aim at it (D:3360-3394)."""
    reprova = VERDICT_RULES["fail_dimension_statuses"]
    out: list[str] = []
    for d in (verification or {}).get("dimensoes") or []:
        if not isinstance(d, dict):
            continue
        if str(d.get("status", "")).strip().lower() not in reprova:
            continue
        nome = str(d.get("dimensao", "")).strip()
        obs = str(d.get("observacao", "")).strip()
        if nome and obs:
            out.append(f"dimensão «{nome}» reprovada: {obs}")
        elif nome:
            out.append(f"dimensão «{nome}» reprovada, sem observação do verificador")
    return out


def deve_reparar(
    *,
    reproved: bool,
    itens: list[Any],
    motivos_dim: list[str],
    matrix_defect: str,
    parity_defect: str,
    mapa_defect: str,
    fonte_defect: str,
) -> bool:
    """The repair condition of ``_talvez_reparar`` (D:3501-3502)."""
    return bool(
        (reproved and (itens or motivos_dim))
        or matrix_defect
        or parity_defect
        or mapa_defect
        or fonte_defect
    )


def instrucoes_de_reparo(
    itens: list[Any],
    motivos_dim: list[str],
    *,
    matrix_defect: str,
    parity_defect: str,
    mapa_defect: str,
    fonte_defect: str,
) -> str:
    """The MANDATORY corrections sent to the structurer in the repair wave (D:3397-3433)."""
    partes = [
        "; ".join(
            [str(i.get("item", "")).strip() for i in itens if isinstance(i, dict)] + motivos_dim
        ).strip("; ")
    ]
    if matrix_defect:
        partes.append(
            f"{matrix_defect}: células SEMPRE de 1 a 5; total = score "
            f"normalizado de 0 a 100 ({SCORE_FORMULA}); {SCORE_FORMULA_PESOS}"
        )
    if parity_defect:
        partes.append(parity_defect)
    if mapa_defect:
        partes.append(
            f"{mapa_defect}. Horizonte: imediato | curto prazo | "
            "medio-longo prazo; severidade e probabilidade: alta | media "
            "| baixa (só o enum, sem prosa); postura: Proativa | "
            "Defensiva-Preventiva | Monitoramento; de 3 a 5 ações com "
            "responsável, prazo e esforço"
        )
    if fonte_defect:
        partes.append(
            f"{fonte_defect}. Cite APENAS as fontes que aparecem no "
            "bloco de dossiê recebido; quando o dossiê não cobrir o "
            "dado, escreva [premissa: …] em vez de [fonte: …]"
        )
    return "; ".join(p for p in partes if p)


def motivo_da_reprovacao(
    verification: dict[str, Any] | None, matrix_defect: str, mapa_defect: str, fonte_defect: str
) -> str:
    """What REALLY failed, for the degradation label (D:3455-3481). Empty dimension severity
    counts as ``alta`` (fail-closed)."""
    reprovam = VERDICT_RULES["fail_item_severities"]
    partes = [
        nome
        for d in (verification or {}).get("dimensoes") or []
        if isinstance(d, dict)
        and str(d.get("status", "")).strip().lower() == "falha"
        and (str(d.get("severidade", "")).strip().lower() or "alta") in reprovam
        and (nome := str(d.get("dimensao", "")).strip())
    ]
    partes += [d for d in (matrix_defect, mapa_defect, fonte_defect) if d]
    return ", ".join(partes) or "itens de severidade alta"


def motivo_de_falha_do_gate(
    verification: dict[str, Any] | None, matrix_defect: str, mapa_defect: str, fonte_defect: str
) -> str:
    """``gate_fail_reason`` after the (single) repair cycle (D:3708-3724): ``""`` when the
    deliverable passed, the failure reason when it persisted, or "not verified"."""
    ver = str((verification or {}).get("veredito") or "").strip().lower()
    if ver == "fail" or itens_alta(verification) or matrix_defect or mapa_defect or fonte_defect:
        detalhe = motivo_da_reprovacao(verification, matrix_defect, mapa_defect, fonte_defect)
        return f"reprovado no quality-gate: {detalhe}"
    if ver not in ("pass", "pass-com-ressalvas"):
        return "quality-gate indisponível: entregável não verificado"
    return ""


def converteu(antes: str, depois: dict[str, Any] | None) -> bool | None:
    """Did the repair turn the verdict around? ``None`` without a verdict before (D:2725-2731)."""
    dep = str((depois or {}).get("veredito") or "")
    return None if not antes else (antes == "fail" and dep in ("pass", "pass-com-ressalvas"))
