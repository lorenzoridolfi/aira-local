"""Randomized parity of the pure deliverable core (W2) against the legacy v2 engine.

One-off, local-only tool. It imports the REAL legacy code (``apps/api-ai-squad-old/src/v2/engine``
``deliverable.py`` and ``verification.py``) and the v4 domain package
``app.modules.orchestration.domain.deliverable`` (stdlib-only, so the legacy interpreter can
import it), feeds both the same generated inputs and compares the outputs (return values,
in-place mutations, raised errors).

Run it with the LEGACY app's interpreter, from the repository root::

    apps/api-ai-squad-old/.venv/bin/python apps/api-ai-squad/scripts/legacy_deliverable_parity.py [N] [SEED]

``N`` is the number of cases per check (default 2000) and ``SEED`` the base seed (default 7).
The exit code is 1 when any check diverges; the first divergences are printed.

Inputs: random strings over a vocabulary of the tricky tokens the legacy regexes and
reconciliations look for (cluster ids, provenance tags, sizing chains, enums, JSON debris),
random JSON trees, the 7 real ``readout-*.context.json`` examples of the legacy skill with
random raw analyses shaped (and mis-shaped) after them, and a scripted fake LLM for the
``_ensure_*`` repairs. Nothing reaches an LLM; legacy telemetry is stubbed out.
"""

# A fuzz harness, not product code: its vocabulary is made of the confusable characters the
# legacy regexes parse (multiplication sign, en dash), it uses non-crypto PRNGs on purpose,
# keeps long literal rows and imports after putting both apps on ``sys.path``.
# ruff: noqa: RUF001, RUF005, S311, N812, E501, PLR0911, S112, E402

from __future__ import annotations

import copy
import importlib
import json
import logging
import random
import re
import sys
import traceback
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any

REPO = Path(__file__).resolve().parents[3]
LEGACY_ROOT = REPO / "apps" / "api-ai-squad-old"
sys.path.insert(0, str(LEGACY_ROOT / "src"))
sys.path.insert(0, str(REPO / "apps" / "api-ai-squad"))


def _load(module: str) -> Any:
    """A legacy module, untyped on purpose: the v4 type checker does not see the legacy code."""
    return importlib.import_module(module)


LC = _load("v2.config")
L = _load("v2.engine.deliverable")
LT = _load("v2.engine.timing")
LV = _load("v2.engine.verification")
_LM = _load("v2.engine.models")
PhaseArtifact = _LM.PhaseArtifact
PhaseContribution = _LM.PhaseContribution
LVerdict = _LM.Verdict
LClaim = _LM.VerdictClaim
LDim = _LM.VerdictDimension
LItem = _LM.VerdictItem

from app.modules.orchestration.domain.deliverable import cap as N_cap
from app.modules.orchestration.domain.deliverable import claims as N_claims
from app.modules.orchestration.domain.deliverable import coercao as N_co
from app.modules.orchestration.domain.deliverable import contexto as N_ctx
from app.modules.orchestration.domain.deliverable import dentes as N_d
from app.modules.orchestration.domain.deliverable import filtros as N_f
from app.modules.orchestration.domain.deliverable import fontes as N_fo
from app.modules.orchestration.domain.deliverable import json_tolerante as N_j
from app.modules.orchestration.domain.deliverable import legenda as N_leg
from app.modules.orchestration.domain.deliverable import lint as N_lint
from app.modules.orchestration.domain.deliverable import montagem as N_m
from app.modules.orchestration.domain.deliverable import reconcilia as N_r
from app.modules.orchestration.domain.deliverable import reparo as N_rep
from app.modules.orchestration.domain.deliverable import veredito as N_v
from app.modules.orchestration.domain.deliverable.artefatos import (
    PhaseContributionRecord,
    PhaseRecord,
)

LT.record = lambda **_: None  # legacy timing writes to data/; parity needs no telemetry
logging.disable(logging.CRITICAL)  # the legacy logs warnings the v4 domain leaves to the caller

EXAMPLES_DIR = LEGACY_ROOT / "crew_data" / "library" / "visual-artifacts"
EXAMPLES = {
    p.name: json.loads(p.read_text(encoding="utf-8"))
    for p in sorted(EXAMPLES_DIR.glob("readout-*.context.json"))
}

# ── generators ──────────────────────────────────────────────────────────────────

NOMES = [
    "Antifraude no PIX",
    "Onboarding digital",
    "Cashback progressivo",
    "Conceito A",
    "Conceito B",
    "Conceito E",
    "Mapa de Calor",
    "Mapa Calor",
    "Crédito B2B v1",
    "Crédito B2B v2",
    "Concierge PME",
    "Camada de dados",
    "Regulador / Compliance",
    "Regulador/Compliance",
    "Estrategista de Negócio",
    "Estrategista / Financeiro",
    "Analista de Mercado",
]
TOKENS = [
    "G1",
    "G2",
    "G2,",
    "G12 —",
    "G3:",
    "G9",
    "[fonte: setor-financeiro/bnpl.md]",
    "[fonte: setor-financeiro/pix.md]",
    "[fonte: d/a.md; fonte: d/b.md]",
    "[fonte: G2, partnership specialist]",
    "[fonte: texto da norma]",
    "[fonte:]",
    "[FONTE: x.md]",
    "[premissa: 1.000 × R$ 50 × 12]",
    "[premissa: 50 mil × 3,0% × R$ 3.000 × 30,0%]",
    "[premissa: 10 × 20]",
    "[premissa:]",
    "[PREMISSA: caixa alta]",
    "[premissa]:",
    "[hipótese]",
    "**[Fonte]:**",
    "R$ 600 mil",
    "R$ 4 milhões",
    "R$ 1,35 milhão",
    "R$ 4,5 bi",
    "80%",
    "4,5",
    "nota 3",
    "Cluster 1:",
    "(4)",
    "null",
    "Concepto",
    "sectorial",
    "canibalizaçao",
    "**Nome**",
    " ,",
    "  .",
    "\n",
    "\t",
    "não disponível",
    "alta",
    "media",
    "média",
    "baixa",
    "baixa-média",
    "imediato",
    "curto prazo",
    "medio-longo prazo",
    "Proativa",
    "Defensiva-Preventiva",
    "Monitoramento",
    "Agressiva",
    "x",
    "×",
    "—",
    "–",
    "-",
    "{",
    "}",
    '"',
    "\\",
    "```json",
    "Regulatório",
    "Setorial",
    "Cliente",
    "Crescimento",
    "Parceria",
    "Viabilidade",
    "e",
    "de",
    "o mercado cresce 12% ao ano",
    "bnpl",
]


def rstr(r: random.Random, n: int = 6) -> str:
    parts = [r.choice(TOKENS + NOMES) for _ in range(r.randint(0, n))]
    return r.choice([" ", "", ", ", " "]).join(parts)


def rscalar(r: random.Random) -> Any:
    return r.choice(
        [
            None,
            "",
            "   ",
            rstr(r),
            r.choice(NOMES),
            r.randint(-2, 120),
            round(r.uniform(0, 10), 2),
            True,
            False,
            str(r.randint(0, 100)),
            r.choice(["80%", "4,5", "nota 3 de 5", "não disponível"]),
        ]
    )


KEYS = [
    "titulo",
    "nome",
    "ideia",
    "conceito",
    "score",
    "total",
    "rank",
    "peso",
    "impacto",
    "esforco",
    "viabilidade",
    "celulas",
    "sizing",
    "justificativa",
    "racional",
    "principal",
    "criterios",
    "matriz",
    "ranking",
    "decisao",
    "conceitos",
    "recomendacao",
    "brief",
    "bastidores",
    "riscos",
    "por_conceito",
    "premissas_criticas",
    "mapa_impactos",
    "horizonte",
    "severidade",
    "probabilidade",
    "postura",
    "recomendacao_estrategica",
    "acoes_prioritarias",
    "especialista",
    "matriz_impacto",
    "_opcionais",
    "vencedora",
    "lentes",
    "eliminados",
    "motivo",
    "plano",
]


def rjson(r: random.Random, depth: int = 0) -> Any:
    k = r.random()
    if depth > 3 or k < 0.4:
        return rscalar(r)
    if k < 0.7:
        return [rjson(r, depth + 1) for _ in range(r.randint(0, 4))]
    return {r.choice(KEYS): rjson(r, depth + 1) for _ in range(r.randint(0, 5))}


def rshape(r: random.Random, ex: Any, depth: int = 0) -> Any:
    """A raw value shaped (and sometimes mis-shaped) after the example."""
    if r.random() < 0.08:
        return rjson(r, depth + 2)
    if isinstance(ex, dict):
        out = {k: rshape(r, v, depth + 1) for k, v in ex.items() if r.random() < 0.85}
        if r.random() < 0.1:
            out[r.choice(KEYS)] = rjson(r, depth + 2)
        return out
    if isinstance(ex, list):
        tmpl = ex[0] if ex else None
        if r.random() < 0.1:
            return rshape(r, tmpl, depth + 1)  # single item where a list is expected
        return [rshape(r, tmpl, depth + 1) for _ in range(r.randint(0, 5))]
    if isinstance(ex, bool):
        return r.choice([True, False, "sim", "não", 1, 0, None])
    if isinstance(ex, (int, float)):
        return r.choice(
            [r.randint(0, 6), r.randint(0, 120), str(r.randint(1, 5)), "80%", None, 4.5]
        )
    if isinstance(ex, str):
        return r.choice([rstr(r), ex, None, "", r.choice(NOMES), r.randint(0, 9)])
    return rscalar(r)


def decisao(r: random.Random) -> dict[str, Any]:
    nomes = r.sample(NOMES, r.randint(0, 5))
    ncrit = r.randint(0, 6)
    pesos = r.choice(["none", "all", "some"])
    criterios = []
    for i in range(ncrit):
        c: dict[str, Any] = {
            "nome": r.choice(["Cliente", "Crescimento", "Setorial", f"C{i}", "Nome do critério"])
        }
        if pesos == "all" or (pesos == "some" and r.random() < 0.5):
            c["peso"] = r.choice([1, 2, 3, "3", 0.5])
        criterios.append(c)
    matriz = []
    for n in nomes:
        row: dict[str, Any] = {
            "ideia": r.choice(
                [n, f"G{r.randint(1, 9)}, {n}", f"**{n}**", f"Cluster 1: {n}", f"{n} (4)"]
            ),
            "celulas": [
                r.choice([1, 2, 3, 4, 5, 5, 0, 8, None, "4"])
                for _ in range(r.choice([ncrit, ncrit, r.randint(0, 7)]))
            ],
            "total": r.choice([None, r.randint(0, 130), "vinte"]),
        }
        if r.random() < 0.3:
            row["justificativas"] = [rstr(r, 3) for _ in range(ncrit)]
        matriz.append(row)
    ranking = []
    for n in r.sample(nomes, len(nomes)) if r.random() < 0.8 else []:
        e: dict[str, Any] = {
            "ideia": n,
            "score": r.choice([None, r.randint(0, 100), "alto"]),
            "vencedora": r.random() < 0.4,
        }
        if r.random() < 0.6:
            e["impacto"] = r.randint(0, 100)
        if r.random() < 0.6:
            e["esforco"] = r.randint(0, 100)
        ranking.append(e)
    d: dict[str, Any] = {"criterios": criterios, "matriz": matriz, "ranking": ranking}
    if r.random() < 0.3:
        d["eliminados"] = [{"conceito": r.choice(NOMES), "motivo": rstr(r, 3)}]
    if r.random() < 0.1:
        d["ranking"] = rjson(r)
    return d


def analysis(r: random.Random) -> dict[str, Any]:
    a: dict[str, Any] = {}
    if r.random() < 0.85:
        a["decisao"] = decisao(r) if r.random() < 0.95 else rjson(r)
    if r.random() < 0.8:
        a["conceitos"] = [
            {
                "nome": r.choice(NOMES + [f"G2, {r.choice(NOMES)}", "", None]),
                "rank": r.choice([None, 1, 2, 3, "1"]),
                "score": r.choice([None, 10, 90]),
                "lentes": r.choice(
                    [
                        {},
                        {"cliente": 1, "setorial": 2},
                        {f"l{i}": 3 for i in range(r.randint(1, 6))},
                    ]
                ),
                "sizing": r.choice(
                    [
                        rstr(r, 4),
                        {"estimativa": rstr(r, 3)},
                        "R$ 600 mil [premissa: 1.000 × R$ 50 × 12]",
                        "R$ 4 milhões [premissa: 1.000 × R$ 50 × 12]",
                    ]
                ),
                "justificativa": rstr(r, 4),
            }
            for _ in range(r.randint(0, 5))
        ]
    if r.random() < 0.6:
        a["recomendacao"] = {
            "principal": rstr(r, 4),
            "racional": rstr(r, 5),
            "recomendados": [
                {
                    "conceito": r.choice([f"G{r.randint(1, 9)}, {n}" for n in NOMES] + NOMES),
                    "condicao": rstr(r, 2),
                }
                for _ in range(r.randint(0, 3))
            ],
            "descartados": [
                {"conceito": f"G{r.randint(1, 9)}: {r.choice(NOMES)}", "motivo": rstr(r, 2)}
                for _ in range(r.randint(0, 2))
            ],
            "plano_de_acao": [
                {"oportunidade": f"G{r.randint(1, 9)}, {r.choice(NOMES)}", "acao": rstr(r, 3)}
                for _ in range(r.randint(0, 3))
            ],
            "primeira_acao": {
                "acao": rstr(r, 3),
                "responsavel": rstr(r, 1),
                "recursos": rstr(r, 1),
            },
            "criterio_de_sucesso": {"hipotese": rstr(r, 3), "o_que_medir": rstr(r, 2)},
        }
    if r.random() < 0.3:
        a["recomendacao"] = rjson(r)
    if r.random() < 0.5:
        a["riscos"] = {
            "por_conceito": [
                {
                    "conceito": r.choice(NOMES),
                    "regulatorio": rstr(r, 2),
                    "mercado": r.choice([rstr(r, 2), {"risco": rstr(r, 2)}]),
                    "tecnico": rstr(r, 1),
                }
                for _ in range(r.randint(0, 3))
            ],
            "premissas_criticas": [rstr(r, 2) for _ in range(r.randint(0, 3))],
        }
    if r.random() < 0.4:
        a["mapa_impactos"] = [
            {
                "area": r.choice(["Regulatório", "", None, "Crédito"]),
                "horizonte": rstr(r, 2),
                "severidade": r.choice(
                    ["alta", "Alta, confiança", "baixa-média", "media", rstr(r, 1)]
                ),
                "probabilidade": r.choice(["alta", "media", "baixa", "?"]),
            }
            for _ in range(r.randint(0, 9))
        ]
    if r.random() < 0.4:
        a["recomendacao_estrategica"] = {
            "postura": r.choice(
                [
                    "Proativa",
                    "proativa (com ressalvas)",
                    "Agressiva",
                    "não disponível",
                    "",
                    None,
                    "Monitoramento e Proativa",
                ]
            ),
            "sintese_executiva": rstr(r, 3),
            "custo_de_inacao": rstr(r, 2),
            "acoes_prioritarias": [
                {
                    k: r.choice([rstr(r, 1), "", "não disponível", None])
                    for k in ("acao", "responsavel", "prazo", "esforco")
                }
                for _ in range(r.randint(0, 6))
            ],
        }
    if r.random() < 0.4:
        a["matriz_impacto"] = [
            {"especialista": r.choice(NOMES + ["(Inferido da Deliberação)", None])}
            for _ in range(r.randint(0, 5))
        ]
    for k in ("titulo", "brief", "bastidores", "sintese", "veredito", "plano"):
        if r.random() < 0.3:
            a[k] = (
                rjson(r)
                if r.random() < 0.3
                else (
                    {
                        "nome_da_recomendacao": r.choice(NOMES),
                        "racional": rstr(r, 3),
                        "riscos": [rstr(r, 2), {"risco": rstr(r, 2)}],
                        "opcao_recomendada": rstr(r, 2),
                        "x": rstr(r, 3),
                    }
                    if k != "titulo"
                    else rstr(r, 4)
                )
            )
    return a


PRIMS = [
    "parallel-diverge",
    "converge-cluster",
    "converge-decision-matrix",
    "frame-challenge",
    "parallel-inquiry",
    "anonymous-peer-review",
    "synthesis",
    "round-robin",
]


def artifacts(r: random.Random) -> tuple[list[Any], list[PhaseRecord]]:
    legacy, novo = [], []
    for i in range(r.randint(0, 6)):
        linhas = []
        for _ in range(r.randint(0, 8)):
            nome = r.choice(NOMES)
            linhas.append(
                r.choice(
                    [
                        f"### {nome}",
                        f"**id:** G{r.randint(1, 9)}",
                        f"## G{r.randint(1, 9)}, {nome}",
                        f"## G{r.randint(1, 9)} — {nome}  ",
                        f"#### {nome}   ",
                        rstr(r, 5),
                        f"NOTA {r.choice(NOMES)} — {nome}: {r.randint(1, 5)}",
                    ]
                )
            )
        text = "\n".join(linhas)
        contribs = [
            (r.choice(NOMES), r.choice(["lente", "crítico"]), rstr(r, 4), r.random() < 0.9)
            for _ in range(r.randint(0, 3))
        ]
        kw: dict[str, Any] = dict(
            phase_id=f"p{i}",
            name=r.choice([f"Fase {i}", "", "Síntese Executiva"]),
            primitive=r.choice(PRIMS),
            text=text,
            contributors_ok=r.randint(0, 3),
            contributors_total=r.randint(0, 4),
            phase_ok=r.random() < 0.85,
            artifact=r.choice(["", f"0{i}-fase"]),
        )
        legacy.append(
            PhaseArtifact(
                **kw,
                contributions=[
                    PhaseContribution(agent_slug="s", agent_name=a, role=ro, text=t, ok=ok)
                    for a, ro, t, ok in contribs
                ],
            )
        )
        novo.append(
            PhaseRecord(
                **kw,
                contributions=tuple(
                    PhaseContributionRecord(agent_name=a, role=ro, text=t, agent_slug="s", ok=ok)
                    for a, ro, t, ok in contribs
                ),
            )
        )
    return legacy, novo


# ── harness ─────────────────────────────────────────────────────────────────────

RESULTS: dict[str, tuple[int, int]] = {}
FAILS: list[str] = []


def outcome(fn: Callable[[], Any]) -> Any:
    try:
        return ("ok", fn())
    except Exception as exc:  # the error itself is compared
        return ("err", type(exc).__name__, str(exc))


def check(name: str, n: int, seed: int, case: Callable[[random.Random], tuple[Any, Any]]) -> None:
    ok = 0
    for i in range(n):
        r = random.Random(f"{seed}|{name}|{i}")
        try:
            a, b = case(r)
        except Exception:
            a, b = "harness-error", traceback.format_exc()
        if a == b:
            ok += 1
        elif len(FAILS) < 25:
            FAILS.append(f"[{name} #{i}]\n legacy={a!r:.600}\n v4    ={b!r:.600}")
    RESULTS[name] = (ok, n)


def set_caps(section: int, total: int, focus: bool = True) -> None:
    LC.SYNTH_PRIOR_SECTION_MAX_CHARS = section
    LC.SYNTH_PRIOR_MAX_CHARS = total
    LC.SYNTH_PRIOR_FOCUS = focus


# ── cases ───────────────────────────────────────────────────────────────────────


def case_extract_json(r: random.Random) -> tuple[Any, Any]:
    body = json.dumps(rjson(r), ensure_ascii=r.random() < 0.5)
    if not body.startswith("{"):
        body = json.dumps({"x": rjson(r), "q": rstr(r)}, ensure_ascii=False)
    if r.random() < 0.3:
        body = re.sub(r"([}\]])", r",\1", body, count=r.randint(1, 3))
    if r.random() < 0.2:
        body = body[: r.randint(0, len(body))]
    pre = r.choice(["", "```json\n", "```\n", "Segue:\n", rstr(r, 3)])
    pos = r.choice(["", "\n```", "\nEspero ter ajudado.", rstr(r, 3)])
    text = pre + body + pos
    return outcome(lambda: L._extract_json(text)), outcome(lambda: N_j.extract_json(text))


def case_cap_prior(r: random.Random) -> tuple[Any, Any]:
    nomes = [f"Fase {i}" for i in range(r.randint(0, 7))]
    text = "".join(
        f"\n## {n}\n" + "## Resumo\n".join(rstr(r, 40) for _ in range(r.randint(1, 4)))
        for n in nomes
    )
    sec, tot = r.randint(10, 600), r.randint(10, 2500)
    secoes = r.choice([None, nomes, nomes[:2], ["Fase 1", "", "(x)"]])
    set_caps(sec, tot)
    a = L._cap_prior(text, secoes)
    b = N_cap.cap_prior(text, secoes, section_max_chars=sec, max_chars=tot)
    c_l = LV.corpus_para_grounding(text, secoes)
    c_n = N_v.corpus_para_grounding(text, secoes, section_max_chars=sec, max_chars=tot)
    return (a, c_l), (b, c_n)


def case_coerce(r: random.Random) -> tuple[Any, Any]:
    ex = r.choice(list(EXAMPLES.values())) if r.random() < 0.6 else rjson(r)
    raw = rshape(r, ex) if r.random() < 0.8 else rjson(r)
    key = r.choice([None, *KEYS])
    chave, caminho = r.choice(["", "nome", "ideia"]), r.choice(["", "decisao.criterios", "x"])
    ml: list[str] = []
    mn: list[str] = []
    a = (
        L._skeleton(ex),
        L._merge(L._skeleton(ex), raw),
        L._coerce(ex, raw, key),
        L._normalize(L._coerce(ex, raw), ml),
        ml,
        L._lint(raw, chave, caminho),
        L._is_empty(raw),
        L._coerce_num(raw),
    )
    b = (
        N_co.skeleton(ex),
        N_co.merge(N_co.skeleton(ex), raw),
        N_co.coerce(ex, raw, key),
        N_co.normalize(N_co.coerce(ex, raw), mn),
        mn,
        N_lint.lint(raw, chave, caminho),
        N_co.is_empty(raw),
        N_co.coerce_num(raw),
    )
    return a, b


def raw_de(r: random.Random, ex: dict[str, Any]) -> dict[str, Any]:
    raw = rshape(r, ex)
    return raw if isinstance(raw, dict) else {}


def case_finaliza(r: random.Random) -> tuple[Any, Any]:
    _nome, ex = r.choice(list(EXAMPLES.items()))
    raw = raw_de(r, ex)
    if "decisao" in ex and r.random() < 0.5:
        raw["decisao"] = decisao(r)
    if "conceitos" in ex and r.random() < 0.5:
        raw["conceitos"] = analysis(r).get("conceitos", [])
    legenda = {str(r.randint(1, 9)): r.choice(NOMES) for _ in range(r.randint(0, 3))}
    raw_l, raw_n = copy.deepcopy(raw), copy.deepcopy(raw)
    a = L._finaliza(raw_l, ex, legenda)
    f = N_m.finaliza(raw_n, ex, legenda)
    return (a[0], a[1], a[2], raw_l), (f.analysis, list(f.missing), f.winner, raw_n)


def case_reconcile(r: random.Random) -> tuple[Any, Any]:
    a0 = analysis(r)
    la, na = copy.deepcopy(a0), copy.deepcopy(a0)
    wl = outcome(lambda: L._reconcile_decisao(la))
    wn = outcome(lambda: N_r.reconcile_decisao(na))
    cl = outcome(lambda: L._reconcile_conceitos(la))
    cn = outcome(lambda: N_r.reconcile_conceitos(na))
    rl = outcome(lambda: L._reconcile_recomendacao(la))
    rn = outcome(lambda: N_r.reconcile_recomendacao(na))
    return (
        (wl, cl, rl, la, outcome(lambda: L._winner_name(la))),
        (wn, cn, rn, na, outcome(lambda: N_r.winner_name(na))),
    )


def case_names(r: random.Random) -> tuple[Any, Any]:
    x = r.choice(NOMES + [rstr(r, 3), None, 3])
    y = r.choice(NOMES + [rstr(r, 3), None])
    return (L._names_match(x, y), L._member_match(x, y)), (
        N_r.names_match(x, y),
        N_r.member_match(x, y),
    )


def case_legend(r: random.Random) -> tuple[Any, Any]:
    la_, na_ = artifacts(r)
    legl, legn = L._cluster_legend(la_), N_leg.cluster_legend(na_)
    a0 = analysis(r)
    a0["titulo"] = rstr(r, 5)
    a0["brief"] = {"x": rstr(r, 4), "y": 3}
    a0["bastidores"] = {"z": rstr(r, 4)}
    leg = (
        legl
        if r.random() < 0.6
        else {str(r.randint(1, 12)): r.choice(NOMES) for _ in range(r.randint(0, 4))}
    )
    la, na = copy.deepcopy(a0), copy.deepcopy(a0)
    L._apply_cluster_legend(la, leg)
    N_leg.apply_cluster_legend(na, leg)
    t = rstr(r, 6)
    return (legl, la, L._cluster_id_sub(t, leg)), (legn, na, N_leg.cluster_id_sub(t, leg))


def case_teeth(r: random.Random) -> tuple[Any, Any]:
    a0 = analysis(r)
    if r.random() < 0.3:
        a0 = rjson(r) if isinstance(rjson(r), dict) else a0
    exp = r.random() < 0.5
    members = r.sample(NOMES, r.randint(0, 4))
    inj = r.choice([None, set(), {"bnpl.md"}, {"setor-financeiro/pix.md", "a.md"}])
    disco = r.choice([None, set(), {"bnpl.md", "pix.md", "setor-financeiro/pix.md", "x.md"}])
    la, na = copy.deepcopy(a0), copy.deepcopy(a0)
    out_l = (
        outcome(lambda: L._matrix_integrity_defect(la, expected=exp)),
        outcome(lambda: L._normalize_mapa_enums(la)),
        outcome(lambda: L._mapa_integrity_defect(la, exp)),
        outcome(lambda: L._matriz_parity_defect(la, members, exp)),
        outcome(lambda: L._conceitos_parity_defect(la)),
        outcome(lambda: L._fonte_defect(la, inj, disco)),
        outcome(lambda: L._sizing_premissa_avisos(la)),
        outcome(lambda: L._seed_criterios(la.get("decisao"))),
        la,
    )
    out_n = (
        outcome(lambda: N_d.matrix_integrity_defect(na, expected=exp)),
        outcome(lambda: N_d.normalize_mapa_enums(na)),
        outcome(lambda: N_d.mapa_integrity_defect(na, exp)),
        outcome(lambda: N_d.matriz_parity_defect(na, members, exp)),
        outcome(lambda: N_d.conceitos_parity_defect(na)),
        outcome(lambda: N_d.fonte_defect(na, inj, disco)),
        outcome(lambda: N_d.sizing_premissa_avisos(na)),
        outcome(lambda: N_d.seed_criterios(na.get("decisao"))),
        na,
    )
    return out_l, out_n


TITULOS = L._titulos_do_disco()


def case_claims_fontes(r: random.Random) -> tuple[Any, Any]:
    a0 = analysis(r)
    la_, na_ = artifacts(r)
    meta = {"squad": rstr(r, 1), "question": rstr(r, 3)}
    titulos = (
        TITULOS
        if r.random() < 0.7
        else {"bnpl.md": "Setor Financeiro — BNPL e Pix", "pix.md": "Pix - Parcelado"}
    )
    orig = L._titulos_do_disco
    L._titulos_do_disco = lambda: titulos
    try:
        inv_l = L._inventario_de_fontes(a0, la_)
    finally:
        L._titulos_do_disco = orig
    return (
        (
            outcome(lambda: L._extract_claims(a0)),
            outcome(lambda: L._projection(meta, a0)),
            outcome(lambda: L._legenda_da_matriz(a0.get("decisao"))),
            inv_l,
        ),
        (
            outcome(lambda: N_claims.extract_claims(a0)),
            outcome(lambda: N_claims.projection(meta, a0)),
            outcome(lambda: N_claims.legenda_da_matriz(a0.get("decisao"))),
            N_fo.inventario_de_fontes(a0, na_, titulos),
        ),
    )


def case_filters(r: random.Random) -> tuple[Any, Any]:
    v = r.choice([rstr(r, 8), 3, None, ["x"], " " * r.randint(0, 40) + rstr(r, 2)])
    crit = r.choice(
        [
            None,
            "x",
            [{"nome": r.choice(TOKENS + NOMES)} for _ in range(r.randint(0, 7))],
            [r.choice(NOMES) for _ in range(3)],
        ]
    )
    t = rstr(r, 3)
    dossie = r.choice(["setor-financeiro", ""])
    return (
        (
            L._clean_refs(v),
            L._committee_order(crit),
            L._rotulo_de_fonte(t, TITULOS),
            L._refs_da_citacao(t),
            L._rotulo_do_filename(t),
            L._rotulo_curto(t, dossie),
        ),
        (
            N_f.clean_refs(v),
            N_f.committee_order(crit),
            N_fo.rotulo_de_fonte(t, TITULOS),
            N_fo.refs_da_citacao(t),
            N_fo.rotulo_do_filename(t),
            N_fo.rotulo_curto(t, dossie),
        ),
    )


class _FixedDT:
    value = datetime(2026, 1, 1, tzinfo=UTC)

    @classmethod
    def now(cls, tz: Any = None) -> datetime:
        return cls.value


def case_context(r: random.Random) -> tuple[Any, Any]:
    la_, na_ = artifacts(r)
    members = r.sample(NOMES, r.randint(0, 8))
    now = datetime(
        r.randint(2020, 2030),
        r.randint(1, 12),
        r.randint(1, 28),
        r.randint(0, 23),
        r.randint(0, 59),
        tzinfo=UTC,
    )
    _FixedDT.value = now
    orig_dt = L.datetime
    L.datetime = _FixedDT
    try:
        squad = SimpleNamespace(name=rstr(r, 1), orchestrator_title=rstr(r, 1))
        meta_l = L._build_meta(squad, "desafio", members)
    finally:
        L.datetime = orig_dt
    meta_n = N_ctx.build_meta(
        squad_name=squad.name,
        orchestrator_title=squad.orchestrator_title,
        challenge="desafio",
        member_names=members,
        now=now,
    )
    pok, ptot = r.randint(0, 5), r.randint(0, 6)
    sf, gfr = r.random() < 0.3, r.choice(["", "reprovado no quality-gate: X"])
    deg_l = L._degradacao(la_, pok, ptot, synth_failed=sf, gate_fail_reason=gfr)
    deg_n = N_ctx.degradacao(na_, pok, ptot, synth_failed=sf, gate_fail_reason=gfr)
    a0 = analysis(r)
    missing = [rstr(r, 1) for _ in range(r.randint(0, 3))]
    orig = L._titulos_do_disco
    L._titulos_do_disco = lambda: TITULOS
    try:
        ctx_l = L._contexto_do_template(
            SimpleNamespace(analysis=a0, artifacts=la_, missing=missing),
            meta=meta_l,
            degraded=deg_l[0],
            motivos=deg_l[1],
            gate_fail_reason=gfr,
            panel_ok=pok,
            panel_total=ptot,
        )
    finally:
        L._titulos_do_disco = orig
    ctx_n = N_ctx.contexto_do_template(
        analysis=a0,
        artifacts=na_,
        missing=missing,
        meta=meta_n,
        degraded=deg_n[0],
        motivos=deg_n[1],
        gate_fail_reason=gfr,
        panel_ok=pok,
        panel_total=ptot,
        titulos=TITULOS,
    )
    ex = r.choice(list(EXAMPLES.values())) if r.random() < 0.7 else rjson(r)
    if not isinstance(ex, dict):
        ex = {"a": ex}
    frag = r.choice(L._fragmentos_do_exemplo(ex) or [{}])
    parsed = r.choice([rjson(r), {k: rjson(r) for k in list(frag)[:1]}, {"x": 1}, None])
    full = rstr(r, 10)
    sec, tot, focus = r.randint(10, 400), r.randint(10, 3000), r.random() < 0.8
    set_caps(sec, tot, focus)
    return (
        (
            meta_l,
            deg_l,
            ctx_l,
            L._fragmentos_do_exemplo(ex),
            L._pick_fragment(parsed, frag),
            L._focused_prior(frag, la_, full),
            L._foco_da_decisao(la_, frag, full),
            sum(a.contributors_ok for a in la_),
            sum(a.contributors_total for a in la_),
        ),
        (
            meta_n,
            deg_n,
            ctx_n,
            N_ctx.fragmentos_do_exemplo(ex),
            N_m.pick_fragment(parsed, frag),
            N_m.focused_prior(frag, na_, full, focus=focus, max_chars=tot),
            N_m.foco_da_decisao(na_, frag, full, focus=focus, max_chars=tot),
            *N_ctx.painel(na_),
        ),
    )


# ── verdict ─────────────────────────────────────────────────────────────────────

DIMS = [
    "Aderência ao briefing",
    "Clareza: o texto",
    "Consistencia interna",
    "Rastreabilidade",
    "X",
    "Acionabilidade",
]
RUBRICAS = [
    None,
    "",
    "| Dimensão | Como | Severidade se violada |\n|---|---|---|\n| Aderência ao briefing | ... | alta |\n| Rastreabilidade | x | média |\n| Clareza | y | BAIXA |",
    "| " + "d" * 210 + " | x | alta |\n| A | b | media |\n| A | c | baixa |",
]


def rdim(r: random.Random) -> tuple[Any, Any]:
    kw = dict(
        dimensao=r.choice(DIMS),
        status=r.choice(["ok", "falha", "ressalva", "não avaliado", "nao avaliado", "OK ", "?"]),
        observacao=r.choice(["", rstr(r, 2)]),
    )
    return LDim(**kw), N_v.VerdictDimension(**kw)


def ritem(r: random.Random) -> tuple[Any, Any]:
    kw = dict(
        severidade=r.choice(["alta", "media", "baixa", "ALTA ", ""]),
        item=rstr(r, 2),
        citacao=r.choice(["", "o mercado cresce 12% ao ano", rstr(r, 3), "bnpl cresce"]),
    )
    return LItem(**kw), N_v.VerdictItem(**kw)


def rverdict(r: random.Random) -> tuple[Any, N_v.Verdict]:
    dims = [rdim(r) for _ in range(r.randint(0, 4))]
    itens = [ritem(r) for _ in range(r.randint(0, 4))]
    kw: dict[str, Any] = dict(
        veredito=r.choice(["pass", "fail", "pass-com-ressalvas", ""]),
        itens_rebaixados=r.randint(0, 2),
        citacoes_conferiveis=r.choice([None, 0, 2]),
        claims_rebaixadas_por_corte=r.randint(0, 1),
    )
    return (
        LVerdict(dimensoes=[d[0] for d in dims], itens=[i[0] for i in itens], **kw),
        N_v.Verdict(dimensoes=tuple(d[1] for d in dims), itens=tuple(i[1] for i in itens), **kw),
    )


def case_verdict(r: random.Random) -> tuple[Any, Any]:
    rub = r.choice(RUBRICAS)
    sev = r.choice([None, LV._severidade_das_dimensoes(rub), {"clareza": "baixa"}])
    vl, vn = rverdict(r)
    as_dict = r.random() < 0.3
    dl = [d.model_dump() for d in vl.dimensoes] if as_dict else vl.dimensoes
    il = [i.model_dump() for i in vl.itens] if as_dict else vl.itens
    dn = [d.model_dump() for d in vn.dimensoes] if as_dict else vn.dimensoes
    in_ = [i.model_dump() for i in vn.itens] if as_dict else vn.itens
    votes = [r.choice(["pass", "fail", "pass-com-ressalvas", "x"]) for _ in range(r.randint(1, 5))]
    parsed: dict[str, Any] = r.choice(
        [
            {
                "veredito": " PASS ",
                "dimensoes": [d.model_dump() for d in vl.dimensoes] + [{"dimensao": ""}, "x"],
                "itens": [i.model_dump() for i in vl.itens] + [{"item": " "}],
            },
            {},
            {"dimensoes": None},
        ]
    )
    nome = r.choice(DIMS + [rstr(r, 2)])
    return (
        (
            LV.norm_dimensao(nome),
            LV._severidade_das_dimensoes(rub),
            LV._dimensoes_da_rubrica(rub),
            LV.derive_verdict(dl, il, LV.VERDICT_RULES, sev),
            LV._majority(votes),
            LV._to_verdict(parsed).model_dump(),
        ),
        (
            N_v.norm_dimensao(nome),
            N_v.severidade_das_dimensoes(rub),
            N_v.dimensoes_da_rubrica(rub),
            N_v.derive_verdict(dn, in_, N_v.VERDICT_RULES, sev),
            N_v.majority(votes),
            N_v.to_verdict(parsed).model_dump(),
        ),
    )


def case_verdict_flow(r: random.Random) -> tuple[Any, Any]:
    samples = [rverdict(r) for _ in range(r.randint(1, 4))]
    corpus = r.choice(["o mercado de bnpl cresce 12% ao ano no brasil", rstr(r, 20), ""])
    rl = [LV._rebaixa_acusacao_sem_lastro(copy.deepcopy(s[0]), corpus) for s in samples]
    rn = [N_v.rebaixa_acusacao_sem_lastro(s[1], corpus) for s in samples]
    rub = r.choice(RUBRICAS)
    sev = {LV.norm_dimensao(d): "alta" for d in LV.CANONICAL_DIMENSIONS}
    sev.update(LV._severidade_das_dimensoes(rub))
    perdidas = [rstr(r, 1) for _ in range(r.randint(0, 2))]
    relidas = r.randint(0, 1)
    cl = LV._consolida_amostras(
        [copy.deepcopy(v) for v in rl], perdidas, relidas, LV.VERDICT_RULES, sev
    )
    cn = N_v.consolida_amostras(rn, perdidas, relidas, N_v.VERDICT_RULES, sev)
    # grounding accusation over a cut corpus
    fases = [f"Fase {i}" for i in range(r.randint(1, 5))]
    art_text = "".join(
        f"\n## {f}\n"
        + rstr(r, 60)
        + " o mercado de bnpl cresce muito rapido entre empresas pequenas brasileiras"
        for f in fases
    )
    graded_kw = [
        dict(
            claim=r.choice(
                ["o mercado de bnpl cresce muito rapido entre empresas pequenas", rstr(r, 4)]
            ),
            suporte=r.choice(["suportada", "parcial", "sem-lastro"]),
            fonte="",
        )
        for _ in range(r.randint(0, 4))
    ]
    sec, tot = r.randint(20, 300), r.randint(50, 1500)
    set_caps(sec, tot)
    secoes = r.choice([None, fases])
    gl = copy.deepcopy(cl)
    gl.claims = [LClaim(**k) for k in graded_kw]
    if gl.claims:
        LV._acusa_claims(gl, gl.claims, art_text, secoes)
    gn = N_v.aplica_grounding(
        cn,
        [N_v.VerdictClaim(**k) for k in graded_kw],
        art_text,
        secoes,
        section_max_chars=sec,
        max_chars=tot,
    )
    gl.veredito = LV.derive_verdict(gl.dimensoes, gl.itens, LV.VERDICT_RULES, sev)
    gn = N_v.finaliza_veredito(gn, N_v.VERDICT_RULES, sev)
    claim = r.choice(graded_kw)["claim"] if graded_kw else rstr(r, 4)
    cut = art_text[: r.randint(0, len(art_text))]
    reb = r.random() < 0.5
    return (
        (
            [v.model_dump() for v in rl],
            cl.model_dump(),
            gl.model_dump(),
            LV._o_corte_escondeu(claim, art_text, cut),
            LV._citacao_confere(claim, LV._norm_txt(corpus)),
            LV._item_sem_lastro(claim, rebaixado=reb).model_dump(),
        ),
        (
            [v.model_dump() for v in rn],
            cn.model_dump(),
            gn.model_dump(),
            N_v.o_corte_escondeu(claim, art_text, cut),
            N_v.citacao_confere(claim, N_v.norm_txt(corpus)),
            N_v.item_sem_lastro(claim, rebaixado=reb).model_dump(),
        ),
    )


def case_reparo(r: random.Random) -> tuple[Any, Any]:
    vl, _ = rverdict(r)
    v: Any = (
        vl.model_dump()
        if r.random() < 0.8
        else r.choice([None, {}, {"itens": ["x", {"severidade": "alta"}]}])
    )
    if v and r.random() < 0.5:
        for d in v.get("dimensoes") or []:
            d["severidade"] = r.choice(["", "alta", "media"])
    defects = [r.choice(["", rstr(r, 2)]) for _ in range(4)]
    itens = (v or {}).get("itens") or []
    mot_l = L._motivos_de_dimensao(v)
    return (
        (
            L._itens_alta(v),
            L._conta_altas(v),
            mot_l,
            L._instrucoes_de_reparo(
                itens,
                mot_l,
                matrix_defect=defects[0],
                parity_defect=defects[1],
                mapa_defect=defects[2],
                fonte_defect=defects[3],
            ),
            L._motivo_da_reprovacao(v, defects[0], defects[2], defects[3]),
        ),
        (
            N_rep.itens_alta(v),
            N_rep.conta_altas(v),
            N_rep.motivos_de_dimensao(v),
            N_rep.instrucoes_de_reparo(
                itens,
                N_rep.motivos_de_dimensao(v),
                matrix_defect=defects[0],
                parity_defect=defects[1],
                mapa_defect=defects[2],
                fonte_defect=defects[3],
            ),
            N_rep.motivo_da_reprovacao(v, defects[0], defects[2], defects[3]),
        ),
    )


# ── the _ensure_* repairs with a scripted fake LLM ──────────────────────────────

_PIN_RE = re.compile(r"(?:conceito|lente) «(.+?)»")


def fake_answer(seed: str, nome: str, attempt: int, kind: str, n_cols: int) -> str:
    r = random.Random(f"{seed}|{kind}|{nome}|{attempt}")
    if r.random() < 0.15:
        return "desculpe, não consegui"
    variante = r.choice([nome, nome, f"{nome} renovado", r.choice(NOMES)])
    if kind == "decisao":
        rows = [
            {
                "ideia": variante,
                "celulas": [
                    r.choice([1, 2, 3, 4, 5, 5, 4, 0])
                    for _ in range(r.choice([n_cols, n_cols, n_cols + 1]))
                ],
                "total": 99,
            }
            for _ in range(r.choice([1, 1, 2, 0]))
        ]
        body: Any = {"decisao": {"matriz": rows}}
    elif kind == "card":
        body = {
            "conceitos": [
                {"nome": variante, "justificativa": rstr(r, 2), "rank": 2}
                for _ in range(r.choice([1, 1, 2, 0]))
            ]
        }
    else:
        body = {
            "matriz_impacto": [
                {"especialista": variante, "impacto": rstr(r, 2)}
                for _ in range(r.choice([1, 1, 2]))
            ]
        }
    if r.random() < 0.15:
        body = body[next(iter(body))]  # section body without its top key
    return "```json\n" + json.dumps(body, ensure_ascii=False) + "\n```"


class FakeProvider:
    def __init__(self, seed: str, kind: str, n_cols: int) -> None:
        self.seed, self.kind, self.n_cols = seed, kind, n_cols
        self.tries: dict[str, int] = {}

    def complete(self, system: str, user: str, **_: Any) -> str:
        nome = _PIN_RE.findall(user)[-1]
        self.tries[nome] = self.tries.get(nome, 0) + 1
        return fake_answer(self.seed, nome, self.tries[nome], self.kind, self.n_cols)


def structure(provider: FakeProvider, frag: dict[str, Any], nome: str) -> dict[str, Any]:
    """v4 side of ``_structure_fragment``: 2 attempts, lenient parse, pick."""
    for _attempt in (1, 2):
        try:
            picked = N_m.pick_fragment(
                N_j.extract_json(provider.complete("", f"conceito «{nome}»")), frag
            )
        except Exception:
            continue
        if picked:
            return picked
    return {}


def case_ensure(r: random.Random) -> tuple[Any, Any]:
    _nome_ex, ex = r.choice(
        [
            (k, v)
            for k, v in EXAMPLES.items()
            if "decisao" in v or "conceitos" in v or "matriz_impacto" in v
        ]
    )
    raw = raw_de(r, ex)
    if "decisao" in ex and r.random() < 0.7:
        raw["decisao"] = decisao(r)
    if "conceitos" in ex:
        raw["conceitos"] = [{"nome": n} for n in r.sample(NOMES, r.randint(0, 4))]
    members = r.sample(NOMES, r.randint(1, 5))
    seed = f"{r.random()}"
    la_, _na = artifacts(r)
    exp = N_m.expectativas_do_exemplo(ex)
    exp_l = (
        isinstance(ex.get("decisao"), dict) and bool(ex["decisao"].get("matriz")),
        isinstance(ex.get("matriz_impacto"), list)
        and any(isinstance(x, dict) and "especialista" in x for x in ex["matriz_impacto"]),
    )
    # legacy
    raw_l = copy.deepcopy(raw)
    m = L._Montagem(
        example=ex,
        artifacts=la_,
        capped_prior="PRIOR",
        challenge="c",
        member_names=members,
        session_id="",
        usage_id=None,
        synth_provider=None,
        cluster_legend={},
        raw=raw_l,
    )
    m.matrix_expected, m.matriz_expected = exp_l
    m.finaliza()
    n_cols_hint = (
        len(
            L._criterios_da_decisao(
                ex.get("decisao") or {},
                m.analysis.get("decisao") if isinstance(m.analysis.get("decisao"), dict) else {},
            )
        )
        or 6
    )
    m.synth_provider = FakeProvider(seed, "decisao", n_cols_hint)
    L._ensure_decisao(m)
    m.synth_provider = FakeProvider(seed, "card", 0)
    L._ensure_parity(m)
    m.synth_provider = FakeProvider(seed, "lente", 0)
    L._ensure_matriz_parity(m)
    out_l = (m.raw, m.analysis, m.missing, m.winner)
    # v4
    raw_n = copy.deepcopy(raw)
    prov_d = FakeProvider(seed, "decisao", n_cols_hint)
    prov_c = FakeProvider(seed, "card", 0)
    prov_l = FakeProvider(seed, "lente", 0)
    fin = N_m.finaliza(raw_n, ex, {})
    plano = N_m.plano_da_decisao(ex, fin.analysis, matrix_expected=exp.matrix_expected)
    if plano is not None:
        novas = [
            N_m.aceita_linha_da_matriz(structure(prov_d, plano.frag, a), a, plano)
            for a in plano.alvos
        ]
        if N_m.aplica_decisao(raw_n, plano, novas):
            fin = N_m.finaliza(raw_n, ex, {})
    pp = N_m.plano_da_paridade(ex, fin.analysis)
    if pp is not None:
        novos = [N_m.aceita_card(structure(prov_c, pp.frag, f), f, pp) for f in pp.faltantes]
        if N_m.aplica_cards(raw_n, novos):
            fin = N_m.finaliza(raw_n, ex, {})
    pm = N_m.plano_da_matriz_de_impacto(
        ex, fin.analysis, members, matriz_expected=exp.matriz_expected
    )
    if pm is not None:
        novos = [
            N_m.aceita_linha_da_lente(structure(prov_l, pm.frag, f), f, members)
            for f in pm.faltantes
        ]
        if N_m.aplica_matriz_de_impacto(raw_n, pm, novos, members):
            fin = N_m.finaliza(raw_n, ex, {})
    out_n = (raw_n, fin.analysis, list(fin.missing), fin.winner)
    hd_l = bool(
        m.winner
        and isinstance(
            (m.analysis.get("sintese") or {}).get("nome_da_recomendacao")
            if isinstance(m.analysis.get("sintese"), dict)
            else None,
            str,
        )
        and m.analysis["sintese"]["nome_da_recomendacao"] not in ("", L._MISSING)
        and not L._names_match(m.analysis["sintese"]["nome_da_recomendacao"], m.winner)
    )
    return (out_l, hd_l, (exp_l[0], exp_l[1], isinstance(ex.get("mapa_impactos"), list))), (
        out_n,
        N_m.headline_diverge(fin.analysis, fin.winner),
        (exp.matrix_expected, exp.matriz_expected, exp.mapa_expected),
    )


def main() -> int:
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 2000
    seed = int(sys.argv[2]) if len(sys.argv) > 2 else 7
    checks = [
        ("extract_json", case_extract_json),
        ("cap_prior+corpus_para_grounding", case_cap_prior),
        ("skeleton/merge/coerce/normalize/lint", case_coerce),
        ("finaliza (7 real examples)", case_finaliza),
        ("reconcile_decisao/conceitos/recomendacao", case_reconcile),
        ("names_match/member_match", case_names),
        ("cluster legend", case_legend),
        ("teeth + sizing + seed + mapa enums", case_teeth),
        ("claims/projection/matrix legend/inventory", case_claims_fontes),
        ("clean_refs/committee_order/source labels", case_filters),
        ("meta/degradation/template context/focus", case_context),
        ("verdict rules", case_verdict),
        ("verdict flow (downgrade/consolidate/grounding)", case_verdict_flow),
        ("repair helpers", case_reparo),
        ("_ensure_* with scripted LLM", case_ensure),
    ]
    for name, fn in checks:
        check(name, n, seed, fn)
    total_ok = total = 0
    for name, (ok, cnt) in RESULTS.items():
        total_ok += ok
        total += cnt
        print(f"{'OK ' if ok == cnt else 'DIV'} {name}: {ok}/{cnt}")
    print(f"TOTAL {total_ok}/{total} cases identical")
    for f in FAILS:
        print(f)
    return 0 if total_ok == total else 1


if __name__ == "__main__":
    sys.exit(main())
