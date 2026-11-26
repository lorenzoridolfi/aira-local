"""Deterministic teeth of the quality-gate and the sizing warning (legacy D:1094-1555).

- :func:`matrix_integrity_defect` — numeric spine of the decision (D:1094-1156);
- :func:`sizing_premissa_avisos` — the declared ``[premissa: A x B x C]`` must close (D:1159-1264);
- :func:`normalize_mapa_enums` / :func:`mapa_integrity_defect` — the crisis grid (D:1267-1375);
- :func:`matriz_parity_defect` — one impact row per panel member (D:1392-1411);
- :func:`seed_criterios` / :func:`conceitos_parity_defect` (D:1414-1453);
- :func:`fonte_defect` — ``[fonte: X]`` the agent could not have read (D:1456-1555).

Every function returns ``""`` (or ``[]``) when there is nothing to accuse.
"""

import re
import unicodedata
from typing import Any

from .comum import FONTE_TAG_RE, MISSING, PREMISSA_TAG_RE
from .reconcilia import member_match

# ── decision matrix ─────────────────────────────────────────────────────────────


def nome_da_linha(row: dict[str, Any]) -> str:
    """D:1094-1096."""
    n = row.get("ideia")
    return n.strip()[:48] if isinstance(n, str) and n.strip() else "?"


def _numerico(value: Any) -> bool:
    return isinstance(value, (int, float))


def defeito_dos_pesos(criterios: list[Any]) -> list[str]:
    """Weights are OPTIONAL; only the half-numeric mix is a defect (D:1099-1109)."""
    pesos = [c.get("peso") for c in criterios]
    numericos = [p for p in pesos if _numerico(p)]
    if numericos and len(numericos) != len(pesos):
        return ["pesos dos critérios parcialmente numéricos"]
    return []


def defeito_da_linha(row: dict[str, Any], criterios: list[Any]) -> list[str]:
    """Cells and total of ONE matrix row, scale 1-5 included (D:1112-1126)."""
    cels = row.get("celulas") or []
    numericas = bool(cels) and all(_numerico(c) for c in cels)
    fecham = numericas and (not criterios or len(cels) == len(criterios))
    if not fecham or not _numerico(row.get("total")):
        return [f"linha «{nome_da_linha(row)}» sem células/total numéricos"]
    if not all(1 <= c <= 5 for c in cels):
        return [f"linha «{nome_da_linha(row)}» com célula fora da escala 1-5"]
    return []


def matrix_integrity_defect(analysis: dict[str, Any], expected: bool = False) -> str:
    """Programmatic check of the decision matrix (D:1129-1156); ``""`` when sound or absent.

    ``expected``: the recipe schema declares a matrix, so an EMPTY decision is a defect."""
    d = analysis.get("decisao")
    if not isinstance(d, dict):
        return ""
    criterios = [c for c in (d.get("criterios") or []) if isinstance(c, dict)]
    matriz = [m for m in (d.get("matriz") or []) if isinstance(m, dict)]
    ranking = [r for r in (d.get("ranking") or []) if isinstance(r, dict)]
    if not matriz and not ranking:
        return "matriz de decisão ausente (nenhuma linha estruturada)" if expected else ""

    defeitos = [
        *defeito_dos_pesos(criterios),
        *[x for row in matriz for x in defeito_da_linha(row, criterios)],
        *[
            f"ranking de «{nome_da_linha(r)}» sem score numérico"
            for r in ranking
            if not _numerico(r.get("score"))
        ],
    ]
    if not defeitos:
        return ""
    resumo = "; ".join(defeitos[:3]) + ("; …" if len(defeitos) > 3 else "")
    return f"matriz de decisão incompleta ou não numérica ({resumo})"


# ── sizing warning (D:1159-1264) ────────────────────────────────────────────────

CADEIA_SPLIT_RE = re.compile(r"\s{0,20}[×x]\s{0,20}")  # noqa: RUF001
_FATOR_RE = re.compile(
    r"^(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+|\d+(?:,\d+)?)\s*"
    r"(mil(?:h(?:ão|ao|ões|oes))?|bi(?:lh(?:ão|ao|ões|oes))?|mi|%)?$",
    re.IGNORECASE,
)
_VALOR_MONETARIO_RE = re.compile(
    r"R\$\s*(\d{1,3}(?:\.\d{3})+|\d+(?:,\d+)?)\s*"
    r"(mil(?:h(?:ão|ao|ões|oes))?|bi(?:lh(?:ão|ao|ões|oes))?|mi)?\b",
    re.IGNORECASE,
)


def numero_ptbr(bruto: str, sufixo: str | None) -> float:
    """``'4,5' + 'milhões'`` → 4_500_000; ``'3.000'`` → 3_000; ``'3,0' + '%'`` → 0.03 (D:1189)."""
    s = bruto.strip()
    v = float(s.replace(".", "").replace(",", ".")) if ("," in s or "." in s) else float(s)
    suf = (sufixo or "").lower()
    if suf == "%":
        return v / 100.0
    if suf.startswith("milh") or suf == "mi":
        return v * 1_000_000
    if suf.startswith("mil"):
        return v * 1_000
    if suf.startswith("bi"):
        return v * 1_000_000_000
    return v


def produto_da_cadeia(premissa: str) -> float | None:
    """Product of ``A x B x C…``, or ``None``: 3+ factors, all parsing clean (D:1205-1223)."""
    fatores = CADEIA_SPLIT_RE.split(premissa.strip())
    if len(fatores) < 3:
        return None
    produto = 1.0
    for f in fatores:
        m = _FATOR_RE.match(f.strip())
        if not m:
            return None
        valor = numero_ptbr(m.group(1), m.group(2))
        if valor <= 0:
            return None
        produto *= valor
    return produto


def valores_anunciados(sizing: str) -> list[float]:
    """Monetary values of the sizing TEXT, outside the tags (D:1226-1229)."""
    texto = PREMISSA_TAG_RE.sub(" ", FONTE_TAG_RE.sub(" ", sizing))
    return [numero_ptbr(g1, g2) for g1, g2 in _VALOR_MONETARIO_RE.findall(texto)]


def avisos_do_conceito(c: dict[str, Any]) -> list[str]:
    """Warns when NO value of the text matches the declared chain (±5%), D:1232-1251."""
    sizing = c["sizing"]
    anunciados = valores_anunciados(sizing)
    if not anunciados:
        return []
    avisos: list[str] = []
    for premissa in PREMISSA_TAG_RE.findall(sizing):
        produto = produto_da_cadeia(premissa)
        if produto is None:
            continue
        if any(a > 0 and 0.95 <= a / produto <= 1.05 for a in anunciados):
            continue
        nome = str(c.get("nome") or "?").strip()[:48]
        avisos.append(
            f"«{nome}»: a premissa declarada ({premissa.strip()[:80]}) dá "
            f"~R$ {produto:,.0f}".replace(",", ".")
            + ", e nenhum valor do sizing corresponde"
        )
    return avisos


def sizing_premissa_avisos(analysis: dict[str, Any]) -> list[str]:
    """Sizing whose ``[premissa: A x B x C…]`` matches no value of the text (D:1254-1264)."""
    cons = analysis.get("conceitos")
    if not isinstance(cons, list):
        return []
    return [
        aviso
        for c in cons
        if isinstance(c, dict) and isinstance(c.get("sizing"), str)
        for aviso in avisos_do_conceito(c)
    ]


# ── crisis grid (D:1267-1375) ───────────────────────────────────────────────────

MAPA_HORIZONTES = ("imediato", "curto prazo", "medio-longo prazo")
MAPA_NIVEIS = ("alta", "media", "baixa")
POSTURAS = ("Proativa", "Defensiva-Preventiva", "Monitoramento")


def fold_txt(v: Any) -> str:
    """D:1279-1280."""
    return unicodedata.normalize("NFKD", str(v or "")).encode("ascii", "ignore").decode().lower()


def canon_enum(value: Any, options: tuple[str, ...]) -> Any:
    """Reduce prose around an enum to the canonical value when EXACTLY one appears (D:1283-1294)."""
    if not isinstance(value, str) or not value.strip():
        return value
    folded = fold_txt(value)
    hits = [o for o in options if fold_txt(o) in folded]
    hits = [h for h in hits if not any(h != o and fold_txt(h) in fold_txt(o) for o in hits)]
    return hits[0] if len(hits) == 1 else value


def normalize_mapa_enums(analysis: dict[str, Any]) -> None:
    """In-place normalization of the crisis grid enums and of the posture (D:1297-1309)."""
    for item in analysis.get("mapa_impactos") or []:
        if not isinstance(item, dict):
            continue
        item["horizonte"] = canon_enum(item.get("horizonte"), MAPA_HORIZONTES)
        item["severidade"] = canon_enum(item.get("severidade"), MAPA_NIVEIS)
        item["probabilidade"] = canon_enum(item.get("probabilidade"), MAPA_NIVEIS)
    re_ = analysis.get("recomendacao_estrategica")
    if isinstance(re_, dict):
        re_["postura"] = canon_enum(re_.get("postura"), POSTURAS)


CAMPOS_DA_ACAO = ("acao", "responsavel", "prazo", "esforco")


def acao_incompleta(a: dict[str, Any]) -> bool:
    """D:1340-1344."""
    return any(not str(a.get(k) or "").strip() or a.get(k) == MISSING for k in CAMPOS_DA_ACAO)


def defeitos_da_recomendacao_estrategica(re_: dict[str, Any]) -> list[str]:
    """Posture in the enum and 3-5 complete priority actions (D:1315-1337)."""
    problems: list[str] = []
    postura = re_.get("postura")
    if (
        isinstance(postura, str)
        and postura.strip()
        and postura != MISSING
        and postura not in POSTURAS
    ):
        problems.append(
            f"postura «{postura}» fora do enum (Proativa / Defensiva-Preventiva / Monitoramento)"
        )
    acoes = [a for a in re_.get("acoes_prioritarias") or [] if isinstance(a, dict)]
    if not 3 <= len(acoes) <= 5:
        problems.append(f"{len(acoes)} ação(ões) prioritárias — o contrato exige de 3 a 5")
    incompletas = sum(1 for a in acoes if acao_incompleta(a))
    if incompletas:
        problems.append(f"{incompletas} ação(ões) sem ação/responsável/prazo/esforço preenchidos")
    return problems


def mapa_integrity_defect(analysis: dict[str, Any], expected: bool) -> str:
    """Crisis deliverable tooth: 5-8 impacts with valid grid enums, posture and 3-5 actions
    (D:1347-1375). Runs AFTER :func:`normalize_mapa_enums`."""
    if not expected:
        return ""
    problems: list[str] = []
    mapa = [i for i in analysis.get("mapa_impactos") or [] if isinstance(i, dict)]
    if not 5 <= len(mapa) <= 8:
        problems.append(f"mapa de impactos com {len(mapa)} item(ns) — o contrato exige de 5 a 8")
    fora = [
        str(i.get("area") or f"item {n}")
        for n, i in enumerate(mapa, 1)
        if fold_txt(i.get("horizonte")) not in [fold_txt(h) for h in MAPA_HORIZONTES]
        or fold_txt(i.get("severidade")) not in [fold_txt(s) for s in MAPA_NIVEIS]
        or fold_txt(i.get("probabilidade")) not in [fold_txt(s) for s in MAPA_NIVEIS]
    ]
    if fora:
        problems.append(
            "impacto(s) sem horizonte/severidade/probabilidade classificáveis "
            f"nos enums da grade: {', '.join(fora[:4])}"
        )
    re_ = analysis.get("recomendacao_estrategica")
    if isinstance(re_, dict):
        problems += defeitos_da_recomendacao_estrategica(re_)
    return "; ".join(problems)


def matriz_parity_defect(analysis: dict[str, Any], member_names: list[str], expected: bool) -> str:
    """Crisis impact matrix keeps authorship: ONE row per panel member (D:1392-1411)."""
    if not expected or not member_names:
        return ""
    rows = [r for r in (analysis.get("matriz_impacto") or []) if isinstance(r, dict)]
    have = [r.get("especialista") for r in rows if r.get("especialista")]
    faltantes = [n for n in member_names if not any(member_match(n, h) for h in have)]
    if not faltantes:
        return ""
    return (
        f"matriz de impacto sem a autoria de {len(faltantes)} lente(s) do painel "
        f"({', '.join(faltantes)}): a matriz deve ter UMA linha por especialista, "
        "com o nome real do membro — nunca lentes fundidas nem inferidas"
    )


_PLACEHOLDER_DE_CRITERIO_RE = re.compile(r"(?i)nome|crit[ée]rio|exemplo")


def seed_criterios(d_ex: Any) -> list[dict[str, Any]]:
    """Criteria seeded from the schema when they are canonical CONSTANTS (D:1414-1431)."""
    crit = [c for c in ((d_ex or {}).get("criterios") or []) if isinstance(c, dict)]
    nomes = [c.get("nome") for c in crit]
    if (
        len(nomes) >= 2
        and all(
            isinstance(n, str) and 0 < len(n) <= 30 and not _PLACEHOLDER_DE_CRITERIO_RE.search(n)
            for n in nomes
        )
        and not any(_numerico(c.get("peso")) for c in crit)
    ):
        return [{"nome": n} for n in nomes]
    return []


def conceitos_parity_defect(analysis: dict[str, Any]) -> str:
    """One ``conceitos`` card per concept of the decision (matrix, else ranking), D:1434-1453."""
    cons = analysis.get("conceitos")
    d = analysis.get("decisao")
    if not isinstance(cons, list) or not isinstance(d, dict):
        return ""
    rows = [m for m in (d.get("matriz") or []) if isinstance(m, dict) and m.get("ideia")]
    if not rows:
        rows = [r for r in (d.get("ranking") or []) if isinstance(r, dict) and r.get("ideia")]
    if rows and len(cons) < len(rows):
        return (
            f"seção de conceitos incompleta: {len(cons)} card(s) para {len(rows)} "
            "conceito(s) avaliados na decisão; gere UM card por conceito, na ordem "
            "do ranking (rank 1 = vencedor), cada um com os dados DAQUELE conceito"
        )
    return ""


# ── source tooth (D:1456-1555) ──────────────────────────────────────────────────


def colher_fontes(value: Any) -> list[str]:
    """Every ``[fonte: X]`` tag of the structure, recursively (D:1470-1481)."""
    out: list[str] = []
    if isinstance(value, str):
        out += [m.strip() for m in FONTE_TAG_RE.findall(value)]
    elif isinstance(value, dict):
        for v in value.values():
            out += colher_fontes(v)
    elif isinstance(value, list):
        for v in value:
            out += colher_fontes(v)
    return out


def e_referencia_de_dossie(tag: str) -> bool:
    """Only a tag with dossier SHAPE enters: ends in ``.md`` and has no space (D:1484-1497)."""
    t = tag.strip().strip("`").rstrip(".")
    return t.endswith(".md") and " " not in t


def classifica_fonte(tag: str, injetadas: set[str], disco: set[str]) -> tuple[str, str]:
    """``ok`` / ``nao_injetada`` / ``inexistente`` plus the base name (D:1500-1517)."""
    chave = tag.strip().strip("`").rstrip(".")
    base = chave.split("/")[-1]
    if chave in injetadas or base in injetadas:
        return "ok", base
    if disco and (chave in disco or base in disco):
        return "nao_injetada", base
    return "inexistente", base


def fonte_defect(
    analysis: Any,
    fontes_injetadas: set[str] | None,
    fontes_do_disco: set[str] | None = None,
) -> str:
    """``[fonte: X]`` the agent could not have read (D:1520-1555).

    ``fontes_injetadas=None`` (no dossier capture) turns the tooth off. ``fontes_do_disco`` is
    the whole dossier collection in both citable forms (``arquivo.md`` and ``slug/arquivo.md``)
    — in v4 it comes from ``ai_crew`` instead of the disk (QG-05)."""
    if fontes_injetadas is None:
        return ""
    disco = fontes_do_disco if fontes_do_disco is not None else set()
    inexistentes: list[str] = []
    nao_injetadas: list[str] = []
    for tag in colher_fontes(analysis):
        if not e_referencia_de_dossie(tag):
            continue
        classe, base = classifica_fonte(tag, fontes_injetadas, disco)
        alvo = {"nao_injetada": nao_injetadas, "inexistente": inexistentes}.get(classe)
        if alvo is not None and base not in alvo:
            alvo.append(base)
    partes = []
    if nao_injetadas:
        partes.append("fonte citada mas não injetada neste spawn: " + ", ".join(nao_injetadas))
    if inexistentes:
        partes.append("fonte inexistente no dossiê: " + ", ".join(inexistentes))
    return "; ".join(partes)
