"""Assembly of the deliverable: ``finaliza``, prior focus and the pure halves of the repairs
(legacy D:2487-2500, D:2630-2692, D:2756-2788, D:2811-3292, D:3625-3663, D:3810-3881).

The legacy ``_Montagem`` mixed read-only context, mutable state and LLM calls. Here:

- :func:`finaliza` is the pure ``raw → (analysis, missing, winner)`` step;
- :class:`Expectativas` holds the flags the schema declares (``matrix_expected`` & co.);
- each ``_ensure_*`` is split into a PLAN (pure: what to ask the LLM, for which names), the
  ACCEPTANCE of one LLM answer (pure) and the MERGE back into ``raw`` (pure). The application
  layer (W5) runs the LLM calls between them.
"""

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

from .artefatos import PhaseRecord
from .cap import SYNTH_PRIOR_MAX_CHARS, cap
from .coercao import coerce, e_opcional, merge, normalize, paths_opcionais, skeleton
from .comum import MISSING
from .dentes import (
    conceitos_parity_defect,
    matrix_integrity_defect,
    matriz_parity_defect,
    normalize_mapa_enums,
    seed_criterios,
)
from .legenda import apply_cluster_legend
from .lint import lint
from .reconcilia import (
    WINNER_KEYS,
    member_match,
    names_match,
    reconcile_conceitos,
    reconcile_decisao,
    reconcile_recomendacao,
)

# ── finaliza (D:2811-2833) ──────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class Finalizado:
    """The final analysis, the missing (non-optional) slots and the winner."""

    analysis: dict[str, Any]
    missing: tuple[str, ...]
    winner: Any


def finaliza(
    raw_analysis: Any, example: dict[str, Any], cluster_legend: dict[str, str]
) -> Finalizado:
    """raw → final analysis: coercion, numeric/winner reconciliation, lint and the
    anti-confabulation normalization (D:2811-2833). ``raw_analysis`` is not mutated."""
    out = lint(coerce(example, merge(skeleton(example), raw_analysis)))
    win = reconcile_decisao(out) or None
    reconcile_conceitos(out)
    reconcile_recomendacao(out)
    apply_cluster_legend(out, cluster_legend)
    normalize_mapa_enums(out)
    miss: list[str] = []
    out = normalize(out, miss)
    opcionais = paths_opcionais(example)
    return Finalizado(
        analysis=out,
        missing=tuple(p for p in miss if not e_opcional(p, opcionais)),
        winner=win,
    )


@dataclass(frozen=True, slots=True)
class Expectativas:
    """What the recipe schema declares (D:3852-3879)."""

    #: ``decisao.matriz`` declared → an empty decision is a defect and the slice fallback runs.
    matrix_expected: bool = False
    #: ``matriz_impacto[]`` with ``especialista`` → one row per panel member.
    matriz_expected: bool = False
    #: ``mapa_impactos`` declared → the crisis tooth runs.
    mapa_expected: bool = False


def expectativas_do_exemplo(example: dict[str, Any]) -> Expectativas:
    """D:3852-3879."""
    d_ex_top = example.get("decisao")
    matriz_impacto = example.get("matriz_impacto")
    return Expectativas(
        matrix_expected=isinstance(d_ex_top, dict) and bool(d_ex_top.get("matriz")),
        matriz_expected=isinstance(matriz_impacto, list)
        and any(isinstance(r, dict) and "especialista" in r for r in matriz_impacto),
        mapa_expected=isinstance(example.get("mapa_impactos"), list),
    )


def ondas(fragments: Sequence[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """First wave = fragments that define the winner; the rest after (D:3814-3815)."""
    first = [f for f in fragments if set(f) & set(WINNER_KEYS)]
    rest = [f for f in fragments if not (set(f) & set(WINNER_KEYS))]
    return first, rest


def pick_fragment(parsed: Any, fragment: dict[str, Any]) -> dict[str, Any]:
    """Only the requested top-level keys; wraps a single-section body when its keys match the
    schema (D:2487-2500)."""
    if not isinstance(parsed, dict):
        return {}
    picked = {k: parsed[k] for k in fragment if k in parsed}
    if picked:
        return picked
    if len(fragment) == 1:
        ((key, schema),) = fragment.items()
        if isinstance(schema, dict) and parsed and set(parsed) & set(schema):
            return {key: parsed}
    return {}


# ── prior focus (D:2635-2692, D:2756-2788, D:2912-2933) ─────────────────────────

SECTION_SOURCES: dict[str, tuple[str, ...]] = {
    "decisao": ("parallel-diverge", "converge-cluster", "converge-decision-matrix"),
    "brief": ("frame-challenge", "parallel-inquiry"),
    "conceitos": (
        "converge-cluster",
        "anonymous-peer-review",
        "parallel-inquiry",
        "converge-decision-matrix",
        "synthesis",
    ),
    "riscos": ("parallel-inquiry", "anonymous-peer-review", "converge-decision-matrix"),
    "recomendacao": ("converge-decision-matrix", "synthesis"),
    "titulo": ("frame-challenge", "synthesis"),
    "contexto_uma_linha": ("frame-challenge", "synthesis"),
}


def tem_foco(fragment: dict[str, Any]) -> bool:
    """Every key of the fragment is mapped in :data:`SECTION_SOURCES` (D:2779-2783).

    ``False`` is the legacy ``_sem_foco`` path, which LOGGED the full-prior fallback; the
    caller logs it (the domain does not)."""
    if not fragment or not all(k in SECTION_SOURCES for k in fragment):
        return False
    return bool({p for k in fragment for p in SECTION_SOURCES.get(k, ())})


def focused_prior(
    fragment: dict[str, Any],
    artifacts: Sequence[PhaseRecord],
    full_capped: str,
    *,
    focus: bool = True,
    max_chars: int = SYNTH_PRIOR_MAX_CHARS,
) -> str:
    """Prior of only the phases that feed the fragment's sections (D:2756-2788).

    ``focus`` is the legacy ``SYNTH_PRIOR_FOCUS`` switch; ``max_chars`` the
    ``SYNTH_PRIOR_MAX_CHARS`` cap."""
    if not focus or not tem_foco(fragment):
        return full_capped
    prims = {p for k in fragment for p in SECTION_SOURCES.get(k, ())}
    parts = [f"\n\n## {a.name}\n{a.text}" for a in artifacts if a.primitive in prims]
    return cap("".join(parts), max_chars) or full_capped


def foco_da_decisao(
    artifacts: Sequence[PhaseRecord],
    frag: dict[str, Any],
    capped_prior: str,
    *,
    focus: bool = True,
    max_chars: int = SYNTH_PRIOR_MAX_CHARS,
) -> str:
    """Input of ONE matrix row: raw contributions of the decision phase first (D:2912-2933)."""
    p5 = next((a for a in artifacts if a.primitive == "converge-decision-matrix"), None)
    if p5 is None:
        return focused_prior(frag, artifacts, capped_prior, focus=focus, max_chars=max_chars)
    partes = []
    if p5.contributions:
        cru = "\n\n".join(f"### {c.agent_name} ({c.role})\n{c.text}" for c in p5.contributions)
        partes.append(f"\n\n## {p5.name} — notas por lente (fonte primária)\n{cru}")
    partes.append(f"\n\n## {p5.name} (consolidado)\n{p5.text}")
    return cap("".join(partes), max_chars) or focused_prior(
        frag, artifacts, capped_prior, focus=focus, max_chars=max_chars
    )


# ── _ensure_decisao (D:2887-3082) ───────────────────────────────────────────────


def linha_aproveitavel(r: Any, n_cols: int) -> bool:
    """A matrix row that already came sound: name and n_cols cells in 1-5 (D:2887-2894)."""
    if not isinstance(r, dict) or not isinstance(r.get("ideia"), str):
        return False
    cels = r.get("celulas") or []
    return len(cels) == n_cols and all(isinstance(c, (int, float)) and 1 <= c <= 5 for c in cels)


def alvos_da_matriz(analysis: dict[str, Any], boas: list[Any]) -> list[str]:
    """Concepts that still need a row, capped at 6 (D:2897-2909)."""
    return [
        c["nome"]
        for c in (analysis.get("conceitos") or [])
        if isinstance(c, dict)
        and isinstance(c.get("nome"), str)
        and c["nome"] != MISSING
        and not any(names_match(c["nome"], r.get("ideia")) for r in boas)
    ][:6]


def entrada_de_ranking(linha: dict[str, Any], anterior: list[dict[str, Any]]) -> dict[str, Any]:
    """One ranking entry, inheriting impact/effort from the same-name row (D:3000-3010)."""
    entry: dict[str, Any] = {"ideia": linha.get("ideia"), "score": None, "vencedora": False}
    for pr in anterior:
        if not names_match(pr.get("ideia"), linha.get("ideia")):
            continue
        for k in ("impacto", "esforco"):
            if isinstance(pr.get(k), (int, float)):
                entry[k] = pr[k]
        break
    return entry


def ranking_derivado(matriz: list[Any], d_cur: dict[str, Any]) -> list[dict[str, Any]]:
    """One ranking entry per matrix row; score ``None``, filled by the reconciliation (D:2988)."""
    anterior = [r for r in (d_cur.get("ranking") or []) if isinstance(r, dict)]
    return [entrada_de_ranking(r, anterior) for r in matriz]


def criterios_da_decisao(d_ex: dict[str, Any], d_cur: dict[str, Any]) -> list[dict[str, Any]]:
    """Seeded canonical criteria, else the ones the analysis brought (D:3013-3019)."""
    return seed_criterios(d_ex) or [
        c
        for c in (d_cur.get("criterios") or [])
        if isinstance(c, dict) and isinstance(c.get("nome"), str) and c["nome"] != MISSING
    ]


def decisao_reconstruida(
    raw: dict[str, Any], criterios: list[Any], matriz: list[Any], d_cur: dict[str, Any]
) -> dict[str, Any]:
    """The decision section rebuilt over what ``raw`` had (D:3022-3034)."""
    decisao_bruta = raw.get("decisao")
    novo = dict(decisao_bruta) if isinstance(decisao_bruta, dict) else {}
    if criterios:
        novo["criterios"] = [dict(c) for c in criterios]
    novo["matriz"] = matriz
    novo["ranking"] = ranking_derivado(matriz, d_cur)
    return novo


@dataclass(frozen=True, slots=True)
class PlanoDaDecisao:
    """What the matrix slice fallback must ask (pure head of ``_ensure_decisao``)."""

    criterios: list[dict[str, Any]]
    n_cols: int
    boas: list[Any]
    alvos: list[str]
    lentes: str
    frag: dict[str, Any]
    d_cur: dict[str, Any] = field(default_factory=dict)


def plano_da_decisao(
    example: dict[str, Any], analysis: dict[str, Any], *, matrix_expected: bool
) -> PlanoDaDecisao | None:
    """``None`` when nothing is to be done (D:3054-3071). The caller computes the focus with
    :func:`foco_da_decisao` over ``plano.frag``."""
    if not matrix_expected or not matrix_integrity_defect(analysis, expected=True):
        return None
    d_ex = example.get("decisao") or {}
    row_ex = next((linha for linha in (d_ex.get("matriz") or []) if isinstance(linha, dict)), None)
    if row_ex is None:
        return None
    decisao_atual = analysis.get("decisao")
    d_cur: dict[str, Any] = decisao_atual if isinstance(decisao_atual, dict) else {}
    criterios = criterios_da_decisao(d_ex, d_cur)
    n_cols = len(criterios) or len(row_ex.get("celulas") or []) or 6
    boas = [r for r in (d_cur.get("matriz") or []) if linha_aproveitavel(r, n_cols)]
    alvos = alvos_da_matriz(analysis, boas)
    if not alvos and not boas:
        return None
    lentes = ", ".join(c["nome"] for c in criterios) if criterios else ""
    return PlanoDaDecisao(
        criterios=criterios,
        n_cols=n_cols,
        boas=boas,
        alvos=alvos,
        lentes=lentes,
        frag={"decisao": {"matriz": [row_ex]}},
        d_cur=d_cur,
    )


def aceita_linha_da_matriz(got: Any, nome: str, plano: PlanoDaDecisao) -> dict[str, Any] | None:
    """Accept ONE structured matrix row pinned to ``nome`` (D:2961-2985); ``total`` is reset."""
    rows = (got.get("decisao") or {}).get("matriz") if isinstance(got, dict) else None
    aceita = None
    for r in rows or []:
        if linha_aproveitavel(r, plano.n_cols) and names_match(r.get("ideia"), nome):
            aceita = r
            break
    if (
        aceita is None
        and isinstance(rows, list)
        and len(rows) == 1
        and linha_aproveitavel(rows[0], plano.n_cols)
    ):
        r = rows[0]
        conhecidos = [b.get("ideia") for b in plano.boas] + [
            a for a in plano.alvos if not names_match(a, nome)
        ]
        if not any(names_match(r.get("ideia"), n) for n in conhecidos):
            r["ideia"] = nome
            aceita = r
    if aceita is not None:
        aceita["total"] = None
    return aceita


def aplica_decisao(
    raw: dict[str, Any], plano: PlanoDaDecisao, novas: Sequence[dict[str, Any] | None]
) -> bool:
    """Merge the accepted rows into ``raw`` in place (D:3077-3081). ``False`` when the
    resulting matrix is empty (nothing changes); on ``True`` the caller re-runs :func:`finaliza`."""
    matriz = plano.boas + [r for r in novas if r is not None]
    if not matriz:
        return False
    raw["decisao"] = decisao_reconstruida(raw, plano.criterios, matriz, plano.d_cur)
    return True


# ── _ensure_parity (D:3085-3189) ────────────────────────────────────────────────


def cards_faltantes(analysis: dict[str, Any]) -> tuple[list[Any], list[Any], list[Any]]:
    """``(decision rows, names that have a card, missing ones capped at 6)`` (D:3130-3151)."""
    decisao_atual = analysis.get("decisao")
    d_sec: dict[str, Any] = decisao_atual if isinstance(decisao_atual, dict) else {}
    rows = [
        linha
        for linha in (d_sec.get("matriz") or [])
        if isinstance(linha, dict) and linha.get("ideia")
    ] or [r for r in (d_sec.get("ranking") or []) if isinstance(r, dict) and r.get("ideia")]
    have = [
        c.get("nome")
        for c in (analysis.get("conceitos") or [])
        if isinstance(c, dict) and c.get("nome")
    ]
    faltantes = [r["ideia"] for r in rows if not any(names_match(r["ideia"], n) for n in have)][:6]
    return rows, have, faltantes


@dataclass(frozen=True, slots=True)
class PlanoDaParidade:
    """What the one-card-per-concept repair must ask (pure head of ``_ensure_parity``)."""

    rows: list[Any]
    have: list[Any]
    faltantes: list[Any]
    frag: dict[str, Any]


def plano_da_paridade(example: dict[str, Any], analysis: dict[str, Any]) -> PlanoDaParidade | None:
    """D:3171-3180. The caller computes the focus with :func:`focused_prior` over ``frag``."""
    if not conceitos_parity_defect(analysis):
        return None
    card_example = next((c for c in (example.get("conceitos") or []) if isinstance(c, dict)), None)
    if card_example is None:
        return None
    rows, have, faltantes = cards_faltantes(analysis)
    return PlanoDaParidade(
        rows=rows, have=have, faltantes=faltantes, frag={"conceitos": [card_example]}
    )


def aceita_card(got: Any, nome: Any, plano: PlanoDaParidade) -> dict[str, Any] | None:
    """Accept the card of ONE concept pinned to ``nome`` (D:3107-3120)."""
    cards = got.get("conceitos") if isinstance(got, dict) else None
    aceito = None
    for c in cards or []:
        if isinstance(c, dict) and names_match(c.get("nome"), nome):
            aceito = c
            break
    if aceito is None and isinstance(cards, list) and len(cards) == 1:
        c = cards[0]
        conhecidos = plano.have + [
            r["ideia"] for r in plano.rows if not names_match(r["ideia"], nome)
        ]
        if isinstance(c, dict) and not any(names_match(c.get("nome"), n) for n in conhecidos):
            c["nome"] = nome
            aceito = c
    return aceito


def aplica_cards(raw: dict[str, Any], novos: Sequence[dict[str, Any] | None]) -> bool:
    """Append the accepted cards to ``raw["conceitos"]`` in place (D:3184-3189)."""
    aceitos = [c for c in novos if c is not None]
    if not aceitos:
        return False
    cards_brutos = raw.get("conceitos")
    base_cards: list[Any] = cards_brutos if isinstance(cards_brutos, list) else []
    raw["conceitos"] = base_cards + aceitos
    return True


# ── _ensure_matriz_parity (D:3192-3292) ─────────────────────────────────────────


def lentes_faltantes(
    analysis: dict[str, Any], member_names: Sequence[str]
) -> tuple[list[Any], list[str]]:
    """Rows already authored by a member, and the members without a row (D:3241-3257)."""
    atuais = [r for r in (analysis.get("matriz_impacto") or []) if isinstance(r, dict)]
    rows_ok = [
        r for r in atuais if any(member_match(r.get("especialista"), n) for n in member_names)
    ]
    faltantes = [
        n for n in member_names if not any(member_match(n, r.get("especialista")) for r in rows_ok)
    ]
    return rows_ok, faltantes


@dataclass(frozen=True, slots=True)
class PlanoDaMatrizDeImpacto:
    """Pure head of ``_ensure_matriz_parity``."""

    rows_ok: list[Any]
    faltantes: list[str]
    frag: dict[str, Any]


def plano_da_matriz_de_impacto(
    example: dict[str, Any],
    analysis: dict[str, Any],
    member_names: Sequence[str],
    *,
    matriz_expected: bool,
) -> PlanoDaMatrizDeImpacto | None:
    """D:3270-3278 (``example["matriz_impacto"]`` is a list whenever ``matriz_expected``)."""
    if not matriz_parity_defect(analysis, list(member_names), matriz_expected):
        return None
    row_example = next((r for r in example["matriz_impacto"] if isinstance(r, dict)), None)
    if row_example is None:
        return None
    rows_ok, faltantes = lentes_faltantes(analysis, member_names)
    return PlanoDaMatrizDeImpacto(
        rows_ok=rows_ok, faltantes=faltantes, frag={"matriz_impacto": [row_example]}
    )


def aceita_linha_da_lente(
    got: Any, nome: str, member_names: Sequence[str]
) -> dict[str, Any] | None:
    """Accept the impact row of ONE lens pinned to ``nome`` (D:3216-3231)."""
    linhas = got.get("matriz_impacto") if isinstance(got, dict) else None
    aceito = None
    for r in linhas or []:
        if isinstance(r, dict) and member_match(r.get("especialista"), nome):
            aceito = r
            break
    if aceito is None and isinstance(linhas, list) and len(linhas) == 1:
        r = linhas[0]
        outros = [n for n in member_names if n != nome]
        if isinstance(r, dict) and not any(member_match(r.get("especialista"), n) for n in outros):
            r["especialista"] = nome
            aceito = r
    return aceito


def aplica_matriz_de_impacto(
    raw: dict[str, Any],
    plano: PlanoDaMatrizDeImpacto,
    novos: Sequence[dict[str, Any] | None],
    member_names: Sequence[str],
) -> bool:
    """Rows in the panel order, one per member, into ``raw`` in place (D:3281-3292)."""
    aceitos = [r for r in novos if r is not None]
    if not (aceitos or plano.rows_ok):
        return False
    pool = plano.rows_ok + aceitos
    ordered = []
    for n in member_names:
        for r in pool:
            if member_match(r.get("especialista"), n):
                ordered.append(r)
                break
    raw["matriz_impacto"] = ordered
    return True


# ── _repara_headline (D:3625-3663) ──────────────────────────────────────────────


def headline_diverge(analysis: dict[str, Any], winner: Any) -> bool:
    """The recommendation headline names another concept than the matrix winner (D:3636-3643)."""
    sintese = analysis.get("sintese")
    headline = sintese.get("nome_da_recomendacao") if isinstance(sintese, dict) else None
    return bool(
        winner
        and isinstance(headline, str)
        and headline not in ("", MISSING)
        and not names_match(headline, winner)
    )


def onda_de_reparo_da_headline(example: dict[str, Any]) -> list[dict[str, Any]]:
    """The fragments re-structured by the headline repair (D:3648)."""
    return [{k: example[k]} for k in ("sintese", "plano") if k in example]
