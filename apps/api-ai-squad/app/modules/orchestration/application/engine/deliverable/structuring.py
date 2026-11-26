"""Structuring of the deliverable and its quality-gate cycle (DLV-01, DLV-03, QG-01, QG-03).

Async port of the LLM-calling half of the legacy ``v2/engine/deliverable.py`` (``D``):

- :meth:`Assembly.structure_fragment` — ``_structure_fragment`` (D:2568-2627): 2 attempts,
  text call (no ``response_format``, quirk 5) parsed by the lenient JSON extractor;
- :meth:`Assembly.run_wave` — ``_run_wave`` (D:3295-3350): the fragments of one wave in
  parallel (width 4) merged into ``raw`` in wave order;
- :meth:`Assembly.repair_headline` — ``_repara_headline`` (D:3625-3663);
- :meth:`Assembly.ensure_decisao` / :meth:`~Assembly.ensure_parity` /
  :meth:`~Assembly.ensure_matriz_parity` — the ``_ensure_*`` (D:2887-3292), one item per call,
  in series (the legacy ``_map_ordered`` default), over the pure plan/accept/merge halves;
- :meth:`Assembly.run_gate` — ``_roda_o_gate`` + ``_talvez_reparar`` + ``_reconfere``
  (D:3436-3534, D:3666-3725): teeth, judge, ONE repair of every fragment, re-check.

The model call itself (:data:`SynthCall`) is the service's: it checks the run (cancel, limits),
takes a limiter slot, accounts the usage and turns a terminal provider error into a failed run
(``RunStopped``). Here only a non-terminal :class:`LlmError` or an unreadable answer is
fail-soft, as the legacy ``except Exception`` after ``raise_if_terminal``.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from typing import Any

from app.modules.orchestration.application.engine.deliverable.prompt_builder import (
    DeliverablePrompts,
)
from app.modules.orchestration.application.engine.phases.prompts import with_context
from app.modules.orchestration.application.ports.outbound.llm import LlmError
from app.modules.orchestration.domain.deliverable.artefatos import PhaseRecord
from app.modules.orchestration.domain.deliverable.claims import extract_claims, projection
from app.modules.orchestration.domain.deliverable.coercao import merge
from app.modules.orchestration.domain.deliverable.dentes import (
    conceitos_parity_defect,
    fonte_defect,
    mapa_integrity_defect,
    matrix_integrity_defect,
)
from app.modules.orchestration.domain.deliverable.json_tolerante import extract_json
from app.modules.orchestration.domain.deliverable.montagem import (
    Expectativas,
    aceita_card,
    aceita_linha_da_lente,
    aceita_linha_da_matriz,
    aplica_cards,
    aplica_decisao,
    aplica_matriz_de_impacto,
    finaliza,
    foco_da_decisao,
    focused_prior,
    headline_diverge,
    onda_de_reparo_da_headline,
    pick_fragment,
    plano_da_decisao,
    plano_da_matriz_de_impacto,
    plano_da_paridade,
    tem_foco,
)
from app.modules.orchestration.domain.deliverable.reparo import (
    converteu,
    deve_reparar,
    motivo_de_falha_do_gate,
    reprovado,
)

logger = logging.getLogger(__name__)

#: Legacy ``_SYNTH_RETRIES``: one retry, two attempts per fragment.
SYNTH_RETRIES = 1
#: Legacy width of a wave (D:3342).
WAVE_WIDTH = 4

#: One structuring call: the user prompt in, the (sanitized) model text out.
type SynthCall = Callable[[str], Awaitable[str]]
#: The quality-gate callback: ``(projection, claims) → verdict dict`` (legacy ``verify_fn``).
type VerifyFn = Callable[[str, list[str]], Awaitable[dict[str, Any] | None]]


async def gather_bounded[T](factories: Sequence[Callable[[], Awaitable[T]]], width: int) -> list[T]:
    """Run the factories at most ``width`` at a time; results in input order.

    The first failure (``RunStopped`` included) cancels the others and propagates, as an
    exception of a LangGraph node cancels its siblings."""
    if not factories:
        return []
    semaphore = asyncio.Semaphore(max(1, min(width, len(factories))))

    async def bounded(factory: Callable[[], Awaitable[T]]) -> T:
        async with semaphore:
            return await factory()

    tasks = [asyncio.ensure_future(bounded(f)) for f in factories]
    try:
        return list(await asyncio.gather(*tasks))
    except BaseException:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        raise


@dataclass(frozen=True, slots=True)
class AssemblyConfig:
    """Tunables of the assembly (legacy ``SYNTH_PRIOR_FOCUS`` / ``SYNTH_PRIOR_MAX_CHARS``)."""

    prior_focus: bool = True
    prior_max_chars: int = 24000
    wave_width: int = WAVE_WIDTH
    retries: int = SYNTH_RETRIES


@dataclass(slots=True)
class Assembly:
    """The legacy ``_Montagem``: read-only context plus the mutable state the repairs share."""

    prompts: DeliverablePrompts
    synth: SynthCall
    example: dict[str, Any]
    artifacts: Sequence[PhaseRecord]
    capped_prior: str
    challenge: str
    member_names: Sequence[str]
    cluster_legend: dict[str, str]
    config: AssemblyConfig = field(default_factory=AssemblyConfig)
    expectativas: Expectativas = field(default_factory=Expectativas)
    fontes_injetadas: set[str] | None = None
    fontes_do_acervo: set[str] | None = None
    #: The block of contexts the user added during the session (CTX-16): it follows the
    #: prior each fragment reads (after the focus, which only knows the phases).
    added_context: str = ""
    # mutable state: what the repairs rewrite
    raw: Any = field(default_factory=dict)
    analysis: dict[str, Any] = field(default_factory=dict)
    missing: tuple[str, ...] = ()
    winner: Any = None

    def finaliza(self) -> None:
        """Recompute the analysis from the current ``raw`` (idempotent)."""
        done = finaliza(self.raw, self.example, self.cluster_legend)
        self.analysis, self.missing, self.winner = done.analysis, done.missing, done.winner

    # ── one fragment (D:2568-2627) ──────────────────────────────────────────

    def focused(self, fragment: dict[str, Any]) -> str:
        if self.config.prior_focus and not tem_foco(fragment):
            # Legacy ``_sem_foco``: the full-prior fallback, said out loud.
            logger.info(
                "deliverable_fragment_without_focus",
                extra={"fragment": "+".join(fragment) or "(vazio)"},
            )
        return focused_prior(
            fragment,
            self.artifacts,
            self.capped_prior,
            focus=self.config.prior_focus,
            max_chars=self.config.prior_max_chars,
        )

    async def structure_fragment(
        self, fragment: dict[str, Any], prior: str, extra: str = ""
    ) -> dict[str, Any]:
        """Only the requested keys, or ``{}`` after the attempts — an isolated failure."""
        prior = with_context(prior, self.added_context)
        prompt = self.prompts.section_prompt(
            self.challenge, fragment, prior, members=list(self.member_names), extra=extra
        )
        attempts = self.config.retries + 1
        for attempt in range(attempts):
            try:
                picked = pick_fragment(extract_json(await self.synth(prompt)), fragment)
            except (LlmError, ValueError) as exc:
                logger.warning(
                    "deliverable_fragment_failed",
                    extra={
                        "fragment": "+".join(fragment),
                        "attempt": attempt + 1,
                        "attempts": attempts,
                        "error_type": type(exc).__name__,
                    },
                )
                continue
            if picked:
                return picked
        return {}

    # ── waves (D:3295-3350) ─────────────────────────────────────────────────

    async def run_wave(self, wave: Sequence[dict[str, Any]], extra: str = "") -> int:
        """Structure a wave in parallel and merge it into ``raw``; how many came back."""
        if not wave:
            return 0

        def one(fragment: dict[str, Any]) -> Callable[[], Awaitable[dict[str, Any]]]:
            return lambda: self.structure_fragment(fragment, self.focused(fragment), extra)

        results = await gather_bounded([one(f) for f in wave], self.config.wave_width)
        structured = 0
        for fragment in results:
            if fragment:
                self.raw = merge(self.raw, fragment)
                structured += 1
        return structured

    # ── headline repair (D:3625-3663) ───────────────────────────────────────

    async def repair_headline(self) -> None:
        if not headline_diverge(self.analysis, self.winner):
            return
        logger.info("deliverable_headline_diverges_from_winner")
        await self.run_wave(
            onda_de_reparo_da_headline(self.example),
            extra=self.prompts.extra_headline_repair(str(self.winner)),
        )
        self.finaliza()

    # ── the _ensure_* fallbacks (D:2887-3292) ───────────────────────────────

    async def ensure_decisao(self) -> None:
        plano = plano_da_decisao(
            self.example, self.analysis, matrix_expected=self.expectativas.matrix_expected
        )
        if plano is None:
            return
        foco = foco_da_decisao(
            self.artifacts,
            plano.frag,
            self.capped_prior,
            focus=self.config.prior_focus,
            max_chars=self.config.prior_max_chars,
        )
        novas = []
        for nome in plano.alvos:
            extra = self.prompts.extra_matrix_line(nome, plano.n_cols, plano.lentes)
            got = await self.structure_fragment(plano.frag, foco, extra)
            novas.append(aceita_linha_da_matriz(got, nome, plano))
        if aplica_decisao(self.raw, plano, novas):
            self.finaliza()

    async def ensure_parity(self) -> None:
        plano = plano_da_paridade(self.example, self.analysis)
        if plano is None:
            return
        foco = self.focused(plano.frag)
        novos = []
        for nome in plano.faltantes:
            got = await self.structure_fragment(
                plano.frag, foco, self.prompts.extra_concept_card(str(nome))
            )
            novos.append(aceita_card(got, nome, plano))
        if aplica_cards(self.raw, novos):
            self.finaliza()

    async def ensure_matriz_parity(self) -> None:
        plano = plano_da_matriz_de_impacto(
            self.example,
            self.analysis,
            self.member_names,
            matriz_expected=self.expectativas.matriz_expected,
        )
        if plano is None:
            return
        foco = self.focused(plano.frag)
        novos = []
        for nome in plano.faltantes:
            got = await self.structure_fragment(
                plano.frag, foco, self.prompts.extra_lens_line(nome)
            )
            novos.append(aceita_linha_da_lente(got, nome, self.member_names))
        if aplica_matriz_de_impacto(self.raw, plano, novos, self.member_names):
            self.finaliza()

    async def ensure_all(self) -> None:
        await self.ensure_decisao()
        await self.ensure_parity()
        await self.ensure_matriz_parity()

    # ── quality gate (D:3436-3534, D:3666-3725) ─────────────────────────────

    def teeth(self) -> tuple[str, str, str]:
        """The three deterministic teeth: decision matrix, crisis map, sources."""
        return (
            matrix_integrity_defect(self.analysis, expected=self.expectativas.matrix_expected),
            mapa_integrity_defect(self.analysis, expected=self.expectativas.mapa_expected),
            fonte_defect(self.analysis, self.fontes_injetadas, self.fontes_do_acervo),
        )

    async def _verify(self, verify: VerifyFn, meta: dict[str, Any]) -> dict[str, Any] | None:
        return await verify(projection(meta, self.analysis), extract_claims(self.analysis))

    async def run_gate(
        self, verify: VerifyFn | None, *, meta: dict[str, Any], fragments: Sequence[dict[str, Any]]
    ) -> tuple[str, dict[str, Any] | None]:
        """``(gate_fail_reason, verification)``; no gate → ``("", None)``."""
        if verify is None:
            return "", None
        matrix_defect, mapa_defect, fonte = self.teeth()
        verification = await self._verify(verify, meta)
        itens = (verification or {}).get("itens") or []
        motivos_dim = self.prompts.dimension_motives(verification)
        parity_defect = conceitos_parity_defect(self.analysis)
        if deve_reparar(
            reproved=reprovado(verification),
            itens=itens,
            motivos_dim=motivos_dim,
            matrix_defect=matrix_defect,
            parity_defect=parity_defect,
            mapa_defect=mapa_defect,
            fonte_defect=fonte,
        ):
            fixes = self.prompts.repair_instructions(
                itens,
                motivos_dim,
                matrix_defect=matrix_defect,
                parity_defect=parity_defect,
                mapa_defect=mapa_defect,
                fonte_defect=fonte,
            )
            if fixes:
                antes = str((verification or {}).get("veredito") or "")
                await self.run_wave(fragments, extra=self.prompts.extra_gate_repair(fixes))
                self.finaliza()
                # ``_reconfere``: the fallbacks run again first — the general repair may
                # clobber the fragments generated one by one.
                await self.ensure_all()
                matrix_defect, mapa_defect, fonte = self.teeth()
                verification = await self._verify(verify, meta)
                logger.info(
                    "deliverable_gate_repaired",
                    extra={
                        "fragments": len(fragments),
                        "verdict_before": antes,
                        "verdict_after": str((verification or {}).get("veredito") or ""),
                        "converted": converteu(antes, verification),
                    },
                )
        reason = motivo_de_falha_do_gate(verification, matrix_defect, mapa_defect, fonte)
        if reason:
            logger.info("deliverable_gate_degraded", extra={"reason": reason})
        return reason, verification


__all__ = [
    "SYNTH_RETRIES",
    "WAVE_WIDTH",
    "Assembly",
    "AssemblyConfig",
    "SynthCall",
    "VerifyFn",
    "gather_bounded",
]
