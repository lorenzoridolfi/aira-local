"""Valida schemas, regras de cada estágio e integridade da cadeia.

Uso: python -m pesquisa_web.fixtures.validate <dir> <run_id> [--out <arquivo>]

Cadeia GPT Researcher: o mesmo input alimenta a validação (1), que funciona
como gate, e a adaptação (2); pesquisa (3) e pós-processamento (4) recebem o
output imediatamente anterior. Cadeias sem validação começam na adaptação (2).

O validador NUNCA escreve em outputs nem em metadados: o resultado vai para um
relatório próprio (padrão: <dir>/validation-report.json). Sai com código 1 se
algum estágio falhar ou não puder ser validado. Todas as checagens são
mecânicas: referências provam origem da URL, não suporte da afirmação.
"""

from __future__ import annotations

import json
import sys
from calendar import monthrange
from collections.abc import Sequence
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Literal

from omegaconf import DictConfig
from pydantic import BaseModel, TypeAdapter, ValidationError

from ..cli import RESEARCHER_PROFILE, load_configuration
from .render import render_stage4
from .schemas import (
    DecisaoValidacao,
    DroppedClaim,
    FileRef,
    HypothesisVerdict,
    Issue,
    QuestionCoverage,
    RedactedHypothesis,
    RedactedSection,
    Reference,
    Stage2Output,
    Stage3Output,
    Stage4Output,
    Stage4Redaction,
    Stage4Response,
    Stage4StructureDraft,
    StageMetadata,
    StageValidation,
    StructuredClaim,
    TimeWindow,
    ValidationReport,
)
from .write_metadata import NAMES, StageNumber, expected_input

Severity = Literal["error", "warning"]
ValidationStatus = Literal["passed", "passed_with_warnings", "failed", "skipped"]
E: Literal["error"] = "error"
W: Literal["warning"] = "warning"


def _issue(
    sev: Severity,
    code: str,
    path: str,
    msg: str,
    *,
    claim_id: str | None = None,
    question_id: str | None = None,
    hypothesis_id: str | None = None,
    url: str | None = None,
    evidence_ids: list[str] | None = None,
) -> Issue:
    """Build a diagnostic with structured identifiers where applicable."""
    return Issue(
        severity=sev, code=code, path=path, message=msg,
        claim_id=claim_id, question_id=question_id, hypothesis_id=hypothesis_id,
        url=url, evidence_ids=evidence_ids,
    )


def _in_window(d: date, windows: list[TimeWindow]) -> bool:
    return any(w.start <= d <= w.end for w in windows)


def _cycles(graph: dict[str, list[str]]) -> list[list[str]]:
    found: list[list[str]] = []
    state: dict[str, int] = {}
    stack: list[str] = []

    def dfs(n: str) -> None:
        state[n] = 1
        stack.append(n)
        for m in graph.get(n, []):
            if state.get(m) == 1:
                found.append([*stack[stack.index(m) :], m])
            elif m in graph and not state.get(m):
                dfs(m)
        stack.pop()
        state[n] = 2

    for n in graph:
        if not state.get(n):
            dfs(n)
    return found


# ───────────── estágio 2 ─────────────


def check_stage2(s1: Stage2Output) -> list[Issue]:
    """Valida o estágio 2: hipóteses sem enunciado."""
    return [*s1.quality_issues, *[
        _issue(
            W,
            "HYPOTHESIS_UNDEFINED",
            f"hypotheses[{h.id}]",
            "Hipótese sem enunciado; só aceita veredito 'undefined'.",
            hypothesis_id=h.id,
        )
        for h in s1.hypotheses
        if h.statement is None
    ]]


# ───────────── estágio 3 (input: estágio 2) ─────────────


def check_stage3(s1: Stage2Output, s2: Stage3Output, synthetic: bool) -> list[Issue]:
    """Reúne os avisos das execuções do estágio 3.

    Args:
        s1: Output do estágio 2 consumido pela pesquisa.
        s2: Output do estágio 3 a validar.
        synthetic: Indicador legado da origem; evidências genéricas não têm
            regras específicas para exemplos.

    Returns:
        Avisos registrados durante a pesquisa.
    """
    del s1, synthetic
    return [issue for run in s2.researches for issue in run.quality_issues]


# ───────────── estágio 4 (input: estágio 3) ─────────────


def research_source_urls(stage3: Stage3Output) -> dict[str, list[str]]:
    """Resolve URLs por pesquisa, na ordem dos IDs de evidência.

    Args:
        stage3: Pesquisa e evidências já vinculadas pelo schema.

    Returns:
        URLs originais, sem duplicatas, indexadas pelo ID da pesquisa.
    """
    urls = {item.id: item.reference for item in stage3.evidence}
    return {
        run.id: list(dict.fromkeys(
            url for evidence_id in run.evidence_ids
            if (url := urls[evidence_id]) is not None
        ))
        for run in stage3.researches
    }


def stage4_references(
    stage3: Stage3Output, claims: Sequence[StructuredClaim]
) -> list[Reference]:
    """Copia título e URL de cada fonte efetivamente usada.

    Args:
        stage3: Evidências na ordem de coleta.
        claims: Afirmações com suas URLs.

    Returns:
        Bibliografia na ordem da primeira ocorrência de cada URL na entrada.
    """
    remaining = {url for claim in claims for url in claim.source_urls}
    references: list[Reference] = []
    for item in stage3.evidence:
        if item.reference is not None and item.reference in remaining:
            references.append(Reference(title=item.title, url=item.reference))
            remaining.remove(item.reference)
    return references


def _event_interval(value: str) -> tuple[date, date]:
    """Converte a precisão declarada em limites de calendário inclusivos.

    Args:
        value: Ano, ano e mês, ou data completa.

    Returns:
        Primeiro e último dias representados pelo valor.

    Raises:
        ValueError: Se o valor não representar uma data válida do calendário.
    """
    parts = [int(part) for part in value.split("-")]
    year = parts[0]
    first_month = parts[1] if len(parts) >= 2 else 1
    last_month = parts[1] if len(parts) >= 2 else 12
    if len(parts) == 3:
        day = date(year, first_month, parts[2])
        return day, day
    return (
        date(year, first_month, 1),
        date(year, last_month, monthrange(year, last_month)[1]),
    )


def check_stage4_structure(
    stage3: Stage3Output,
    claims: Sequence[StructuredClaim],
    coverage: Sequence[QuestionCoverage],
    verdicts: Sequence[HypothesisVerdict],
) -> list[Issue]:
    """Confere as relações que precisam ser válidas antes da redação.

    Args:
        stage3: Pedido e evidências que fundamentam as relações.
        claims: Afirmações da estruturação.
        coverage: Cobertura proposta para cada pergunta.
        verdicts: Vereditos propostos para as hipóteses.

    Returns:
        Violações mecânicas; não infere o significado das fontes.
    """
    issues: list[Issue] = []

    def fail(
        code: str,
        path: str,
        message: str,
        *,
        claim_id: str | None = None,
        question_id: str | None = None,
        hypothesis_id: str | None = None,
        url: str | None = None,
        severity: Severity = E,
    ) -> None:
        """Acumula um diagnóstico de estruturação.

        Args:
            code: Identificador estável do erro.
            path: Localização do valor rejeitado.
            message: Explicação da regra violada.
            claim_id: Afirmação afetada.
            question_id: Pergunta afetada.
            hypothesis_id: Hipótese afetada.
            url: URL afetada.
            severity: Gravidade do diagnóstico.
        """
        issues.append(
            _issue(
                severity,
                code,
                path,
                message,
                claim_id=claim_id,
                question_id=question_id,
                hypothesis_id=hypothesis_id,
                url=url,
            )
        )

    request = stage3.request
    questions = {question.id: question for question in request.questions}
    claims_by_id = {claim.id: claim for claim in claims}
    urls_by_run = research_source_urls(stage3)
    fields = request.output_contract.fields
    direct_facts: dict[str, StructuredClaim] = {}
    seen_claim_ids: set[str] = set()
    for claim in claims:
        path = f"claims[{claim.id}]"
        if claim.id in seen_claim_ids:
            fail("DUPLICATE_CLAIM", path, "IDs duplicados.", claim_id=claim.id)
        seen_claim_ids.add(claim.id)
        if (fields and claim.field not in fields) or (
            not fields and claim.field is not None
        ):
            fail(
                "CLAIM_FIELD_UNKNOWN",
                path,
                "Campo fora do contrato.",
                claim_id=claim.id,
            )
        for ids, known, code in (
            (claim.question_ids, set(questions), "UNKNOWN_QUESTION"),
            (claim.research_ids, set(urls_by_run), "UNKNOWN_RESEARCH"),
            (claim.based_on, set(claims_by_id), "UNKNOWN_CLAIM_REF"),
        ):
            for unknown in sorted(set(ids) - known):
                fail(
                    code,
                    path,
                    f"{unknown!r} não existe.",
                    claim_id=claim.id,
                    question_id=unknown if code == "UNKNOWN_QUESTION" else None,
                )
            if len(set(ids)) != len(ids):
                fail(
                    "DUPLICATE_CLAIM_LINK",
                    path,
                    "Vínculos repetidos.",
                    claim_id=claim.id,
                )
        linked_urls = {
            url for run_id in claim.research_ids for url in urls_by_run.get(run_id, [])
        }
        if claim.kind == "fact" and not claim.source_urls:
            fail("CLAIM_SOURCE_URL", path, "URL ausente.", claim_id=claim.id)
        for url in dict.fromkeys(claim.source_urls):
            if url not in linked_urls:
                fail(
                    "CLAIM_SOURCE_URL",
                    path,
                    "URL fora do vínculo.",
                    claim_id=claim.id,
                    url=url,
                )
        if claim.evidence_grade == "direct" and claim.scope_note is not None:
            fail(
                "DIRECT_SCOPE_MISMATCH",
                path,
                "Escopo incompatível com grau direto.",
                claim_id=claim.id,
            )
        windows = [
            window
            for qid in claim.question_ids
            if qid in questions and (window := questions[qid].time_window) is not None
        ]
        if claim.event_date not in (None, "unknown"):
            try:
                first, last = _event_interval(claim.event_date)
            except ValueError:
                fail(
                    "CLAIM_EVENT_DATE",
                    path,
                    "Data de calendário inválida.",
                    claim_id=claim.id,
                )
            else:
                outside = last > request.as_of or any(
                    first < window.start or last > window.end for window in windows
                )
                if outside and (
                    claim.evidence_grade == "direct" or claim.scope_note is None
                ):
                    fail(
                        "CLAIM_OUTSIDE_WINDOW",
                        path,
                        "Data incompatível exige grau não direto e nota de escopo.",
                        claim_id=claim.id,
                    )
        if claim.kind == "fact" and claim.evidence_grade == "direct":
            direct_facts[claim.id] = claim
    for cycle in _cycles({claim.id: claim.based_on for claim in claims}):
        fail("BASED_ON_CYCLE", "claims", " → ".join(cycle), claim_id=cycle[-2])
    if [item.question_id for item in coverage] != list(questions):
        fail("COVERAGE_ORDER", "question_coverage", "Exige uma cobertura por pergunta.")
    for item in coverage:
        path = f"question_coverage[{item.question_id}]"
        if item.status == "answered" and not any(
            item.question_id in claim.question_ids for claim in direct_facts.values()
        ):
            fail(
                "COVERAGE_WITHOUT_DIRECT_FACT",
                path,
                "Cobertura exige fato direto.",
                question_id=item.question_id,
            )
        if item.status != "answered" and not (item.gap or "").strip():
            fail(
                "COVERAGE_GAP",
                path,
                "Lacuna deve explicar a parte aberta.",
                question_id=item.question_id,
                severity=W,
            )
    hypotheses = {hypothesis.id: hypothesis for hypothesis in request.hypotheses}
    if [item.hypothesis_id for item in verdicts] != list(hypotheses):
        fail("VERDICT_ORDER", "hypothesis_verdicts", "Exige um veredito por hipótese.")
    for verdict in verdicts:
        path = f"hypothesis_verdicts[{verdict.hypothesis_id}]"
        hypothesis = hypotheses.get(verdict.hypothesis_id)
        if hypothesis is not None and (
            (verdict.verdict == "undefined") != (hypothesis.statement is None)
        ):
            fail(
                "VERDICT_STATEMENT",
                path,
                "Hipótese sem enunciado exige undefined.",
                hypothesis_id=verdict.hypothesis_id,
            )
        unique_ids = set(verdict.claim_ids)
        if unique_ids - claims_by_id.keys() or len(unique_ids) != len(
            verdict.claim_ids
        ):
            fail(
                "VERDICT_CLAIM_LINK",
                path,
                "Vínculo inexistente ou repetido.",
                hypothesis_id=verdict.hypothesis_id,
            )
        linked_facts = [
            direct_facts[cid] for cid in verdict.claim_ids if cid in direct_facts
        ]
        linked_sources = {url for claim in linked_facts for url in claim.source_urls}
        if (verdict.verdict == "supports" and len(linked_sources) < 2) or (
            verdict.verdict == "refutes" and not linked_facts
        ):
            fail(
                "VERDICT_WITHOUT_EVIDENCE",
                path,
                "Falta evidência direta mínima.",
                hypothesis_id=verdict.hypothesis_id,
            )
    return issues


_VERDICT_LABELS = {
    "supports": "sustentada",
    "refutes": "não sustentada",
    "inconclusive": "inconclusiva",
    "undefined": "sem enunciado",
}


def correct_stage4_structure(
    stage3: Stage3Output,
    draft: Stage4StructureDraft,
    configuration: DictConfig,
) -> tuple[Stage4StructureDraft, list[Issue], list[DroppedClaim]]:
    """Correct recoverable structured relationships before editorial composition.

    Args:
        stage3: Research projection used for structuring.
        draft: Original parsed structured response.
        configuration: Hydra node containing correction texts.

    Returns:
        Corrected structure, warnings and original discarded claims/citations.

    Raises:
        ValueError: If no usable claim remains.
    """
    issues: list[Issue] = []
    drops: list[DroppedClaim] = []
    questions = {q.id: q for q in stage3.request.questions}
    hypotheses = {h.id: h for h in stage3.request.hypotheses}
    fields: list[str | None] = list(stage3.request.output_contract.fields) or [None]
    urls_by_run = research_source_urls(stage3)
    claims: dict[str, StructuredClaim] = {}
    originals: dict[str, StructuredClaim] = {}
    seen: set[str] = set()

    def warn(
        claim: StructuredClaim,
        code: str,
        message: str,
        *,
        question_id: str | None = None,
        url: str | None = None,
    ) -> None:
        issues.append(
            _issue(
                W,
                code,
                f"claims[{claim.id}]",
                message,
                claim_id=claim.id,
                question_id=question_id,
                url=url,
            )
        )

    def discard(
        original: StructuredClaim,
        reason: Literal[
            "DUPLICATE_CLAIM",
            "CLAIM_FIELD_UNKNOWN",
            "UNKNOWN_QUESTION",
            "UNKNOWN_RESEARCH",
            "UNKNOWN_CLAIM_REF",
            "CLAIM_SOURCE_URL",
            "BASED_ON_CYCLE",
            "CLAIM_TYPE_BASIS",
        ],
        message: str,
    ) -> None:
        warn(original, reason, message)
        drops.append(
            DroppedClaim(
                claim_id=original.id,
                motivo=reason,
                detalhe=message,
                original_claim=original,
            )
        )

    for original in draft.claims:
        if original.id in seen:
            discard(original, "DUPLICATE_CLAIM", "ID duplicado.")
            continue
        seen.add(original.id)
        if original.field not in fields:
            discard(original, "CLAIM_FIELD_UNKNOWN", "Campo fora do contrato.")
            continue
        question_ids = [
            qid for qid in dict.fromkeys(original.question_ids) if qid in questions
        ]
        research_ids = [
            rid for rid in dict.fromkeys(original.research_ids) if rid in urls_by_run
        ]
        for qid in dict.fromkeys(original.question_ids):
            if qid not in questions:
                warn(
                    original,
                    "UNKNOWN_QUESTION",
                    "Pergunta inexistente.",
                    question_id=qid,
                )
        if original.question_ids and not question_ids:
            discard(original, "UNKNOWN_QUESTION", "Nenhuma pergunta vinculada válida.")
            continue
        if original.research_ids and not research_ids:
            discard(original, "UNKNOWN_RESEARCH", "Nenhuma pesquisa vinculada válida.")
            continue
        if set(original.research_ids) - urls_by_run.keys():
            warn(original, "UNKNOWN_RESEARCH", "Pesquisa inexistente.")
        based_on = list(dict.fromkeys(original.based_on))
        if any(
            len(ids) != len(set(ids))
            for ids in (original.question_ids, original.research_ids, original.based_on)
        ):
            warn(original, "DUPLICATE_CLAIM_LINK", "Vínculos repetidos removidos.")
        linked_urls = {url for rid in research_ids for url in urls_by_run[rid]}
        source_urls = [url for url in original.source_urls if url in linked_urls]
        for url in original.source_urls:
            if url not in linked_urls:
                warn(original, "CLAIM_SOURCE_URL", "URL fora do vínculo.", url=url)
                drops.append(
                    DroppedClaim(
                        claim_id=original.id,
                        motivo="citation_invalid",
                        detalhe=f"URL fora do vínculo: {url}",
                        original_claim=original,
                    )
                )
        if original.kind == "fact" and not source_urls:
            discard(original, "CLAIM_SOURCE_URL", "Fato sem URL válida.")
            continue
        grade, note, event_date = (
            original.evidence_grade,
            original.scope_note,
            original.event_date,
        )
        if grade == "direct" and note is not None:
            grade = "indirect"
            warn(
                original, "DIRECT_SCOPE_MISMATCH", "Grau direto alterado para indireto."
            )
        if event_date not in (None, "unknown"):
            try:
                first, last = _event_interval(event_date)
            except ValueError:
                event_date = "unknown"
                warn(
                    original, "CLAIM_EVENT_DATE", "Data inválida alterada para unknown."
                )
            else:
                windows = [
                    window
                    for qid in question_ids
                    if (window := questions[qid].time_window) is not None
                ]
                if (
                    last > stage3.request.as_of
                    or any(
                        first < window.start or last > window.end for window in windows
                    )
                ) and (grade == "direct" or note is None):
                    grade = "indirect"
                    note = note or configuration.outside_window_scope_note
                    warn(
                        original,
                        "CLAIM_OUTSIDE_WINDOW",
                        "Data fora da janela; grau indireto.",
                    )
        claims[original.id] = original.model_copy(
            update={
                "question_ids": question_ids,
                "research_ids": research_ids,
                "based_on": based_on,
                "source_urls": source_urls,
                "evidence_grade": grade,
                "scope_note": note,
                "event_date": event_date,
            }
        )
        originals[original.id] = original

    while True:
        changed = False
        for cid, claim in list(claims.items()):
            links = [link for link in claim.based_on if link in claims and link != cid]
            if links != claim.based_on:
                reason: Literal["UNKNOWN_CLAIM_REF", "CLAIM_TYPE_BASIS"] = (
                    "UNKNOWN_CLAIM_REF"
                    if any(link not in claims for link in claim.based_on)
                    else "CLAIM_TYPE_BASIS"
                )
                warn(claim, reason, "Referência inválida removida.")
                if claim.kind == "inference" and not links:
                    discard(originals[cid], reason, "Inferência sem base.")
                    del claims[cid]
                    changed = True
                    continue
                claim = claim.model_copy(update={"based_on": links})
                claims[cid] = claim
                changed = True
            if (
                (claim.kind == "fact" and not claim.research_ids)
                or (
                    claim.kind == "inference"
                    and not (claim.based_on and claim.rationale)
                )
                or (
                    claim.kind == "premise"
                    and not (claim.based_on or claim.research_ids or claim.rationale)
                )
            ):
                discard(originals[cid], "CLAIM_TYPE_BASIS", "Base exigida ausente.")
                del claims[cid]
                changed = True
        for cycle in _cycles({cid: claim.based_on for cid, claim in claims.items()}):
            cid, target = cycle[-2:]
            if cid not in claims:
                continue
            claim = claims[cid]
            if target not in claim.based_on:
                continue
            links = [link for link in claim.based_on if link != target]
            warn(claim, "BASED_ON_CYCLE", "Aresta que fecha o ciclo removida.")
            if claim.kind == "inference" and not links:
                discard(originals[cid], "BASED_ON_CYCLE", "Inferência sem base.")
                del claims[cid]
            else:
                claims[cid] = claim.model_copy(update={"based_on": links})
            changed = True
        if not changed:
            break
    if not any(set(claim.question_ids) & questions.keys() for claim in claims.values()):
        raise ValueError("Nenhuma afirmação válida para responder às perguntas.")

    direct = {
        cid: claim
        for cid, claim in claims.items()
        if claim.kind == "fact" and claim.evidence_grade == "direct"
    }
    empty_questions = {
        qid
        for run in stage3.researches
        if not run.evidence_ids or (run.report is None and not run.research_context)
        for qid in run.question_ids
    }
    coverage_by_id: dict[str, QuestionCoverage] = {}
    for proposed_coverage in draft.question_coverage:
        if proposed_coverage.question_id in questions:
            coverage_by_id.setdefault(proposed_coverage.question_id, proposed_coverage)
    if [item.question_id for item in draft.question_coverage] != list(questions):
        issues.append(
            _issue(
                W,
                "COVERAGE_ORDER",
                "question_coverage",
                "Cobertura ajustada à ordem das perguntas.",
            )
        )
    coverage: list[QuestionCoverage] = []
    for qid in questions:
        item = coverage_by_id.get(qid)
        if item is None:
            issues.append(
                _issue(
                    W,
                    "COVERAGE_ORDER",
                    "question_coverage",
                    "Cobertura ausente.",
                    question_id=qid,
                )
            )
            item = QuestionCoverage(
                question_id=qid, status="not_found", gap=configuration.coverage_gap
            )
        if (
            item.status == "answered"
            and not any(qid in claim.question_ids for claim in direct.values())
        ) or (qid in empty_questions and item.status != "not_found"):
            status = (
                "partial"
                if qid not in empty_questions
                and any(qid in claim.question_ids for claim in claims.values())
                else "not_found"
            )
            item = item.model_copy(
                update={"status": status, "gap": configuration.coverage_gap}
            )
            issues.append(
                _issue(
                    W,
                    "COVERAGE_WITHOUT_DIRECT_FACT",
                    "question_coverage",
                    "Cobertura rebaixada.",
                    question_id=qid,
                )
            )
        if (item.status == "answered" and item.gap is not None) or (
            item.status != "answered" and not (item.gap or "").strip()
        ):
            item = item.model_copy(
                update={
                    "gap": None
                    if item.status == "answered"
                    else configuration.coverage_gap
                }
            )
            issues.append(
                _issue(
                    W,
                    "COVERAGE_GAP",
                    "question_coverage",
                    "Lacuna corrigida.",
                    question_id=qid,
                )
            )
        coverage.append(item)
    verdict_by_id: dict[str, HypothesisVerdict] = {}
    for proposed_verdict in draft.hypothesis_verdicts:
        if proposed_verdict.hypothesis_id in hypotheses:
            verdict_by_id.setdefault(proposed_verdict.hypothesis_id, proposed_verdict)
    if [item.hypothesis_id for item in draft.hypothesis_verdicts] != list(hypotheses):
        issues.append(
            _issue(
                W,
                "VERDICT_ORDER",
                "hypothesis_verdicts",
                "Vereditos ajustados à ordem das hipóteses.",
            )
        )
    verdicts: list[HypothesisVerdict] = []
    for hid, hypothesis in hypotheses.items():
        verdict_item = verdict_by_id.get(hid)
        if verdict_item is None:
            verdict_item = HypothesisVerdict(
                hypothesis_id=hid,
                verdict="undefined" if hypothesis.statement is None else "inconclusive",
                rationale=configuration.missing_verdict_rationale,
            )
            issues.append(
                _issue(
                    W,
                    "VERDICT_ORDER",
                    "hypothesis_verdicts",
                    "Veredito ausente.",
                    hypothesis_id=hid,
                )
            )
        verdict = verdict_item.verdict
        if (verdict == "undefined") != (hypothesis.statement is None):
            verdict = "undefined" if hypothesis.statement is None else "inconclusive"
            issues.append(
                _issue(
                    W,
                    "VERDICT_STATEMENT",
                    "hypothesis_verdicts",
                    "Veredito ajustado ao enunciado.",
                    hypothesis_id=hid,
                )
            )
        links = [cid for cid in dict.fromkeys(verdict_item.claim_ids) if cid in claims]
        if links != verdict_item.claim_ids:
            issues.append(
                _issue(
                    W,
                    "VERDICT_CLAIM_LINK",
                    "hypothesis_verdicts",
                    "Vínculos inválidos removidos.",
                    hypothesis_id=hid,
                )
            )
        facts = [direct[cid] for cid in links if cid in direct]
        if (
            verdict == "supports"
            and len({url for fact in facts for url in fact.source_urls}) < 2
        ) or (verdict == "refutes" and not facts):
            verdict = "inconclusive"
            issues.append(
                _issue(
                    W,
                    "VERDICT_WITHOUT_EVIDENCE",
                    "hypothesis_verdicts",
                    "Falta evidência direta mínima.",
                    hypothesis_id=hid,
                )
            )
        verdicts.append(
            verdict_item.model_copy(update={"verdict": verdict, "claim_ids": links})
        )
    return (
        draft.model_copy(
            update={
                "claims": list(claims.values()),
                "question_coverage": coverage,
                "hypothesis_verdicts": verdicts,
            }
        ),
        issues,
        drops,
    )


def correct_stage4_redaction(
    stage3: Stage3Output,
    verdicts: Sequence[HypothesisVerdict],
    redaction: Stage4Redaction,
) -> tuple[Stage4Redaction, list[Issue]]:
    """Correct editorial relationships without generating report prose.

    Args:
        stage3: Research and output contract.
        verdicts: Corrected hypothesis verdicts.
        redaction: Original editorial response.

    Returns:
        Corrected editorial response and warnings.

    Raises:
        ValueError: If no usable section remains.
    """
    issues: list[Issue] = []
    fields: list[str | None] = list(stage3.request.output_contract.fields) or [None]
    sections: dict[str | None, RedactedSection] = {}
    for section in redaction.sections:
        if section.field in fields:
            sections.setdefault(section.field, section)
    if not sections:
        raise ValueError("REDACTION_SECTION_ORDER: nenhuma seção utilizável.")
    if len(sections) != len(redaction.sections) or set(sections) != set(fields):
        issues.append(
            _issue(
                W,
                "REDACTION_SECTION_ORDER",
                "redaction.sections",
                "Seções inválidas retiradas ou faltantes.",
            )
        )
    expected = {item.hypothesis_id: item for item in verdicts}
    observed: dict[str, RedactedHypothesis] = {}
    for proposed in redaction.hypotheses:
        if proposed.hypothesis_id not in expected or proposed.hypothesis_id in observed:
            issues.append(
                _issue(
                    W,
                    "REDACTION_VERDICTS",
                    "redaction.hypotheses",
                    "Hipótese desconhecida ou repetida.",
                    hypothesis_id=proposed.hypothesis_id,
                )
            )
        else:
            observed[proposed.hypothesis_id] = proposed
    hypotheses = []
    for hid, verdict in expected.items():
        item = observed.get(hid)
        label = _VERDICT_LABELS[verdict.verdict]
        if item is None or item.label != label:
            issues.append(
                _issue(
                    W,
                    "REDACTION_VERDICTS",
                    "redaction.hypotheses",
                    "Apresentação ajustada ao veredito.",
                    hypothesis_id=hid,
                )
            )
        hypotheses.append(
            RedactedHypothesis.model_validate(
                {
                    "hypothesis_id": hid,
                    "label": label,
                    "justification": item.justification
                    if item is not None
                    else verdict.rationale,
                }
            )
        )
    if list(observed) != list(expected) and set(observed) == set(expected):
        issues.append(
            _issue(
                W,
                "REDACTION_VERDICTS",
                "redaction.hypotheses",
                "Hipóteses reordenadas.",
            )
        )
    result = redaction.model_copy(
        update={
            "sections": list(sections.values()),
            "hypotheses": hypotheses,
        }
    )
    max_words = stage3.request.output_contract.max_words
    if max_words is not None and _redaction_word_count(result) > max_words:
        issues.append(
            _issue(W, "REDACTION_WORD_LIMIT", "redaction", "Redação excede max_words.")
        )
    return result, issues


def _redaction_word_count(redaction: Stage4Redaction) -> int:
    """Count the editorial words using the existing counting rule."""
    return sum(len(section.text.split()) for section in redaction.sections) + sum(
        len(item.justification.split()) for item in redaction.hypotheses
    )


def check_stage4_redaction(
    stage3: Stage3Output,
    verdicts: Sequence[HypothesisVerdict],
    redaction: Stage4Redaction,
) -> list[Issue]:
    """Confere as seções, os vereditos e o limite de palavras.

    Args:
        stage3: Pesquisa com os campos e o limite do contrato de saída.
        verdicts: Vereditos que determinam os rótulos.
        redaction: Resultado editorial a verificar.

    Returns:
        Violações mecânicas de redação.
    """
    issues: list[Issue] = []
    request = stage3.request
    fields: list[str | None] = list(request.output_contract.fields) or [None]
    section_fields = [section.field for section in redaction.sections]
    if len(section_fields) != len(fields) or set(section_fields) != set(fields):
        issues.append(
            _issue(
                W
                if section_fields
                and len(set(section_fields)) == len(section_fields)
                and set(section_fields) <= set(fields)
                else E,
                "REDACTION_SECTION_ORDER",
                "redaction.sections",
                "Exige exatamente uma seção por campo do contrato.",
            )
        )
    if [(item.hypothesis_id, item.label) for item in redaction.hypotheses] != [
        (item.hypothesis_id, _VERDICT_LABELS[item.verdict]) for item in verdicts
    ]:
        issues.append(_issue(
            E, "REDACTION_VERDICTS", "redaction.hypotheses",
            "Hipóteses ou rótulos divergem dos vereditos.",
        ))
    max_words = request.output_contract.max_words
    word_count = _redaction_word_count(redaction)
    if max_words is not None and word_count > max_words:
        issues.append(_issue(
            W, "REDACTION_WORD_LIMIT", "redaction", "Redação excede max_words.",
        ))
    return issues


def check_stage4(s2: Stage3Output, s3: Stage4Output) -> list[Issue]:
    """Valida o estágio 4 contra o estágio 3, seu único input.

    Args:
        s2: Output do estágio 3 consumido pelo pós-processamento.
        s3: Output do estágio 4 a validar.

    Returns:
        Issues de referências, cobertura, vereditos, evidências e render.
    """
    out: list[Issue] = []
    if s3.redaction is not None:
        claims = [claim for claim in s3.claims if isinstance(claim, StructuredClaim)]
        out.extend(check_stage4_structure(
            s2, claims, s3.question_coverage, s3.hypothesis_verdicts,
        ))
        out.extend(check_stage4_redaction(
            s2, s3.hypothesis_verdicts, s3.redaction,
        ))
        if s3.discards:
            out.append(_issue(
                E, "STRUCTURE_DISCARDS", "discards", "Lista deve ser vazia.",
            ))
        if s3.references != stage4_references(s2, claims):
            out.append(_issue(
                E, "BIBLIOGRAPHY_MISMATCH", "references",
                "Referências diferentes das fontes usadas na Etapa 3.",
            ))
    else:
        out.extend(_check_stage4_legacy(s2, s3))
    out.extend(_check_stage4_render(s2, s3))
    return out


def _check_stage4_legacy(s2: Stage3Output, s3: Stage4Output) -> list[Issue]:
    """Aplica as regras históricas às saídas sem redação estruturada.

    Args:
        s2: Pesquisa que fornece as perguntas e evidências.
        s3: Relatório no formato legado.

    Returns:
        Diagnósticos de vínculos, cobertura, datas e referências.
    """
    out: list[Issue] = []
    req = s2.request
    qs = {q.id: q for q in req.questions}
    hyps = {h.id: h for h in req.hypotheses}
    evidence = {item.id: item for item in s2.evidence}
    research_ids = {research.id for research in s2.researches}
    claims = {c.id: c for c in s3.claims}
    fields = req.output_contract.fields
    available_urls = {
        item.reference for item in s2.evidence if item.reference is not None
    }

    for i, reference in enumerate(s3.references):
        if reference.url not in available_urls:
            out.append(
                _issue(
                    E,
                    "UNKNOWN_REFERENCE_URL",
                    f"references[{i}].url",
                    f"{reference.url} não existe nas fontes do estágio 3.",
                )
            )

    for c in s3.claims:
        p = f"claims[{c.id}]"
        if (c.field not in fields) if fields else (c.field is not None):
            out.append(
                _issue(
                    E,
                    "CLAIM_FIELD_UNKNOWN",
                    p,
                    f"{c.field!r} fora do contrato {fields}.",
                )
            )
        for qid in [q for q in c.question_ids if q not in qs]:
            out.append(_issue(E, "UNKNOWN_QUESTION", p, f"{qid} não existe."))
        for ref in [r for r in c.based_on if r not in claims]:
            out.append(
                _issue(
                    E,
                    "UNKNOWN_CLAIM_REF",
                    p,
                    f"based_on aponta para {ref} inexistente.",
                )
            )
        for i, research_id in enumerate(c.research_ids):
            if research_id not in research_ids:
                out.append(
                    _issue(
                        E,
                        "UNKNOWN_RESEARCH",
                        f"{p}.research_ids[{i}]",
                        f"{research_id} não existe no estágio 3.",
                    )
                )
        windows: list[TimeWindow] = []
        for question_id in c.question_ids:
            window = qs[question_id].time_window if question_id in qs else None
            if window is not None:
                windows.append(window)
        if (
            isinstance(c.event_date, date) and windows
            and not _in_window(c.event_date, windows)
        ):
            out.append(
                _issue(
                    W,
                    "CLAIM_OUTSIDE_WINDOW",
                    p,
                    f"{c.event_date} fora da janela das perguntas.",
                )
            )

    for cyc in _cycles({c.id: c.based_on for c in s3.claims}):
        out.append(_issue(E, "BASED_ON_CYCLE", "claims", " → ".join(cyc)))

    for f in fields:
        if not any(c.field == f for c in s3.claims):
            out.append(
                _issue(
                    E,
                    "FIELD_EMPTY",
                    f"fields[{f}]",
                    "Bloco do contrato sem nenhuma claim.",
                )
            )

    cov_ids = [c.question_id for c in s3.question_coverage]
    for qid in [q for q in cov_ids if q not in qs]:
        out.append(
            _issue(
                E,
                "UNKNOWN_QUESTION",
                f"question_coverage[{qid}]",
                "Pergunta inexistente.",
            )
        )
    for qid in [q for q in qs if q not in cov_ids]:
        out.append(
            _issue(
                E,
                "COVERAGE_MISSING",
                f"question_coverage[{qid}]",
                "Pergunta sem status de cobertura.",
            )
        )
    if [q for q in cov_ids if q in qs] != [q for q in qs if q in cov_ids]:
        out.append(
            _issue(
                E,
                "COVERAGE_ORDER",
                "question_coverage",
                "Ordem diferente da ordem das perguntas.",
            )
        )
    for cov in s3.question_coverage:
        if (
            cov.question_id in qs
            and cov.status != "not_found"
            and not any(cov.question_id in c.question_ids for c in s3.claims)
        ):
            out.append(
                _issue(
                    E,
                    "COVERAGE_WITHOUT_CLAIMS",
                    f"question_coverage[{cov.question_id}]",
                    f"Status {cov.status} mas nenhuma claim responde à pergunta.",
                )
            )

    ver = {v.hypothesis_id: v for v in s3.hypothesis_verdicts}
    for hid in [h for h in ver if h not in hyps]:
        out.append(
            _issue(
                E,
                "UNKNOWN_HYPOTHESIS",
                f"hypothesis_verdicts[{hid}]",
                "Hipótese inexistente.",
            )
        )
    for hid, h in hyps.items():
        v = ver.get(hid)
        if v is None:
            out.append(
                _issue(
                    E,
                    "VERDICT_MISSING",
                    f"hypothesis_verdicts[{hid}]",
                    "Hipótese sem veredito.",
                )
            )
            continue
        if h.statement is None and v.verdict != "undefined":
            out.append(
                _issue(
                    E,
                    "VERDICT_WITHOUT_STATEMENT",
                    f"hypothesis_verdicts[{hid}]",
                    f"Veredito {v.verdict!r} para hipótese sem enunciado.",
                )
            )
        if h.statement is not None and v.verdict == "undefined":
            out.append(
                _issue(
                    E,
                    "VERDICT_IGNORES_STATEMENT",
                    f"hypothesis_verdicts[{hid}]",
                    "Hipótese tem enunciado; 'undefined' não se aplica.",
                )
            )
        if v.verdict in ("supports", "refutes") and not v.claim_ids:
            out.append(
                _issue(
                    E,
                    "VERDICT_WITHOUT_EVIDENCE",
                    f"hypothesis_verdicts[{hid}]",
                    "Veredito sem claims.",
                )
            )
        for ref in [r for r in v.claim_ids if r not in claims]:
            out.append(
                _issue(
                    E,
                    "UNKNOWN_CLAIM_REF",
                    f"hypothesis_verdicts[{hid}]",
                    f"{ref} inexistente.",
                )
            )

    referenced_urls = {reference.url for reference in s3.references}
    descartadas: dict[str, str] = {}
    for i, d in enumerate(s3.discards):
        if d.evidence_id not in evidence:
            out.append(
                _issue(
                    E,
                    "UNKNOWN_EVIDENCE",
                    f"discards[{i}]",
                    f"{d.evidence_id} não existe.",
                )
            )
        if (
            d.evidence_id in descartadas
            and descartadas[d.evidence_id] != d.reason
        ):
            out.append(
                _issue(
                    E,
                    "CONTRADICTORY_DISCARD",
                    f"discards[{i}]",
                    f"{d.evidence_id} descartada com motivos diferentes.",
                )
            )
        descartadas.setdefault(d.evidence_id, d.reason)
    uses_report_provenance = any(claim.research_ids for claim in s3.claims)
    if not uses_report_provenance:
        for item in s2.evidence:
            if item.reference not in referenced_urls and item.id not in descartadas:
                out.append(
                    _issue(
                        W,
                        "EVIDENCE_UNACCOUNTED",
                        f"evidence[{item.id}]",
                        "Evidência nem referenciada nem descartada.",
                    )
                )

    return out


def _check_stage4_render(s2: Stage3Output, s3: Stage4Output) -> list[Issue]:
    """Confere a igualdade do Markdown com a renderização dos dados.

    Args:
        s2: Pesquisa e pedido consumidos pela redação.
        s3: Saída persistida a comparar com a nova montagem.

    Returns:
        Erros de montagem ou de divergência entre os textos.
    """
    out: list[Issue] = []
    try:
        esperado = render_stage4(s2, s3)
    except Exception as e:  # inconsistências já reportadas acima
        out.append(
            _issue(
                E,
                "RENDER_FAILED",
                "rendered_markdown",
                f"Não foi possível renderizar: {e}",
            )
        )
    else:
        if s3.rendered_markdown != esperado:
            out.append(
                _issue(
                    E,
                    "RENDER_MISMATCH",
                    "rendered_markdown",
                    "Markdown diferente da renderização determinística dos dados.",
                )
            )
    return out


# ───────────── integridade da cadeia (metadados) ─────────────


def _resolve(d: Path, path: str) -> Path:
    p = Path(path)
    return p if p.is_absolute() else d / p


def _check_ref(d: Path, ref: FileRef, code: str, where: str, what: str) -> list[Issue]:
    """Confere a existência do caminho referenciado."""
    p = _resolve(d, ref.path)
    if not p.exists():
        return [_issue(E, code, where, f"{what} {ref.path} não existe.")]
    return []


def _check_expected_predecessor(
    stage: StageNumber, ref: FileRef, configuration: DictConfig
) -> list[Issue]:
    """Confere o caminho lógico do predecessor imediato de uma etapa.

    Args:
        stage: Etapa que declara a referência.
        ref: Referência ao input declarada nos metadados.
        configuration: Padrões de nomes da cadeia.

    Returns:
        Um erro se o caminho não indicar o predecessor exigido.
    """
    expected = expected_input(stage, configuration.filenames.stage_output_pattern)
    if expected is None or ref.path == expected:
        return []
    return [
        _issue(
            E,
            "INPUT_PATH_UNEXPECTED",
            configuration.filenames.stage_metadata_pattern.format(stage=stage),
            f"input {ref.path!r}; o predecessor imediato é {expected!r}.",
        )
    ]


def _check_common_external_input(
    metas: dict[StageNumber, StageMetadata | None],
    configuration: DictConfig,
) -> list[Issue]:
    """Confere o input externo comum quando as duas etapas existem.

    Args:
        metas: Metadados das etapas selecionadas.
        configuration: Padrões de nomes da cadeia.

    Returns:
        Um erro da etapa 2 se as referências das etapas 1 e 2 divergirem.
    """
    stage1 = metas.get(1)
    stage2 = metas.get(2)
    if (
        stage1 is not None
        and stage2 is not None
        and stage1.inputs[0].path != stage2.inputs[0].path
    ):
        return [
            _issue(
                E,
                "INPUT_PROVENANCE_MISMATCH",
                configuration.filenames.stage_metadata_pattern.format(stage=2),
                "A etapa 2 deve referenciar o mesmo input externo da etapa 1.",
            )
        ]
    return []


def check_metadata_provenance(
    metas: dict[StageNumber, StageMetadata | None],
    *,
    configuration: DictConfig,
) -> dict[StageNumber, list[Issue]]:
    """Valida somente as relações lógicas entre inputs dos estágios.

    Args:
        metas: Metadados por estágio; ``None`` onde estiverem ausentes.
        configuration: Padrões de nomes da cadeia.

    Returns:
        Issues de predecessor imediato e do input externo comum às etapas 1 e 2.
    """
    out = {
        stage: _check_expected_predecessor(stage, metadata.inputs[0], configuration)
        if metadata is not None
        else []
        for stage, metadata in metas.items()
    }
    if 2 in out:
        out[2].extend(_check_common_external_input(metas, configuration))
    return out


def check_chain_integrity(
    d: Path, run_id: str, metas: dict[StageNumber, StageMetadata | None],
    *, configuration: DictConfig,
) -> dict[StageNumber, list[Issue]]:
    """Valida os metadados dos estágios executados como cadeia física.

    Args:
        d: Diretório da execução.
        run_id: Identificador da execução esperado em todos os metadados.
        metas: Metadados por estágio; None onde estiverem ausentes.
        configuration: Padrões de nomes da cadeia.

    Returns:
        Issues de run, origem, pares estágio/nome e referências físicas.
    """
    stages = tuple(metas)
    out: dict[StageNumber, list[Issue]] = {stage: [] for stage in stages}
    origens = {m.origin for m in metas.values() if m}
    if len(origens) > 1:
        out[stages[0]].append(
            _issue(
                E,
                "MIXED_ORIGIN",
                "metadata",
                f"Estágios com origens diferentes: {sorted(origens)}.",
            )
        )
    for n, m in metas.items():
        where = configuration.filenames.stage_metadata_pattern.format(stage=n)
        if m is None:
            out[n].append(
                _issue(
                    E,
                    "METADATA_MISSING",
                    where,
                    "Sem metadados; a cadeia não é provada.",
                )
            )
            continue
        if m.run_id != run_id:
            out[n].append(
                _issue(
                    E,
                    "RUN_ID_MISMATCH",
                    where,
                    f"run_id {m.run_id!r} ≠ solicitado {run_id!r}.",
                )
            )
        if m.stage != n:
            out[n].append(
                _issue(E, "METADATA_STAGE_MISMATCH", where, f"stage={m.stage}.")
            )
        if m.stage_name != NAMES[m.stage]:
            out[n].append(
                _issue(
                    E,
                    "METADATA_STAGE_NAME_MISMATCH",
                    where,
                    f"stage_name={m.stage_name!r}.",
                )
            )
        if m.output.path != configuration.filenames.stage_output_pattern.format(
            stage=n
        ):
            out[n].append(
                _issue(E, "OUTPUT_PATH_UNEXPECTED", where, f"output {m.output.path!r}.")
        )
        out[n] += _check_ref(d, m.output, "METADATA_OUTPUT_MISMATCH", where, "Saída")
        (ref,) = m.inputs  # o schema garante exatamente um
        out[n] += _check_expected_predecessor(n, ref, configuration)
        out[n] += _check_ref(d, ref, "INPUT_ARTIFACT_MISMATCH", where, "Input")
    if 2 in out:
        out[2].extend(_check_common_external_input(metas, configuration))
    return out


# ───────────── execução ─────────────


def _load[ModelT: BaseModel](
    model: type[ModelT], path: Path, issues: list[Issue], encoding: str
) -> ModelT | None:
    try:
        return model.model_validate(json.loads(path.read_text(encoding=encoding)))
    except ValidationError as e:
        issues += [
            _issue(
                E,
                "SCHEMA_INVALID",
                path.name,
                f"{'.'.join(map(str, x['loc']))}: {x['msg']}",
            )
            for x in e.errors()
        ]
    except (json.JSONDecodeError, FileNotFoundError) as e:
        issues.append(_issue(E, "SCHEMA_INVALID", path.name, str(e)))
    return None


def _ref(p: Path) -> FileRef | None:
    """Descreve caminho e tamanho informativo do arquivo existente."""
    if not p.exists():
        return None
    return FileRef(path=p.name, size_bytes=p.stat().st_size)


_DROPPED_CLAIM_LIST = TypeAdapter(list[DroppedClaim])


def _load_dropped_claims(path: Path, encoding: str) -> list[Issue]:
    """Lê o registro de descartes da etapa 4 como issues de aviso.

    Args:
        path: Caminho do arquivo ``stage-4-drops.json`` da execução.
        encoding: Codificação usada para ler o arquivo.

    Returns:
        Avisos ``CITATION_DROPPED``/``CLAIM_DROPPED`` por descarte; issues de
        erro ``SCHEMA_INVALID`` se o arquivo existir mas não parsear; lista
        vazia quando o arquivo não existe (execução sem descartes).
    """
    if not path.exists():
        return []
    try:
        drops = _DROPPED_CLAIM_LIST.validate_json(path.read_text(encoding=encoding))
    except (ValidationError, json.JSONDecodeError) as error:
        return [_issue(E, "SCHEMA_INVALID", path.name, str(error))]
    return [
        _issue(
            W,
            (
                "CITATION_DROPPED"
                if drop.motivo == "citation_invalid"
                else "CLAIM_DROPPED"
            ),
            f"claims[{drop.claim_id}]",
            drop.detalhe,
            claim_id=drop.claim_id,
        )
        for drop in drops
    ]


def main(
    d: Path, run_id: str, out_path: Path, *, configuration: DictConfig
) -> int:
    """Valida a cadeia completa de uma execução.

    Args:
        d: Diretório com os outputs e metadados da execução.
        run_id: Identificador da execução esperado em todos os estágios.
        out_path: Caminho do relatório de validação a gravar.
        configuration: Nomes e serialização da cadeia.

    Returns:
        0 se todos os estágios passaram; 1 se algum falhou ou foi pulado.
    """
    filenames = configuration.filenames
    serialization = configuration.serialization
    encoding = serialization.encoding
    stages: tuple[StageNumber, ...] = (1, 2, 3, 4)
    paths: dict[StageNumber, Path] = {
        n: d / filenames.stage_output_pattern.format(stage=n) for n in stages
    }
    if not paths[1].exists():
        stages = (2, 3, 4)
    iss: dict[StageNumber, list[Issue]] = {n: [] for n in stages}

    metas: dict[StageNumber, StageMetadata | None] = {}
    for n in stages:
        mp = d / filenames.stage_metadata_pattern.format(stage=n)
        metas[n] = _load(StageMetadata, mp, iss[n], encoding) if mp.exists() else None
    synthetic = any(m and m.origin == "example" for m in metas.values())

    validation = (
        _load(DecisaoValidacao, paths[1], iss[1], encoding) if 1 in stages else None
    )
    stage2 = _load(Stage2Output, paths[2], iss[2], encoding)
    stage3 = _load(Stage3Output, paths[3], iss[3], encoding)
    stage4 = _load(Stage4Output, paths[4], iss[4], encoding)
    if stage2:
        iss[2] += check_stage2(stage2)
    if stage2 and stage3:
        iss[3] += check_stage3(stage2, stage3, synthetic)
    if stage3 and stage4:
        iss[4] += check_stage4(stage3, stage4)
        response_path = d / filenames.stage_response_pattern.format(stage=4)
        if stage4.redaction is not None and response_path.exists():
            response = _load(Stage4Response, response_path, iss[4], encoding)
            if response is not None:
                for issue in response.quality_issues:
                    if issue not in iss[4]:
                        iss[4].append(issue)
    iss[4] += _load_dropped_claims(d / filenames.stage_drops, encoding)
    for n, extra in check_chain_integrity(
        d, run_id, metas, configuration=configuration
    ).items():
        iss[n] += extra

    stage_results: list[StageValidation] = []
    falhou = False
    loaded: dict[StageNumber, BaseModel | None] = {
        2: stage2,
        3: stage3,
        4: stage4,
    }
    if 1 in stages:
        loaded[1] = validation
    for index, n in enumerate(stages):
        dep_ok = index == 0 or loaded[stages[index - 1]] is not None
        sev = {i.severity for i in iss[n]}
        status: ValidationStatus = (
            "failed"
            if E in sev
            else "skipped"
            if not dep_ok
            else "passed_with_warnings"
            if W in sev
            else "passed"
        )
        falhou |= status in ("failed", "skipped")
        stage_results.append(
            StageValidation(
                stage=n, output=_ref(paths[n]), status=status, issues=iss[n]
            )
        )
        print(f"estágio {n}: {status}")
        for i in iss[n]:
            print(f"  [{i.severity}] {i.code} @ {i.path}: {i.message}")

    report = ValidationReport(
        run_id=run_id,
        validated_at=datetime.now(UTC),
        stages=stage_results,
    )
    out_path.write_text(
        report.model_dump_json(indent=serialization.json_indent) + "\n",
        encoding=encoding,
    )
    return 1 if falhou else 0


if __name__ == "__main__":
    d = Path(sys.argv[1])
    config_name = (
        sys.argv[sys.argv.index("--configuration") + 1]
        if "--configuration" in sys.argv else None
    )
    configuration = (
        load_configuration(config_name or RESEARCHER_PROFILE)
    ).artifacts
    out = (
        Path(sys.argv[sys.argv.index("--out") + 1])
        if "--out" in sys.argv
        else d / configuration.filenames.validation_report
    )
    sys.exit(main(d, sys.argv[2], out, configuration=configuration))
