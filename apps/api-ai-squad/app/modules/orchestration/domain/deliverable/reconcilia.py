"""One winner across the deliverable: name matching and the three reconciliations
(legacy D:543-972, D:1378-1389).

Deterministic and in place: the matrix totals are recomputed in Python, the ranking score is
aligned to the matrix total, ONE winner is flagged, concept cards inherit the numeric of the
matrix/ranking, and the recommendation names lose the ``G<n>,`` cluster prefix.
"""

import re
import unicodedata
from typing import Any

from .legenda import cluster_id_sub

# ── the score formula, written ONCE (D:554-558) ─────────────────────────────────
SCORE_FORMULA = "round(100 × Σ células / (5 × nº de critérios))"  # noqa: RUF001
SCORE_FORMULA_COM_N = "round(100 × Σ células / (5 × {n})) = round(100 × Σ células / {den})"  # noqa: RUF001
SCORE_FORMULA_PESOS = "com `peso` numérico declarado no formato, total = Σ (nota × peso)"  # noqa: RUF001

#: Sections that DEFINE the winner; they structure in the first wave (D:570).
WINNER_KEYS = ("decisao", "conceitos")
_NAME_TOKEN_RE = re.compile(r"[0-9a-zà-öø-ÿ]+", re.IGNORECASE)
_NAME_STOPWORDS = frozenset(
    {
        "de",
        "da",
        "do",
        "das",
        "dos",
        "e",
        "a",
        "o",
        "as",
        "os",
        "via",
        "com",
        "para",
        "por",
        "em",
        "no",
        "na",
        "um",
        "uma",
        "the",
        "of",
    }
)


def name_tokens(name: Any) -> list[str]:
    """D:578-581."""
    if not isinstance(name, str):
        return []
    return _NAME_TOKEN_RE.findall(name.lower())


def _disc(tokens: list[str]) -> set[str]:
    return {t for t in tokens if len(t) <= 2 and not (len(t) == 2 and t in _NAME_STOPWORDS)}


def names_match(a: Any, b: Any) -> bool:
    """Same concept tolerating spelling/subtitle (D:584-612): >= 50% of the long tokens of the
    shorter name present in the other; a diverging SHORT discriminator never matches."""
    ta_raw, tb_raw = name_tokens(a), name_tokens(b)
    if not ta_raw or not tb_raw:
        return False
    if ta_raw == tb_raw:
        return True
    if _disc(ta_raw) != _disc(tb_raw):
        return False
    sa = {t for t in ta_raw if t not in _NAME_STOPWORDS}
    sb = {t for t in tb_raw if t not in _NAME_STOPWORDS}
    la, lb = {t for t in sa if len(t) > 2}, {t for t in sb if len(t) > 2}
    if not la or not lb:
        return False
    return len(la & lb) / min(len(la), len(lb)) >= 0.5


def member_match(a: Any, b: Any) -> bool:
    """STRICT panel-member match by tokens (case, accent and separators ignored), D:1378-1389."""

    def _fold(tokens: list[str]) -> tuple[str, ...]:
        return tuple(
            unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode() for t in tokens
        )

    ta, tb = name_tokens(a), name_tokens(b)
    return bool(ta) and _fold(ta) == _fold(tb)


def _numerico(value: Any) -> bool:
    return isinstance(value, (int, float))


def vencedora_da_decisao(d: dict[str, Any]) -> Any:
    """Ranking first, matrix next; a numeric score beats the ``vencedora`` flag (D:615-632)."""
    ranking = [r for r in (d.get("ranking") or []) if isinstance(r, dict)]
    com_score = [r for r in ranking if _numerico(r.get("score"))]
    if com_score:
        return max(com_score, key=lambda r: r["score"]).get("ideia")
    for r in ranking:
        if r.get("vencedora") and isinstance(r.get("ideia"), str):
            return r["ideia"]
    matriz = [m for m in (d.get("matriz") or []) if isinstance(m, dict)]
    com_total = [m for m in matriz if _numerico(m.get("total"))]
    if com_total:
        return max(com_total, key=lambda m: m["total"]).get("ideia")
    return None


def winner_name(analysis: dict[str, Any]) -> Any:
    """Winner by the decision section (ranking > matrix > ``conceitos`` rank 1), D:635-650."""
    d = analysis.get("decisao")
    if isinstance(d, dict):
        nome = vencedora_da_decisao(d)
        if nome:
            return nome
    for item in analysis.get("conceitos") or []:
        if isinstance(item, dict) and item.get("rank") == 1 and isinstance(item.get("nome"), str):
            return item["nome"]
    return None


def total_da_linha(cels: list[Any], pesos: list[Any], criterios: list[Any]) -> Any:
    """Row total by the two recipe conventions (D:653-671): weighted sum, or /100 normalized."""
    if len(cels) == len(pesos) and pesos and all(_numerico(p) for p in pesos):
        return sum(c * p for c, p in zip(cels, pesos, strict=False))
    if not criterios or len(cels) == len(criterios):
        return round(100 * sum(cels) / (5 * len(cels)))
    return None


def recomputa_totais(matriz: list[Any], pesos: list[Any], criterios: list[Any]) -> None:
    """D:674-684."""
    for row in matriz:
        cels = row.get("celulas") or []
        if not cels or not all(_numerico(c) for c in cels):
            continue
        total = total_da_linha(cels, pesos, criterios)
        if total is None:
            continue
        row["total"] = int(total) if float(total).is_integer() else round(total, 1)


def alinha_score_ao_total(ranking: list[Any], matriz: list[Any]) -> None:
    """D:687-698."""
    for r in ranking:
        if not isinstance(r, dict):
            continue
        for row in matriz:
            if _numerico(row.get("total")) and names_match(r.get("ideia"), row.get("ideia")):
                r["score"] = row["total"]
                break


def chave_de_ordem(r: object) -> tuple[Any, ...]:
    """Score desc; ties by HIGHER impact then LOWER effort (D:701-719)."""
    if not isinstance(r, dict) or not _numerico(r.get("score")):
        return (1, 0, 0, 0)
    imp = r.get("impacto")
    esf = r.get("esforco")
    return (
        0,
        -r["score"],
        -imp if isinstance(imp, (int, float)) else 0,
        esf if isinstance(esf, (int, float)) else 0,
    )


def matriz_na_ordem_do_ranking(matriz: list[Any], ranking: list[Any]) -> list[Any]:
    """The matrix follows the ranking order, by name; unmatched rows go last (D:722-738)."""

    def _pos_no_ranking(row: dict[str, Any]) -> int:
        for i, r in enumerate(ranking):
            if isinstance(r, dict) and names_match(r.get("ideia"), row.get("ideia")):
                return i
        return len(ranking)

    return sorted(matriz, key=_pos_no_ranking)


def marca_uma_vencedora(winner: str, *listas: list[Any]) -> None:
    """Exactly ONE winner per list — the first that matches by name (D:741-750)."""
    for rows in listas:
        achou = False
        for r in rows:
            if not isinstance(r, dict):
                continue
            e_vencedora = not achou and names_match(r.get("ideia"), winner)
            r["vencedora"] = e_vencedora
            achou = achou or e_vencedora


def reconcile_decisao(analysis: dict[str, Any]) -> Any:
    """Recompute totals, align scores, sort the ranking, ONE winner; returns it (D:753-778)."""
    d = analysis.get("decisao")
    if not isinstance(d, dict):
        return winner_name(analysis)
    criterios = [c for c in (d.get("criterios") or []) if isinstance(c, dict)]
    pesos = [c.get("peso") for c in criterios]
    matriz = [m for m in (d.get("matriz") or []) if isinstance(m, dict)]
    ranking_bruto = d.get("ranking")
    ranking: list[Any] = ranking_bruto if isinstance(ranking_bruto, list) else []

    recomputa_totais(matriz, pesos, criterios)
    alinha_score_ao_total(ranking, matriz)

    if any(_numerico(r.get("score")) for r in ranking if isinstance(r, dict)):
        ranking.sort(key=chave_de_ordem)
    if ranking and matriz and d.get("matriz") == matriz:
        d["matriz"] = matriz_na_ordem_do_ranking(matriz, ranking)

    winner = winner_name(analysis)
    if winner:
        marca_uma_vencedora(winner, ranking, matriz)
    return winner


def herda_da_matriz(card: dict[str, Any], matriz: list[Any], criterios: list[Any]) -> None:
    """Score and lenses of the card come from the matching matrix ROW (D:781-804)."""
    for row in matriz:
        if not names_match(card["nome"], row.get("ideia")):
            continue
        if _numerico(row.get("total")):
            card["score"] = row["total"]
        cels = row.get("celulas") or []
        lentes = card.get("lentes")
        if (
            isinstance(lentes, dict)
            and lentes
            and len(cels) == len(lentes)
            and (not criterios or len(cels) == len(criterios))
            and all(_numerico(c) for c in cels)
        ):
            card["lentes"] = dict(zip(lentes.keys(), cels, strict=False))
        return


def herda_do_ranking(card: dict[str, Any], ranking: list[Any]) -> None:
    """Rank (1-based position), impact and effort come from the sorted ranking (D:807-816)."""
    for i, r in enumerate(ranking):
        if not names_match(card["nome"], r.get("ideia")):
            continue
        card["rank"] = i + 1
        for k in ("impacto", "esforco"):
            if _numerico(r.get(k)):
                card[k] = r[k]
        return


def rank_do_card(c: object) -> Any:
    """Without rank goes to the end (D:819-823)."""
    if isinstance(c, dict) and _numerico(c.get("rank")):
        return c["rank"]
    return 9999


def reconcile_conceitos(analysis: dict[str, Any]) -> None:
    """Align each ``conceitos`` card to its matrix/ranking row, in ranking order (D:826-845)."""
    cons = analysis.get("conceitos")
    d = analysis.get("decisao")
    if not isinstance(cons, list) or not isinstance(d, dict):
        return
    criterios = [c for c in (d.get("criterios") or []) if isinstance(c, dict)]
    matriz = [m for m in (d.get("matriz") or []) if isinstance(m, dict)]
    ranking = [r for r in (d.get("ranking") or []) if isinstance(r, dict)]
    for card in cons:
        if not isinstance(card, dict) or not card.get("nome"):
            continue
        herda_da_matriz(card, matriz, criterios)
        herda_do_ranking(card, ranking)
    cons.sort(key=rank_do_card)


# ── cluster prefix on the recommendation (D:848-972) ───────────────────────────
CLUSTER_PREFIX_RE = re.compile(r"^\s*G\d+\s*[,.:;–—-]\s*")  # noqa: RUF001
CLUSTER_ID_RE = re.compile(r"\bG(\d+)\b")


def nomes_canonicos(analysis: dict[str, Any]) -> list[Any]:
    """The cards of ``conceitos`` plus the eliminated ones of the decision (D:883-895)."""
    nomes = [
        c.get("nome")
        for c in (analysis.get("conceitos") or [])
        if isinstance(c, dict) and isinstance(c.get("nome"), str)
    ]
    d = analysis.get("decisao")
    if isinstance(d, dict):
        nomes += [
            e.get("conceito")
            for e in (d.get("eliminados") or [])
            if isinstance(e, dict) and isinstance(e.get("conceito"), str)
        ]
    return nomes


def sem_prefixo_de_cluster(valor: Any, canonicos: list[Any], id_para_nome: dict[str, str]) -> Any:
    """Strip ``G<n>,`` of a STRUCTURED field when the rest matches a card, learning id→name
    (D:898-916). A prefix without a matching card stays intact."""
    if not isinstance(valor, str):
        return valor
    m = CLUSTER_ID_RE.match(valor.strip())
    sem_prefixo = CLUSTER_PREFIX_RE.sub("", valor)
    if sem_prefixo == valor:
        return valor
    for nome in canonicos:
        if names_match(sem_prefixo, nome):
            if m:
                id_para_nome.setdefault(m.group(1), nome)
            return nome
    return valor


def mapeia_ids_na_prosa(rec: dict[str, Any], id_para_nome: dict[str, str]) -> None:
    """Loose ``G<n>`` in the recommendation prose becomes the canonical name (D:919-941)."""
    if not id_para_nome:
        return

    def _prosa(texto: Any) -> Any:
        return cluster_id_sub(texto, id_para_nome) if isinstance(texto, str) else texto

    for campo in ("principal", "racional"):
        rec[campo] = _prosa(rec.get(campo))
    for item in rec.get("plano_de_acao") or []:
        if isinstance(item, dict):
            item["acao"] = _prosa(item.get("acao"))
    for chave, campo in (("primeira_acao", "acao"), ("criterio_de_sucesso", "hipotese")):
        bloco = rec.get(chave)
        if isinstance(bloco, dict):
            bloco[campo] = _prosa(bloco.get(campo))


def reconcile_recomendacao(analysis: dict[str, Any]) -> None:
    """Normalize the ``recomendacao`` names to the canonical card names (D:944-970)."""
    rec = analysis.get("recomendacao")
    if not isinstance(rec, dict):
        return
    canonicos = nomes_canonicos(analysis)
    id_para_nome: dict[str, str] = {}

    for chave, campo in (
        ("recomendados", "conceito"),
        ("descartados", "conceito"),
        ("plano_de_acao", "oportunidade"),
    ):
        for item in rec.get(chave) or []:
            if isinstance(item, dict):
                item[campo] = sem_prefixo_de_cluster(item.get(campo), canonicos, id_para_nome)

    mapeia_ids_na_prosa(rec, id_para_nome)
