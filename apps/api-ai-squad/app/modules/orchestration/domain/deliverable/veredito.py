"""The quality-gate verdict and its deterministic rules (legacy ``verification.py`` = V).

The verdict is DERIVED by rule (:func:`derive_verdict`) from the dimensions and items the
judge returned; the free LLM field becomes ``veredito_llm``. The legacy pydantic models
(``models.py:367-507``) became frozen dataclasses whose :meth:`Verdict.model_dump` gives the
same dict; the legacy in-place mutations became functions returning a new verdict.
"""

import re
import unicodedata
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any

from .cap import SYNTH_PRIOR_MAX_CHARS, SYNTH_PRIOR_SECTION_MAX_CHARS, cap_prior

# ── models (models.py:367-507) ──────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class VerdictDimension:
    """One rubric dimension evaluated by the independent verifier."""

    dimensao: str
    status: str = ""  # ok | ressalva | falha | não avaliado
    observacao: str = ""
    severidade: str = ""  # alta | media | baixa (declared in the rubric)

    def model_dump(self) -> dict[str, Any]:
        return {
            "dimensao": self.dimensao,
            "status": self.status,
            "observacao": self.observacao,
            "severidade": self.severidade,
        }


@dataclass(frozen=True, slots=True)
class VerdictItem:
    """An item pointed by the verifier, by severity."""

    severidade: str = ""  # alta | media | baixa
    item: str = ""
    citacao: str = ""

    def model_dump(self) -> dict[str, Any]:
        return {"severidade": self.severidade, "item": self.item, "citacao": self.citacao}


@dataclass(frozen=True, slots=True)
class VerdictClaim:
    """A key claim checked against the session artifacts (grounding)."""

    claim: str
    suporte: str = ""  # suportada | parcial | sem-lastro
    fonte: str = ""

    def model_dump(self) -> dict[str, Any]:
        return {"claim": self.claim, "suporte": self.suporte, "fonte": self.fonte}


@dataclass(frozen=True, slots=True)
class Verdict:
    """Verdict of the independent verification; ``ok=False`` when the judge was unavailable."""

    veredito: str = ""  # pass | pass-com-ressalvas | fail
    dimensoes: tuple[VerdictDimension, ...] = ()
    itens: tuple[VerdictItem, ...] = ()
    ok: bool = True
    veredito_llm: str = ""
    claims: tuple[VerdictClaim, ...] = ()
    grounding_ok: bool | None = None
    itens_rebaixados: int = 0
    citacoes_conferiveis: int | None = None
    itens_alta: int = 0
    itens_alta_grounding: int = 0
    corpus_grounding_cortado: int = 0
    claims_rebaixadas_por_corte: int = 0
    amostras_perdidas: int = 0
    amostras_perdidas_motivo: str = ""
    amostras_relidas: int = 0
    vereditos_por_amostra: tuple[str, ...] = ()
    itens_por_amostra: tuple[int, ...] = ()

    def model_dump(self) -> dict[str, Any]:
        """Same keys, order and values as the legacy ``Verdict.model_dump()``."""
        return {
            "veredito": self.veredito,
            "dimensoes": [d.model_dump() for d in self.dimensoes],
            "itens": [i.model_dump() for i in self.itens],
            "ok": self.ok,
            "veredito_llm": self.veredito_llm,
            "claims": [c.model_dump() for c in self.claims],
            "grounding_ok": self.grounding_ok,
            "itens_rebaixados": self.itens_rebaixados,
            "citacoes_conferiveis": self.citacoes_conferiveis,
            "itens_alta": self.itens_alta,
            "itens_alta_grounding": self.itens_alta_grounding,
            "corpus_grounding_cortado": self.corpus_grounding_cortado,
            "claims_rebaixadas_por_corte": self.claims_rebaixadas_por_corte,
            "amostras_perdidas": self.amostras_perdidas,
            "amostras_perdidas_motivo": self.amostras_perdidas_motivo,
            "amostras_relidas": self.amostras_relidas,
            "vereditos_por_amostra": list(self.vereditos_por_amostra),
            "itens_por_amostra": list(self.itens_por_amostra),
        }


# ── deterministic verdict (V:30-159) ────────────────────────────────────────────

VERDICT_RULES: Mapping[str, frozenset[str]] = {
    "fail_dimension_statuses": frozenset({"falha", "não avaliado", "nao avaliado"}),
    "fail_item_severities": frozenset({"alta"}),
    "ok_dimension_statuses": frozenset({"ok"}),
}

#: Severity order: decides the majority tie-break (tie → the most severe), V:50.
VERDICT_ORDER = ("fail", "pass-com-ressalvas", "pass")

#: Judge temperature: single pass vs. multiple samples (V:55-56). Not sent to gpt-5/o models.
JUDGE_TEMPERATURE = 0.0
JUDGE_SAMPLE_TEMPERATURE = 0.3


def temperatura_do_juiz(samples: int) -> float:
    """V:762-763."""
    return JUDGE_TEMPERATURE if max(1, samples) == 1 else JUDGE_SAMPLE_TEMPERATURE


_CAUDA_RE = re.compile(r"[:·]")
_ESPACOS_RE = re.compile(r"\s+")


def norm_dimensao(nome: str) -> str:
    """Stable dimension key: no accent, lowercase, tail after ``:``/``·`` cut (V:59-73)."""
    base = unicodedata.normalize("NFKD", str(nome or ""))
    base = base.encode("ascii", "ignore").decode()
    base = _CAUDA_RE.split(base, maxsplit=1)[0]
    return _ESPACOS_RE.sub(" ", base).strip().lower()


#: Rubric table row ``| dimension | … | severity |`` (V:84-87) — the ONE copy of this regex.
LINHA_DE_RUBRICA_RE = re.compile(
    r"\|\s{0,20}([^|]{1,200}?)\s{0,20}\|.{0,2000}\|\s{0,20}(alta|m[ée]dia|baixa)\s{0,20}\|\s{0,20}$",
    re.IGNORECASE,
)


def severidade_das_dimensoes(rubric_text: str | None) -> dict[str, str]:
    """The rubric "Severidade se violada" column → ``{normalized name: severity}`` (V:90-102)."""
    out: dict[str, str] = {}
    for linha in (rubric_text or "").splitlines():
        m = LINHA_DE_RUBRICA_RE.match(linha.strip())
        if m:
            out[norm_dimensao(m.group(1))] = m.group(2).replace("é", "e").lower()
    return out


def _campo(obj: Any, nome: str) -> str:
    raw = getattr(obj, nome) if hasattr(obj, nome) else obj.get(nome, "")
    return str(raw)


def derive_verdict(
    dimensoes: Iterable[Any] | None,
    itens: Iterable[Any] | None,
    rules: Mapping[str, frozenset[str]] = VERDICT_RULES,
    severidades: Mapping[str, str] | None = None,
) -> str:
    """Verdict by explicit rule (V:105-148). Accepts dataclasses or dicts (tolerant).

    · >= 1 item of failing severity (alta) → fail; · a failing dimension whose DECLARED
    severity is failing (absent/unknown name = alta) → fail; · any non-ok dimension or any
    remaining item → pass-com-ressalvas; · else pass."""
    dims = list(dimensoes or [])
    statuses = [_campo(d, "status").strip().lower() for d in dims]
    sevs = [_campo(i, "severidade").strip().lower() for i in (itens or [])]
    sev_map = severidades or {}
    if any(s in rules["fail_item_severities"] for s in sevs):
        return "fail"
    if any(
        _campo(d, "status").strip().lower() in rules["fail_dimension_statuses"]
        and sev_map.get(norm_dimensao(_campo(d, "dimensao")), "alta")
        in rules["fail_item_severities"]
        for d in dims
    ):
        return "fail"
    if any(s not in rules["ok_dimension_statuses"] for s in statuses) or sevs:
        return "pass-com-ressalvas"
    return "pass"


def majority(verdicts: Sequence[str]) -> str:
    """Majority vote among derived verdicts; tie → the most severe (V:151-159)."""
    counts = Counter(verdicts)
    top = max(counts.values())
    tied = {v for v, n in counts.items() if n == top}
    for v in VERDICT_ORDER:
        if v in tied:
            return v
    return verdicts[0]


#: The 6 canonical dimensions of the independent-check primitive (V:164-171).
CANONICAL_DIMENSIONS = (
    "Completude vs. contrato",
    "Consistência interna",
    "Diversidade de lentes preservada",
    "Grounding e proveniência",
    "Pontos cegos preservados",
    "Acionabilidade",
)


def dimensoes_da_rubrica(rubric_text: str | None) -> list[str]:
    """Dimension names declared in the rubric table, as written (V:259-279)."""
    nomes: list[str] = []
    for linha in (rubric_text or "").splitlines():
        m = LINHA_DE_RUBRICA_RE.match(linha.strip())
        if m:
            nome = m.group(1).strip()
            if nome and nome not in nomes:
                nomes.append(nome)
    return nomes


def dimensoes_do_enum(dimensions: Sequence[str] | None, rubric_text: str | None) -> list[str]:
    """Canonical (or given) dimensions PLUS the rubric ones — the judge schema enum (V:997-1010)."""
    dims_enum = list(dimensions or CANONICAL_DIMENSIONS)
    for nome in dimensoes_da_rubrica(rubric_text):
        if nome not in dims_enum:
            dims_enum.append(nome)
    return dims_enum


def severidades_da_rubrica(rubric_text: str | None) -> dict[str, str]:
    """Canonical dimensions as ``alta`` overridden by the rubric column (V:1052-1053)."""
    severidades = {norm_dimensao(d): "alta" for d in CANONICAL_DIMENSIONS}
    severidades.update(severidade_das_dimensoes(rubric_text))
    return severidades


def to_verdict(parsed: dict[str, Any]) -> Verdict:
    """The judge JSON → :class:`Verdict` (V:515-541)."""
    dimensoes: list[VerdictDimension] = []
    for d in parsed.get("dimensoes") or []:
        if isinstance(d, dict) and str(d.get("dimensao", "")).strip():
            dimensoes.append(
                VerdictDimension(
                    dimensao=str(d.get("dimensao", "")).strip(),
                    status=str(d.get("status", "")).strip().lower(),
                    observacao=str(d.get("observacao", "")).strip(),
                )
            )
    itens: list[VerdictItem] = []
    for it in parsed.get("itens") or []:
        if isinstance(it, dict) and str(it.get("item", "")).strip():
            itens.append(
                VerdictItem(
                    severidade=str(it.get("severidade", "")).strip().lower(),
                    item=str(it.get("item", "")).strip(),
                    citacao=str(it.get("citacao", "")).strip(),
                )
            )
    return Verdict(
        veredito=str(parsed.get("veredito", "")).strip().lower(),
        dimensoes=tuple(dimensoes),
        itens=tuple(itens),
        ok=True,
    )


def claims_do_grounding(parsed: Any) -> list[VerdictClaim]:
    """The grounding JSON → graded claims (pure part of ``ground_claims``, V:498-509)."""
    out: list[VerdictClaim] = []
    for c in parsed.get("claims") or []:
        if isinstance(c, dict) and str(c.get("claim", "")).strip():
            out.append(
                VerdictClaim(
                    claim=str(c.get("claim", "")).strip(),
                    suporte=str(c.get("suporte", "")).strip().lower(),
                    fonte=str(c.get("fonte", "")).strip(),
                )
            )
    return out


# ── accuser grounding (V:544-682) ───────────────────────────────────────────────

MIN_CITACAO = 12
_TERMO_RE = re.compile(r"[a-z0-9]{5,}")
_PALAVRA_RE = re.compile(r"[a-z0-9]+")


def norm_txt(s: str) -> str:
    """V:557-560."""
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    return _ESPACOS_RE.sub(" ", s.lower()).strip()


def citacao_confere(citacao: str, corpus_norm: str) -> bool:
    """Does the quote exist in the judged material? Literal, else >= 80% of the distinctive
    terms (V:563-579)."""
    c = norm_txt(citacao)
    if len(c) < MIN_CITACAO:
        return False
    if c in corpus_norm:
        return True
    termos = set(_TERMO_RE.findall(c))
    if not termos:
        return False
    presentes = sum(1 for t in termos if t in corpus_norm)
    return presentes / len(termos) >= 0.8


def sequencia(texto: str) -> str:
    """Content words (> 3 letters) in order (V:582-591)."""
    return " ".join(w for w in _PALAVRA_RE.findall(norm_txt(texto)) if len(w) > 3)


def maior_corrida(claim: str, corpus_seq: str) -> int:
    """Longest CONTIGUOUS run of claim words found in the corpus (V:594-611)."""
    palavras = sequencia(claim).split()
    melhor = 0
    for i in range(len(palavras)):
        n = melhor + 1
        while i + n <= len(palavras) and " ".join(palavras[i : i + n]) in corpus_seq:
            melhor = n
            n += 1
    return melhor


CORRIDA_MINIMA = 5


def o_corte_escondeu(claim: str, inteiro: str, visto: str) -> bool:
    """The claim is in the artifacts and NOT in the cut the verifier read (V:621-633)."""
    no_inteiro = maior_corrida(claim, sequencia(inteiro))
    if no_inteiro < CORRIDA_MINIMA:
        return False
    return maior_corrida(claim, sequencia(visto)) < no_inteiro


def _e_alta(i: VerdictItem) -> bool:
    return (i.severidade or "").strip().lower() == "alta"


def rebaixa_acusacao_sem_lastro(verdict: Verdict, corpus: str) -> Verdict:
    """An ``alta`` item without a verifiable quote loses the power to fail alone: it becomes
    ``media`` (V:636-682). When NO item quotes anything nothing is downgraded and
    ``citacoes_conferiveis`` is ``None`` (the legacy also logged a warning there)."""
    itens = verdict.itens or ()
    altas = [i for i in itens if _e_alta(i)]
    verdict = replace(verdict, itens_alta=len(altas))
    if not altas:
        return verdict
    if not any((i.citacao or "").strip() for i in itens):
        return replace(verdict, citacoes_conferiveis=None)

    corpus_norm = norm_txt(corpus)
    rebaixados = 0
    confere = 0
    novos: list[VerdictItem] = []
    for it in itens:
        if not _e_alta(it):
            novos.append(it)
        elif citacao_confere(it.citacao, corpus_norm):
            confere += 1
            novos.append(it)
        else:
            novos.append(
                replace(
                    it,
                    severidade="media",
                    item=f"{it.item} [rebaixado: citação não confere com o material julgado]",
                )
            )
            rebaixados += 1
    return replace(
        verdict, itens=tuple(novos), itens_rebaixados=rebaixados, citacoes_conferiveis=confere
    )


def consolida_amostras(
    parsed_samples: Sequence[Verdict],
    perdidas: Sequence[str],
    relidas: int,
    rules: Mapping[str, frozenset[str]],
    severidades: Mapping[str, str],
) -> Verdict:
    """Majority vote over the DERIVED verdict of each sample (V:827-881).

    The representative sample (the first matching the majority) gives dimensions and items;
    the dispersion between samples is recorded."""
    derived = [derive_verdict(v.dimensoes, v.itens, rules, severidades) for v in parsed_samples]
    winner = majority(derived)
    verdict = parsed_samples[derived.index(winner)]
    confs = [v.citacoes_conferiveis for v in parsed_samples if v.citacoes_conferiveis is not None]
    return replace(
        verdict,
        veredito_llm=verdict.veredito,
        vereditos_por_amostra=tuple(derived),
        itens_por_amostra=tuple(len(v.itens or ()) for v in parsed_samples),
        itens_rebaixados=sum(v.itens_rebaixados for v in parsed_samples),
        itens_alta=sum(1 for i in (verdict.itens or ()) if _e_alta(i)),
        amostras_perdidas=len(perdidas),
        amostras_perdidas_motivo=perdidas[0] if perdidas else "",
        amostras_relidas=relidas,
        citacoes_conferiveis=sum(confs) if confs else None,
        dimensoes=tuple(
            replace(d, severidade=severidades.get(norm_dimensao(d.dimensao), "alta"))
            for d in verdict.dimensoes
        ),
    )


def verdict_indisponivel(perdidas: Sequence[str], relidas: int) -> Verdict:
    """Every sample lost: ``ok=False`` and ``"não disponível"`` (V:1045-1050)."""
    return Verdict(
        veredito="não disponível",
        ok=False,
        amostras_perdidas=len(perdidas),
        amostras_perdidas_motivo=perdidas[0] if perdidas else "",
        amostras_relidas=relidas,
    )


def item_sem_lastro(claim: str, *, rebaixado: bool) -> VerdictItem:
    """The item the grounding accuses — ``alta``, or ``media`` when the cut hid it (V:884-901)."""
    sufixo = (
        " [rebaixado: a afirmação está nos registros, no trecho que o corte tirou do verificador]"
        if rebaixado
        else ""
    )
    return VerdictItem(
        severidade="media" if rebaixado else "alta",
        item=f"afirmação sem lastro nos registros da sessão: «{claim}»{sufixo}",
    )


def corpus_para_grounding(
    artifacts_text: str,
    secoes: list[str] | None,
    *,
    section_max_chars: int = SYNTH_PRIOR_SECTION_MAX_CHARS,
    max_chars: int = SYNTH_PRIOR_MAX_CHARS,
) -> str:
    """The cut of the artifacts the grounding verifier really reads (V:434-442)."""
    return cap_prior(
        artifacts_text, secoes, section_max_chars=section_max_chars, max_chars=max_chars
    )


def acusa_claims(
    verdict: Verdict,
    graded: Sequence[VerdictClaim],
    artifacts_text: str,
    artifacts_secoes: list[str] | None,
    *,
    section_max_chars: int = SYNTH_PRIOR_SECTION_MAX_CHARS,
    max_chars: int = SYNTH_PRIOR_MAX_CHARS,
) -> Verdict:
    """Each claim without support becomes a verdict item (V:904-937)."""
    grounding_ok = not any(c.suporte == "sem-lastro" for c in graded)
    corpus_visto = corpus_para_grounding(
        artifacts_text, artifacts_secoes, section_max_chars=section_max_chars, max_chars=max_chars
    )
    cortado = max(0, len(artifacts_text or "") - len(corpus_visto))
    rebaixadas = verdict.claims_rebaixadas_por_corte
    itens = list(verdict.itens)
    for c in graded:
        if c.suporte != "sem-lastro":
            continue
        rebaixa = bool(cortado) and o_corte_escondeu(c.claim, artifacts_text, corpus_visto)
        rebaixadas += int(rebaixa)
        itens.append(item_sem_lastro(c.claim, rebaixado=rebaixa))
    return replace(
        verdict,
        grounding_ok=grounding_ok,
        corpus_grounding_cortado=cortado,
        claims_rebaixadas_por_corte=rebaixadas,
        itens=tuple(itens),
        itens_alta_grounding=sum(1 for c in graded if c.suporte == "sem-lastro") - rebaixadas,
    )


def aplica_grounding(
    verdict: Verdict,
    graded: Sequence[VerdictClaim],
    artifacts_text: str,
    artifacts_secoes: list[str] | None,
    *,
    section_max_chars: int = SYNTH_PRIOR_SECTION_MAX_CHARS,
    max_chars: int = SYNTH_PRIOR_MAX_CHARS,
) -> Verdict:
    """Pure tail of ``_aplica_grounding`` (V:956-958): store the graded claims, then accuse.

    The caller skips grounding entirely when there are no claims or no artifacts text
    (V:949-950)."""
    verdict = replace(verdict, claims=tuple(graded))
    if not graded:
        return verdict
    return acusa_claims(
        verdict,
        graded,
        artifacts_text,
        artifacts_secoes,
        section_max_chars=section_max_chars,
        max_chars=max_chars,
    )


def finaliza_veredito(
    verdict: Verdict,
    rules: Mapping[str, frozenset[str]] = VERDICT_RULES,
    severidades: Mapping[str, str] | None = None,
) -> Verdict:
    """The final verdict is re-derived after grounding (V:1064)."""
    return replace(
        verdict, veredito=derive_verdict(verdict.dimensoes, verdict.itens, rules, severidades)
    )
