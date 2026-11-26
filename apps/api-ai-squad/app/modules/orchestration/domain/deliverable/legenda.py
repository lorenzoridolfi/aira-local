"""Cluster legend: ``G<n>`` → canonical name, read from the phase artifacts (legacy D:852-1091).

The clustering phase writes ``### <name>`` followed by ``**id:** G<n>``; the transposed phase
writes ``## G<n>, <name>``. The legend only touches PROSE fields; name and join fields stay
out (there the prefix is structure — handled by ``reconcilia.reconcile_recomendacao``).
"""

import re
from collections.abc import Callable, Iterable
from typing import Any

from .artefatos import PhaseRecord

_CLUSTER_ID_SUB_HEAD = r"\bG(\d+)\b([ \t]*[,.:;–—-]?[ \t]*)("  # noqa: RUF001


def cluster_id_sub(texto: str, id_para_nome: dict[str, str]) -> str:
    """Replace a loose ``G<n>`` by the canonical cluster name, swallowing the echo of the
    SAME name right after it (D:856-880). Unknown ids stay intact."""
    if not id_para_nome:
        return texto
    eco = "|".join(re.escape(n) for n in sorted(set(id_para_nome.values()), key=len, reverse=True))
    padrao = re.compile(_CLUSTER_ID_SUB_HEAD + eco + r")?")

    def _rep(m: re.Match[str]) -> str:
        nome = id_para_nome.get(m.group(1))
        if nome is None:
            return m.group(0)
        sep, seguido = m.group(2), m.group(3)
        if seguido == nome:
            return nome
        return nome + sep + (seguido or "")

    return padrao.sub(_rep, texto)


_LEGEND_ID_LINE_RE = re.compile(r"^\*\*id:\*\*\s*G(\d+)\b", re.IGNORECASE)
LEGEND_HEAD_RE = re.compile(r"^(##+)\s{1,20}(.{1,400}?)\s{0,20}$")
LEGEND_HEAD_ID_RE = re.compile(r"^G(\d{1,6})\s{0,20}[,.:;–—-]\s{0,20}(.{1,400})$")  # noqa: RUF001


def legenda_do_artefato(texto: str, legenda: dict[str, str]) -> None:
    """Read the id→name pairs of ONE artifact, in both formats (D:988-1010). ``setdefault``:
    the first appearance wins."""
    ultimo_titulo = ""
    for ln in (texto or "").split("\n"):
        cabecalho = LEGEND_HEAD_RE.match(ln)
        if cabecalho:
            titulo = cabecalho.group(2)
            colado = LEGEND_HEAD_ID_RE.match(titulo)
            if colado:  # '## G1, Nome' (transposed phase)
                legenda.setdefault(colado.group(1), colado.group(2).strip())
                ultimo_titulo = ""
            else:
                ultimo_titulo = titulo
            continue
        linha_id = _LEGEND_ID_LINE_RE.match(ln.strip())
        if linha_id and ultimo_titulo:  # '### Nome' + '**id:** G1' (phase 3)
            legenda.setdefault(linha_id.group(1), ultimo_titulo)


def cluster_legend(artifacts: Iterable[PhaseRecord]) -> dict[str, str]:
    """D:1013-1017."""
    legenda: dict[str, str] = {}
    for a in artifacts:
        legenda_do_artefato(a.text, legenda)
    return legenda


# D:1025-1031 — where the legend MAY act: prose fields, section by section.
PROSA_DE_CONCEITO = (
    "conceito",
    "justificativa",
    "maturidade",
    "sizing",
    "proximo_passo",
    "parceiro_sugerido",
)
PROSA_DE_RISCO = ("regulatorio", "mercado", "tecnico", "mitigacao")
PROSA_DE_PRIMEIRA_ACAO = ("acao", "responsavel", "recursos")
PROSA_DE_CRITERIO = ("hipotese", "o_que_medir", "comparado_a", "direcao")
ITENS_DE_RECOMENDACAO = (
    ("recomendados", "condicao"),
    ("descartados", "motivo"),
    ("plano_de_acao", "acao"),
)

type _Sub = Callable[[Any], Any]


def troca_campos(bloco: object, campos: tuple[str, ...], sub: _Sub) -> None:
    """D:1034-1038."""
    if isinstance(bloco, dict):
        for k in campos:
            bloco[k] = sub(bloco.get(k))


def troca_todo_valor(bloco: object, sub: _Sub) -> None:
    """D:1041-1045."""
    if isinstance(bloco, dict):
        for k, v in bloco.items():
            bloco[k] = sub(v)


def legenda_nos_riscos(ri: object, sub: _Sub) -> None:
    """D:1048-1054."""
    if not isinstance(ri, dict):
        return
    for r in ri.get("por_conceito") or []:
        troca_campos(r, PROSA_DE_RISCO, sub)
    if isinstance(ri.get("premissas_criticas"), list):
        ri["premissas_criticas"] = [sub(x) for x in ri["premissas_criticas"]]


def legenda_na_recomendacao(rec: object, sub: _Sub) -> None:
    """D:1057-1065."""
    if not isinstance(rec, dict):
        return
    troca_campos(rec, ("principal", "racional"), sub)
    for chave, campo in ITENS_DE_RECOMENDACAO:
        for item in rec.get(chave) or []:
            troca_campos(item, (campo,), sub)
    troca_campos(rec.get("primeira_acao"), PROSA_DE_PRIMEIRA_ACAO, sub)
    troca_campos(rec.get("criterio_de_sucesso"), PROSA_DE_CRITERIO, sub)


def apply_cluster_legend(analysis: Any, legenda: dict[str, str]) -> None:
    """Loose ``G<n>`` in the deliverable PROSE becomes the canonical name in place (D:1068)."""
    if not legenda or not isinstance(analysis, dict):
        return

    def sub(t: Any) -> Any:
        return cluster_id_sub(t, legenda) if isinstance(t, str) else t

    troca_campos(analysis, ("titulo",), sub)
    troca_todo_valor(analysis.get("brief"), sub)
    for c in analysis.get("conceitos") or []:
        troca_campos(c, PROSA_DE_CONCEITO, sub)
    d_sec = analysis.get("decisao")
    if isinstance(d_sec, dict):
        for e in d_sec.get("eliminados") or []:
            troca_campos(e, ("motivo",), sub)
    legenda_nos_riscos(analysis.get("riscos"), sub)
    legenda_na_recomendacao(analysis.get("recomendacao"), sub)
    troca_todo_valor(analysis.get("bastidores"), sub)
