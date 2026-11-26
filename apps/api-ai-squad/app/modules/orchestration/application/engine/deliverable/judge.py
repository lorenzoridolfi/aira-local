"""The quality-gate judge and the grounding check (QG-01, QG-02, QG-04).

Async port of the LLM-calling half of the legacy ``v2/engine/verification.py`` (``V``):
``verify_deliverable`` (V:961-1065) with ``_colhe_amostras`` / ``_le_uma_amostra`` / ``_pede``
(V:220-256, V:705-814) and ``ground_claims`` (V:445-512); the deterministic rules (derivation,
majority, accuser grounding, severity stamping) are the pure ``domain.deliverable.veredito``.

Fail-soft end to end, as the legacy: a sample that fails (provider error — terminal included,
the legacy deliberately did not call ``raise_if_terminal`` in the gate — or an unreadable
answer) is a lost sample; every sample lost gives ``ok=False`` / ``"não disponível"``; a failed
grounding gives no claim. Only ``RunStopped`` (cancel, limits) crosses it.
"""

import logging
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from typing import Any

from app.modules.orchestration.application.engine.deliverable.prompt_builder import (
    DeliverablePrompts,
)
from app.modules.orchestration.application.ports.outbound.llm import LlmError, LlmTerminalError
from app.modules.orchestration.domain.deliverable.cap import (
    SYNTH_PRIOR_MAX_CHARS,
    SYNTH_PRIOR_SECTION_MAX_CHARS,
)
from app.modules.orchestration.domain.deliverable.json_tolerante import extract_json
from app.modules.orchestration.domain.deliverable.veredito import (
    JUDGE_TEMPERATURE,
    VERDICT_RULES,
    Verdict,
    VerdictClaim,
    aplica_grounding,
    claims_do_grounding,
    consolida_amostras,
    dimensoes_do_enum,
    finaliza_veredito,
    rebaixa_acusacao_sem_lastro,
    severidades_da_rubrica,
    temperatura_do_juiz,
    to_verdict,
    verdict_indisponivel,
)
from app.shared.application.llm_call_context import call_detail
from app.shared.application.llm_usage import OP_GROUNDING, usage_operation

logger = logging.getLogger(__name__)

#: One judge/grounding call: ``(system, user, response_format | None, temperature)`` → the
#: (sanitized) answer text. ``response_format`` is the legacy ``_response_format`` dict.
type JudgeCall = Callable[[str, str, dict[str, Any] | None, float], Awaitable[str]]

#: What makes a sample unreadable or lost (the legacy guard was ``except Exception``).
_UNREADABLE = (ValueError, TypeError, AttributeError, KeyError)


@dataclass(frozen=True, slots=True)
class GroundingCorpus:
    """The phase records as the grounding corpus (legacy ``runner._corpus_do_grounding``)."""

    text: str
    sections: list[str]


def grounding_corpus(artifacts: Sequence[Any], *, enabled: bool = True) -> GroundingCorpus | None:
    """Each phase under ``## {artifact or phase_id}.md — {name}`` (QG-02, runner.py:776-797)."""
    sections = [f"{a.artifact or a.phase_id}.md — {a.name}" for a in artifacts]
    if not (enabled and artifacts):
        return None
    text = "\n\n".join(f"## {s}\n{a.text}" for s, a in zip(sections, artifacts, strict=True))
    return GroundingCorpus(text=text, sections=sections)


@dataclass(frozen=True, slots=True)
class Judge:
    """The legacy ``verify_fn`` of ``runner._build_verify_fn``."""

    prompts: DeliverablePrompts
    call: JudgeCall
    challenge: str
    language: str
    rubric: str | None = None
    samples: int = 1
    structured: bool = True
    corpus: GroundingCorpus | None = None
    section_max_chars: int = SYNTH_PRIOR_SECTION_MAX_CHARS
    max_chars: int = SYNTH_PRIOR_MAX_CHARS

    async def verify(self, deliverable_text: str, claims: list[str] | None) -> dict[str, Any]:
        """``verify_deliverable`` → ``Verdict.model_dump()`` (never raises but ``RunStopped``)."""
        dims = self.prompts.canonical_dimensions()
        system = self.prompts.judge_system(self.language)
        rf = (
            self.prompts.judge_response_format(dimensoes_do_enum(dims, self.rubric))
            if self.structured
            else None
        )
        user_texto = self.prompts.judge_user(
            self.challenge, deliverable_text, dims, self.rubric, structured=False
        )
        user = (
            self.prompts.judge_user(
                self.challenge, deliverable_text, dims, self.rubric, structured=True
            )
            if rf is not None
            else user_texto
        )
        parsed, perdidas, relidas = await self._samples(
            system, user, user_texto, rf, deliverable_text
        )
        if not parsed:
            return verdict_indisponivel(perdidas, relidas).model_dump()
        severidades = severidades_da_rubrica(self.rubric)
        verdict = consolida_amostras(parsed, perdidas, relidas, VERDICT_RULES, severidades)
        if claims and self.corpus is not None and self.corpus.text:
            graded = await self.ground_claims(claims)
            verdict = aplica_grounding(
                verdict,
                graded,
                self.corpus.text,
                self.corpus.sections,
                section_max_chars=self.section_max_chars,
                max_chars=self.max_chars,
            )
        return finaliza_veredito(verdict, VERDICT_RULES, severidades).model_dump()

    # ── samples (V:705-814) ─────────────────────────────────────────────────

    async def _samples(
        self,
        system: str,
        user: str,
        user_texto: str,
        rf: dict[str, Any] | None,
        deliverable_text: str,
    ) -> tuple[list[Verdict], list[str], int]:
        n = max(1, self.samples)
        temp = temperatura_do_juiz(n)
        parsed: list[Verdict] = []
        perdidas: list[str] = []
        # Reread budget: ONE per verification, not one per sample (V:768-773).
        releitura = 1
        relidas = 0
        for i in range(n):
            try:
                with call_detail(f"entregável · quality gate · amostra {i + 1}"):
                    lido, gastou = await self._one_sample(
                        system, user, user_texto, rf, temp, pode_reler=releitura > 0
                    )
            except (LlmError, *_UNREADABLE) as exc:
                logger.warning(
                    "deliverable_judge_sample_lost",
                    extra={"sample": i + 1, "samples": n, "error_type": type(exc).__name__},
                )
                perdidas.append(f"{type(exc).__name__}: {exc}")
                continue
            releitura -= gastou
            relidas += gastou
            parsed.append(rebaixa_acusacao_sem_lastro(lido, deliverable_text))
        return parsed, perdidas, relidas

    async def _one_sample(
        self,
        system: str,
        user: str,
        user_texto: str,
        rf: dict[str, Any] | None,
        temp: float,
        *,
        pode_reler: bool,
    ) -> tuple[Verdict, int]:
        """One sample with at most ONE reread of an unreadable answer (V:705-737). A provider
        failure is not reread: it propagates and the sample is lost."""
        for tentativa in (1, 2):
            bruto = await self._ask(system, user, user_texto, rf, temp)
            try:
                return to_verdict(_as_object(extract_json(bruto))), tentativa - 1
            except _UNREADABLE as exc:
                if tentativa == 2 or not pode_reler:
                    raise
                logger.warning(
                    "deliverable_judge_unreadable_rereading",
                    extra={"error_type": type(exc).__name__},
                )
        raise AssertionError("unreachable: the loop always returns or raises")

    async def _ask(
        self, system: str, user: str, user_texto: str, rf: dict[str, Any] | None, temp: float
    ) -> str:
        """``_pede``: with the schema when there is one; the provider refusing it (a
        non-terminal error) falls back to the TEXT contract, prompt included (V:220-256)."""
        if rf is None:
            return await self.call(system, user, None, temp)
        try:
            return await self.call(system, user, rf, temp)
        except LlmTerminalError:
            raise
        except LlmError as exc:
            logger.info(
                "deliverable_judge_schema_refused", extra={"error_type": type(exc).__name__}
            )
            return await self.call(system, user_texto, None, temp)

    # ── grounding (V:445-512) ───────────────────────────────────────────────

    async def ground_claims(self, claims: Sequence[str]) -> list[VerdictClaim]:
        """Each key claim against the phase records; ``[]`` on any failure."""
        corpus = self.corpus
        if not claims or corpus is None or not corpus.text.strip():
            return []
        system = self.prompts.grounding_system(self.language)
        user = self.prompts.grounding_user(claims, corpus.text, corpus.sections)
        try:
            # A JUDGE call, but its own ledger operation (legacy ``OP_GROUNDING``).
            with usage_operation(OP_GROUNDING), call_detail("entregável · grounding"):
                bruto = await self.call(system, user, None, JUDGE_TEMPERATURE)
            return claims_do_grounding(extract_json(bruto))
        except (LlmError, *_UNREADABLE) as exc:
            logger.warning("deliverable_grounding_failed", extra={"error_type": type(exc).__name__})
            return []


def _as_object(parsed: Any) -> dict[str, Any]:
    if not isinstance(parsed, dict):
        raise TypeError("the judge answer is not a JSON object")
    return parsed


__all__ = ["GroundingCorpus", "Judge", "JudgeCall", "grounding_corpus"]
