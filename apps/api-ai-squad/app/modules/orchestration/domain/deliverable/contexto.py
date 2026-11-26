"""Meta, degradation, template context and the fragments of the example
(legacy D:2072-2086, D:3537-3622).
"""

from collections.abc import Sequence
from datetime import datetime
from typing import Any

from .artefatos import PhaseRecord
from .dentes import sizing_premissa_avisos
from .fontes import inventario_de_fontes

MESES = (
    "janeiro",
    "fevereiro",
    "março",
    "abril",
    "maio",
    "junho",
    "julho",
    "agosto",
    "setembro",
    "outubro",
    "novembro",
    "dezembro",
)
LENSES = ("p1", "p2", "p3", "p4", "p5", "p6")


def build_meta(
    *,
    squad_name: str,
    orchestrator_title: str,
    challenge: str,
    member_names: Sequence[str],
    now: datetime,
    recipe: str | None = None,
) -> dict[str, Any]:
    """Meta derived in Python, never by the LLM (D:2074-2086).

    ``now`` replaces the legacy ``datetime.now(timezone.utc)`` (pass a UTC instant).
    SPEC_DEVIATION (DLV-06): ``recipe`` (the squad ``recipe_origin``) is added as the LAST
    key when given, so the front's ``KIND_BY_RECIPE`` reads ``meta.recipe``; the legacy meta
    had no such key (``recipe=None`` keeps the legacy dict byte for byte).
    """
    meta: dict[str, Any] = {
        "squad": squad_name,
        "question": challenge,
        "orchestrator": orchestrator_title,
        "date": f"{now.day} de {MESES[now.month - 1]} de {now.year}",
        "timestamp": now.strftime("%Y-%m-%d %H:%M UTC"),
        "members": [
            {"name": n, "lens": LENSES[i] if i < len(LENSES) else "p6"}
            for i, n in enumerate(member_names)
        ],
    }
    if recipe is not None:
        meta["recipe"] = recipe
    return meta


def painel(artifacts: Sequence[PhaseRecord]) -> tuple[int, int]:
    """``(panel_ok, panel_total)`` summed over the phases (D:3762-3763)."""
    return (
        sum(a.contributors_ok for a in artifacts),
        sum(a.contributors_total for a in artifacts),
    )


def fragmentos_do_exemplo(example: dict[str, Any]) -> list[dict[str, Any]]:
    """Each top-level section of the example is a fragment; the scalars go together in one;
    keys starting with ``_`` are contract metadata, never sections (D:3537-3556)."""
    secoes = {k: v for k, v in example.items() if not k.startswith("_")}
    fragments: list[dict[str, Any]] = [
        {k: v} for k, v in secoes.items() if isinstance(v, (dict, list))
    ]
    scalars = {k: v for k, v in secoes.items() if not isinstance(v, (dict, list))}
    if scalars:
        fragments.append(scalars)
    return fragments


def degradacao(
    artifacts: Sequence[PhaseRecord],
    panel_ok: int,
    panel_total: int,
    *,
    synth_failed: bool,
    gate_fail_reason: str,
) -> tuple[bool, list[str]]:
    """Whether the deliverable is degraded, and WHY, in the four branches (D:3599-3622)."""
    fases_ruins = [a.name or a.phase_id for a in artifacts if not a.phase_ok]
    painel_incompleto = panel_total > 0 and panel_ok < panel_total
    degraded = synth_failed or bool(fases_ruins) or painel_incompleto or bool(gate_fail_reason)
    motivos = [
        texto
        for texto in (
            gate_fail_reason,
            "estruturação falhou: nenhum fragmento voltou estruturado" if synth_failed else "",
            f"painel incompleto: {panel_ok} de {panel_total} membros" if painel_incompleto else "",
            f"fase sem sucesso: {', '.join(fases_ruins)}" if fases_ruins else "",
        )
        if texto
    ]
    return degraded, motivos


def contexto_do_template(
    *,
    analysis: dict[str, Any],
    artifacts: Sequence[PhaseRecord],
    missing: Sequence[str],
    meta: dict[str, Any],
    degraded: bool,
    motivos: list[str],
    gate_fail_reason: str,
    panel_ok: int,
    panel_total: int,
    titulos: dict[str, str] | None = None,
    verificacao: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """The context Jinja receives (D:3559-3596, plus ``verificacao`` of D:3917-3918).

    The legacy also LOGGED each sizing warning; the warnings are in
    ``context["avisos_deterministicos"]`` for the caller to log. ``titulos`` replaces the
    legacy disk read of the source titles. ``verificacao`` (the verdict dict) is added after
    ``degradacao`` when not ``None``, exactly where the legacy assigned it.
    """
    context: dict[str, Any] = {"meta": meta, **analysis}
    context["fontes"] = inventario_de_fontes(analysis, artifacts, titulos)
    avisos_sizing = sizing_premissa_avisos(analysis)
    if avisos_sizing:
        context["avisos_deterministicos"] = avisos_sizing
    context["degradacao"] = {
        "degraded": degraded,
        "panel_ok": panel_ok,
        "panel_total": panel_total,
        "faltando": len(missing),
        "motivo": gate_fail_reason or (motivos[0] if motivos else ""),
        "motivos": motivos,
    }
    if verificacao is not None:
        context["verificacao"] = verificacao
    return context
