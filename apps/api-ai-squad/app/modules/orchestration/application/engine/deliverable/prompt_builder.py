"""Builders of the deliverable prompts (wave 2, W5: DLV-03, QG-01, QG-02, QG-03).

The texts are the verbatim ``*.v1.txt`` / ``*.v1.json`` of ``deliverable/prompts`` (W3); this
module only assembles them, byte for byte as the legacy v2 did (goldens in
``tests/unit/.../deliverable/prompts_golden``). Legacy references (``D`` =
``v2/engine/deliverable.py``, ``V`` = ``v2/engine/verification.py``):

- :meth:`DeliverablePrompts.hint` / :meth:`~DeliverablePrompts.section_prompt` — D:2400-2484;
- the extras of the waves and of the per-item repairs — D:2950-3216, D:3653, D:3519, D:3816;
- :meth:`~DeliverablePrompts.repair_instructions` / :meth:`~DeliverablePrompts.dimension_motives`
  — D:3360-3433;
- :meth:`~DeliverablePrompts.judge_response_format` / :meth:`~DeliverablePrompts.judge_user`
  — V:280-405;
- :meth:`~DeliverablePrompts.grounding_user` — V:445-497.
"""

import copy
import json
from collections.abc import Sequence
from dataclasses import dataclass, field
from string import Template
from typing import Any

from app.modules.orchestration.application.engine.prompt_files import (
    deliverable_prompt_repository,
    load_deliverable_data,
)
from app.modules.orchestration.application.ports.outbound.prompts import PromptRepository
from app.modules.orchestration.domain.deliverable.cap import (
    SYNTH_PRIOR_MAX_CHARS,
    SYNTH_PRIOR_SECTION_MAX_CHARS,
    cap_prior,
)
from app.modules.orchestration.domain.deliverable.veredito import (
    VERDICT_RULES,
    corpus_para_grounding,
)

SYNTH_SYSTEM = "synth_system"
SECTION = "section"
SECTION_MEMBERS = "section_members"
EXTRA_WINNER = "extra_winner"
EXTRA_MATRIX_LINE = "extra_matrix_line"
EXTRA_MATRIX_LINE_LENS_ORDER = "extra_matrix_line_lens_order"
EXTRA_CONCEPT_CARD = "extra_concept_card"
EXTRA_LENS_LINE = "extra_lens_line"
EXTRA_HEADLINE_REPAIR = "extra_headline_repair"
EXTRA_GATE_REPAIR = "extra_gate_repair"
REPAIR_DIMENSION = "repair_dimension"
REPAIR_DIMENSION_WITHOUT_OBSERVATION = "repair_dimension_without_observation"
REPAIR_MATRIX = "repair_matrix"
REPAIR_MAPA = "repair_mapa"
REPAIR_FONTE = "repair_fonte"
JUDGE_SYSTEM = "judge_system"
JUDGE_USER = "judge_user"
JUDGE_DIMENSION = "judge_dimension"
JUDGE_DIMENSION_NAME_RULE = "judge_dimension_name_rule"
JUDGE_RUBRIC = "judge_rubric"
JUDGE_CLOSING_STRUCTURED = "judge_closing_structured"
JUDGE_CLOSING_TEXT = "judge_closing_text"
GROUNDING_SYSTEM = "grounding_system"
GROUNDING_USER = "grounding_user"

#: Shown in the section prompt when the phases produced nothing (D:2457).
EMPTY_PRIOR = "(nenhum)"


@dataclass(frozen=True, slots=True)
class PromptCaps:
    """The legacy ``SYNTH_PRIOR_*`` caps used by the judge body and the grounding corpus."""

    section_max_chars: int = SYNTH_PRIOR_SECTION_MAX_CHARS
    max_chars: int = SYNTH_PRIOR_MAX_CHARS


@dataclass(frozen=True, slots=True)
class DeliverablePrompts:
    """The deliverable prompts over a :class:`PromptRepository` and the W3 data files."""

    prompts: PromptRepository
    section_hints: dict[str, Any]
    judge: dict[str, Any]
    caps: PromptCaps = field(default_factory=PromptCaps)

    # ── structuring (D:2091-2484) ───────────────────────────────────────────

    def _text(self, template: str) -> str:
        return self.prompts.get(template).text

    def _render(self, template: str, /, **values: object) -> str:
        return Template(self._text(template)).substitute({k: str(v) for k, v in values.items()})

    def synth_system(self) -> str:
        """``_SYNTH_SYSTEM`` (D:2091)."""
        return self._text(SYNTH_SYSTEM)

    def hint(self, key: str, schema: Any) -> str:
        """``_hint_for``: shape-sensitive hint of one section (D:2400-2405)."""
        marker = self.section_hints["bastidores_committee_marker"]
        if key == "bastidores" and isinstance(schema, dict) and marker in schema:
            return str(self.section_hints["bastidores_committee"])
        return str(self.section_hints["hints"].get(key, ""))

    def section_prompt(
        self,
        challenge: str,
        fragment: dict[str, Any],
        prior: str,
        members: Sequence[str] | None = None,
        extra: str = "",
    ) -> str:
        """``_section_prompt`` (D:2408-2484): stable prefix (challenge, records) first."""
        keys = list(fragment)
        hint = " ".join(h for k in keys if (h := self.hint(k, fragment[k]))).strip()
        if extra:
            hint = f"{hint} {extra}".strip()
        members_line = self._render(SECTION_MEMBERS, members=", ".join(members)) if members else ""
        return self._render(
            SECTION,
            challenge=challenge,
            prior=prior or EMPTY_PRIOR,
            keys=", ".join(keys),
            hint=hint,
            members_line=members_line,
            schema=json.dumps(fragment, ensure_ascii=False, indent=2),
        )

    def extra_winner(self, winner: str) -> str:
        """The winner pinned into the second wave (D:3816-3820)."""
        return self._render(EXTRA_WINNER, winner=winner)

    def extra_matrix_line(self, name: str, n_cols: int, lenses: str) -> str:
        """``_linha_da_matriz`` extra (D:2953-2960)."""
        order = self._render(EXTRA_MATRIX_LINE_LENS_ORDER, lenses=lenses) if lenses else ""
        return self._render(EXTRA_MATRIX_LINE, name=name, n_cols=n_cols, lenses=order)

    def extra_concept_card(self, name: str) -> str:
        """``_card_do_conceito`` extra (D:3102-3106)."""
        return self._render(EXTRA_CONCEPT_CARD, name=name)

    def extra_lens_line(self, name: str) -> str:
        """``_linha_da_lente`` extra (D:3209-3215)."""
        return self._render(EXTRA_LENS_LINE, name=name)

    def extra_headline_repair(self, winner: str) -> str:
        """``_repara_headline`` extra (D:3657-3661)."""
        return self._render(EXTRA_HEADLINE_REPAIR, winner=winner)

    def extra_gate_repair(self, fixes: str) -> str:
        """The repair wave extra of ``_talvez_reparar`` (D:3519-3522)."""
        return self._render(EXTRA_GATE_REPAIR, fixes=fixes)

    # ── repair cycle (D:3360-3433) ──────────────────────────────────────────

    def dimension_motives(self, verification: dict[str, Any] | None) -> list[str]:
        """``_motivos_de_dimensao``: why each dimension FAILED (D:3360-3394)."""
        reprova = VERDICT_RULES["fail_dimension_statuses"]
        out: list[str] = []
        for d in (verification or {}).get("dimensoes") or []:
            if not isinstance(d, dict):
                continue
            if str(d.get("status", "")).strip().lower() not in reprova:
                continue
            nome = str(d.get("dimensao", "")).strip()
            obs = str(d.get("observacao", "")).strip()
            if nome and obs:
                out.append(self._render(REPAIR_DIMENSION, name=nome, observation=obs))
            elif nome:
                out.append(self._render(REPAIR_DIMENSION_WITHOUT_OBSERVATION, name=nome))
        return out

    def repair_instructions(
        self,
        items: Sequence[Any],
        dimension_motives: Sequence[str],
        *,
        matrix_defect: str,
        parity_defect: str,
        mapa_defect: str,
        fonte_defect: str,
    ) -> str:
        """``_instrucoes_de_reparo``: the MANDATORY corrections of the repair wave
        (D:3397-3433)."""
        partes = [
            "; ".join(
                [str(i.get("item", "")).strip() for i in items if isinstance(i, dict)]
                + list(dimension_motives)
            ).strip("; ")
        ]
        if matrix_defect:
            partes.append(self._render(REPAIR_MATRIX, defect=matrix_defect))
        if parity_defect:
            partes.append(parity_defect)
        if mapa_defect:
            partes.append(self._render(REPAIR_MAPA, defect=mapa_defect))
        if fonte_defect:
            partes.append(self._render(REPAIR_FONTE, defect=fonte_defect))
        return "; ".join(p for p in partes if p)

    # ── judge (V:166-405) ───────────────────────────────────────────────────

    def judge_system(self, language: str) -> str:
        """``_SYSTEM.format(language=…)``."""
        return self._render(JUDGE_SYSTEM, language=language)

    def canonical_dimensions(self) -> list[str]:
        return list(self.judge["canonical_dimensions"])

    def judge_response_format(self, dimensions: Sequence[str]) -> dict[str, Any]:
        """``_response_format``: the strict judge schema with the dimension enum (V:280-347)."""
        built: dict[str, Any] = copy.deepcopy(self.judge["response_format"])
        props = built["json_schema"]["schema"]["properties"]["dimensoes"]["items"]["properties"]
        props["dimensao"]["enum"] = list(dimensions)
        return built

    def judge_user(
        self,
        challenge: str,
        deliverable_text: str,
        dimensions: Sequence[str],
        rubric_text: str | None,
        structured: bool = False,
    ) -> str:
        """``_build_user`` (V:350-405): the dimension list with its help, the rubric, the
        citation rule and the closing (schema in prose only on the text path)."""
        help_by_name: dict[str, str] = self.judge["dimension_help"]
        dims = "\n".join(
            self._render(JUDGE_DIMENSION, name=d, help=help_by_name[d])
            if d in help_by_name
            else f"- {d}"
            for d in dimensions
        )
        if not structured:
            dims += self._text(JUDGE_DIMENSION_NAME_RULE)
        rubric = self._render(JUDGE_RUBRIC, rubric=rubric_text) if rubric_text else ""
        body = cap_prior(
            deliverable_text or "",
            section_max_chars=self.caps.section_max_chars,
            max_chars=self.caps.max_chars,
        )
        closing = (
            self._text(JUDGE_CLOSING_STRUCTURED)
            if structured
            else self._render(
                JUDGE_CLOSING_TEXT,
                schema=json.dumps(self.judge["text_schema"], ensure_ascii=False, indent=2),
            )
        )
        return self._render(
            JUDGE_USER,
            challenge=challenge,
            body=body,
            dimensions=dims,
            rubric=rubric,
            closing=closing,
        )

    # ── grounding (V:410-509) ───────────────────────────────────────────────

    def grounding_system(self, language: str) -> str:
        """``_GROUNDING_SYSTEM.format(language=…)``."""
        return self._render(GROUNDING_SYSTEM, language=language)

    def grounding_user(
        self, claims: Sequence[str], artifacts_text: str, sections: list[str] | None
    ) -> str:
        """``ground_claims`` user: the corpus first (stable prefix), then the claims."""
        body = corpus_para_grounding(
            artifacts_text,
            sections,
            section_max_chars=self.caps.section_max_chars,
            max_chars=self.caps.max_chars,
        )
        numbered = "\n".join(f"{i + 1}. {c}" for i, c in enumerate(claims))
        return self._render(
            GROUNDING_USER,
            body=body,
            claims=numbered,
            schema=json.dumps(self.judge["grounding_schema"], ensure_ascii=False, indent=2),
        )


def build_deliverable_prompts(caps: PromptCaps | None = None) -> DeliverablePrompts:
    """The packaged deliverable prompts and data files."""
    _, hints = load_deliverable_data("section_hints")
    _, judge = load_deliverable_data("judge")
    return DeliverablePrompts(
        prompts=deliverable_prompt_repository(),
        section_hints=hints,
        judge=judge,
        caps=caps or PromptCaps(),
    )


__all__ = [
    "EMPTY_PRIOR",
    "DeliverablePrompts",
    "PromptCaps",
    "build_deliverable_prompts",
]
