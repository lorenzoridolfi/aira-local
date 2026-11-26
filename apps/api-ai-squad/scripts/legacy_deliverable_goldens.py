"""Golden fixtures of the legacy v2 DELIVERABLE prompts (wave 2, W3), rendered by the real code.

Companion of ``legacy_prompt_goldens.py`` (the phase prompts): same layout, same conventions,
for the texts under ``application/engine/deliverable/prompts/``:

- structuring: ``deliverable._SYNTH_SYSTEM``, ``_section_prompt`` (with its hints, the member
  line and every ``extra``), ``_hint_for``, the per-item extras (matrix line, concept card,
  lens line), the winner and headline-repair extras, the gate repair (``_instrucoes_de_reparo``,
  ``_motivos_de_dimensao``) and the deterministic defect texts that feed it;
- judge: ``verification._SYSTEM``, ``_build_user`` (structured and text paths),
  ``_DIMENSION_HELP``, ``_SCHEMA``, ``_response_format`` and the grounding system/user;
- chat: ``_CHAT_SYSTEM`` and the user prompt of the LIVE chat, which is v1's
  (``engine/runner.py`` ``CrewRunner.answer``, called by ``routes/sessions.py``).

Run it with the LEGACY app's interpreter, from the repository root::

    apps/api-ai-squad-old/.venv/bin/python apps/api-ai-squad/scripts/legacy_deliverable_goldens.py

An optional argument overrides the output directory. The default is
``apps/api-ai-squad/tests/unit/orchestration/application/engine/deliverable/prompts_golden``,
whose fixture sub-directories are deleted and rewritten on every run.

Each fixture is ``<name>/input.json`` + ``<name>/expected.txt`` (the exact legacy string, no
trailing newline added). ``input.json`` keys:

- ``legacy``: the legacy function the expected text came from;
- ``config``: the legacy caps pinned while rendering (they shape the text);
- ``template`` (optional): ``{"name", "vars"}``. The prompt maps 1:1 to one
  ``deliverable/prompts/*.v1.txt``, and plain ``string.Template.substitute(vars)`` must give
  ``expected.txt``. The vars come from legacy helpers or from slicing legacy output, never
  from re-typed prompt text;
- ``builder`` + ``args`` (optional): the composite prompt that the W5 builders must render
  from these semantic inputs;
- ``data`` (optional): ``{"file", ...}``. The expected text is JSON derived from
  ``<file>.v1.json`` (``key`` names the entry), or, with ``entry`` + ``vars``, the plain
  ``string.Template`` substitution of that entry of the JSON file.

Nothing reaches an LLM: capturing fakes record the prompts, and the functions that would call
the model are replaced by recorders of their ``extra`` argument.
"""

from __future__ import annotations

import contextlib
import importlib
import json
import os
import shutil
import sys
from collections.abc import Callable, Iterator
from pathlib import Path
from types import SimpleNamespace
from typing import Any

REPO = Path(__file__).resolve().parents[3]
LEGACY_SRC = REPO / "apps" / "api-ai-squad-old" / "src"
DEFAULT_OUT = (
    REPO
    / "apps"
    / "api-ai-squad"
    / "tests"
    / "unit"
    / "orchestration"
    / "application"
    / "engine"
    / "deliverable"
    / "prompts_golden"
)

# Legacy caps pinned while rendering: the v2/config.py defaults (local profile).
CONFIG: dict[str, Any] = {
    "SYNTH_PRIOR_SECTION_MAX_CHARS": 5000,
    "SYNTH_PRIOR_MAX_CHARS": 24000,
    "SYNTH_MAX_TOKENS": 4000,
    "GATE_JSON_SCHEMA": "auto",
    "AUDIT_LOG": False,
}

LANGUAGE = "pt-BR"
CHALLENGE = "Como um banco médio pode monetizar o Open Finance com crédito para PMEs em 2027"
MEMBERS = ["Especialista Setorial", "Voz do Cliente", "Analista de Risco"]
WINNER = "Limite pré-aprovado por fluxo de caixa"
PRIOR = (
    "## Enquadramento\n## Resumo\nO banco quer receita nova com dados de Open Finance.\n\n"
    "## Priorização\n## Resumo\nVencedora: limite pré-aprovado por fluxo de caixa, 90 "
    "[fonte: setor-financeiro/credito-pme.md].\n\n### Especialista Setorial "
    "(especialista-setorial)\nNOTA Especialista Setorial — Limite pré-aprovado: 5"
)

DECISAO_FRAGMENT: dict[str, Any] = {
    "decisao": {
        "criterios": [{"nome": "Impacto"}, {"nome": "Viabilidade"}],
        "matriz": [
            {
                "ideia": "Nome da ideia",
                "celulas": [4, 3],
                "total": 70,
                "justificativas": ["racional de 1 linha"],
                "vencedora": True,
            }
        ],
        "ranking": [{"ideia": "Nome da ideia", "score": 70, "impacto": 80}],
    }
}
CONCEITOS_FRAGMENT: dict[str, Any] = {
    "conceitos": [
        {
            "nome": "Nome do conceito",
            "conceito": "O que o conceito é, para o leitor",
            "sizing": "estimativa [premissa: …]",
            "maturidade": "exploratório | validável | pronto para piloto",
        }
    ]
}
BASTIDORES_COMMITTEE: dict[str, Any] = {
    "bastidores": {
        "leitura_setorial": "o que a leitura revelou",
        "voz_cliente": "público e dor",
        "pressao": "onde as lentes colidiram",
    }
}
BASTIDORES_GENERIC: dict[str, Any] = {
    "bastidores": {
        "ideias_por_participante": [{"participante": "Nome do participante 1", "ideias": ["…"]}],
        "critica_por_participante": [{"participante": "Nome do participante 1", "critica": "…"}],
    }
}
SCALARS_FRAGMENT: dict[str, Any] = {
    "titulo": "Título curto do entregável",
    "sintese": {"nome_da_recomendacao": "Nome", "resumo": "Resumo executivo"},
    "veredito": {"decisao": "go | no-go", "racional": "…"},
}
NO_HINT_FRAGMENT: dict[str, Any] = {"anexos": ["item"]}

DELIVERABLE_TEXT = (
    "# Entregável\n\n## Recomendação\nLimite pré-aprovado por fluxo de caixa "
    "[fonte: setor-financeiro/credito-pme.md].\n\n## Matriz\n| Ideia | Total |\n|---|---|\n"
    "| Limite pré-aprovado | 90 |"
)
RUBRIC = (
    "| Dimensão | Severidade | O que verificar |\n|---|---|---|\n"
    "| Recomendação acionável | alta | a primeira ação é única |\n"
    "| Matriz completa | media | toda célula de 1 a 5 |"
)
CLAIMS = [
    "A carteira PME no SFN é de R$ 1,1 tri em 2026.",
    "O limite pré-aprovado venceu a priorização com 90.",
]
ARTIFACTS_TEXT = (
    "## Leitura setorial\nCarteira PME de R$ 1,1 tri [fonte: setor-financeiro/credito-pme.md]."
    "\n\n## Priorização\nVencedora: limite pré-aprovado, 90."
)
ARTIFACTS_SECOES = ["Leitura setorial", "Priorização"]


# ── legacy runtime ──────────────────────────────────────────────────────────


def _load(module: str) -> Any:
    """A legacy module, untyped on purpose: the v4 type checker does not see the legacy code."""
    return importlib.import_module(module)


class StopFlowError(Exception):
    """Ends a legacy flow right after the prompt piece of interest was recorded."""


class Legacy:
    """The legacy modules, imported from ``apps/api-ai-squad-old/src`` with telemetry stubbed."""

    def __init__(self) -> None:
        sys.path.insert(0, str(LEGACY_SRC))
        self.config = _load("v2.config")
        self.d = _load("v2.engine.deliverable")
        self.v = _load("v2.engine.verification")
        self.models = _load("v2.engine.models")
        self.v1_runner = _load("engine.runner")
        self.pin({})

        def noop(*_args: Any, **_kwargs: Any) -> None:
            return None

        @contextlib.contextmanager
        def no_usage(*_args: Any, **_kwargs: Any) -> Iterator[None]:
            yield

        self.d.timing.record = noop
        self.d.audit.record = noop
        self.d.medindo = no_usage
        self.v.medindo = no_usage

    def pin(self, overrides: dict[str, Any]) -> dict[str, Any]:
        values = {**CONFIG, **overrides}
        for key, value in values.items():
            setattr(self.config, key, value)
        return values

    @contextlib.contextmanager
    def patched(self, module: Any, **replacements: Any) -> Iterator[None]:
        saved = {name: getattr(module, name) for name in replacements}
        for name, value in replacements.items():
            setattr(module, name, value)
        try:
            yield
        finally:
            for name, value in saved.items():
                setattr(module, name, value)

    def extras_of(
        self, call: Callable[[], Any], *, target: str = "_structure_fragment"
    ) -> list[str]:
        """The ``extra`` texts a legacy flow passes to ``target`` (recorded, never run)."""
        seen: list[str] = []

        def record(*_args: Any, **kwargs: Any) -> Any:
            seen.append(kwargs.get("extra", ""))
            if target == "_run_wave":
                raise StopFlowError
            return {}

        with self.patched(self.d, **{target: record}), contextlib.suppress(StopFlowError):
            call()
        return seen


class Capture:
    """Fake legacy provider: records every prompt and answers with canned text."""

    model = "golden"

    def __init__(self, reply: str = "{}", *, error: Exception | None = None) -> None:
        self._reply = reply
        self._error = error
        self.calls: list[dict[str, Any]] = []

    def complete(self, system: str, user: str, **kwargs: Any) -> str:
        self.calls.append({"system": system, "user": user, **kwargs})
        if self._error is not None:
            raise self._error
        return self._reply


# ── fixture writing ─────────────────────────────────────────────────────────


class Goldens:
    def __init__(self, out: Path, legacy: Legacy) -> None:
        self.out = out
        self.legacy = legacy
        self.names: list[str] = []

    def write(
        self,
        name: str,
        expected: str,
        *,
        legacy: str,
        template: tuple[str, dict[str, Any]] | None = None,
        builder: tuple[str, dict[str, Any]] | None = None,
        data: dict[str, Any] | None = None,
    ) -> None:
        if name in self.names:
            raise ValueError(f"duplicate fixture {name}")
        self.names.append(name)
        payload: dict[str, Any] = {"legacy": legacy, "config": self.legacy.pin({})}
        if template is not None:
            payload["template"] = {"name": template[0], "vars": template[1]}
        if builder is not None:
            payload["builder"] = builder[0]
            payload["args"] = builder[1]
        if data is not None:
            payload["data"] = data
        directory = self.out / name
        directory.mkdir(parents=True)
        (directory / "input.json").write_text(
            json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        (directory / "expected.txt").write_text(expected, encoding="utf-8")


def between(text: str, start: str, end: str) -> str:
    """The text strictly between the first ``start`` and the next ``end``."""
    head = text.index(start) + len(start)
    return text[head : text.index(end, head)]


def inserted(longer: str, shorter: str, at: int) -> str:
    """The piece inserted at ``at`` that turns ``shorter`` into ``longer``."""
    piece = longer[at : at + len(longer) - len(shorter)]
    if longer != shorter[:at] + piece + shorter[at:]:
        raise ValueError("not a pure insertion")
    return piece


def dumps(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, indent=2)


# ── structuring ─────────────────────────────────────────────────────────────


def synth_system(g: Goldens) -> None:
    g.write(
        "synth_system",
        g.legacy.d._SYNTH_SYSTEM,
        legacy="deliverable._SYNTH_SYSTEM",
        template=("synth_system", {}),
    )


def section_hints(g: Goldens) -> None:
    d = g.legacy.d
    expected = {
        "hints": d._SECTION_HINTS,
        "bastidores_committee": d._HINT_BASTIDORES_COMITE,
        "bastidores_committee_marker": "leitura_setorial",
        "writing_rule": d._REGRA_DE_ESCRITA,
        "no_repeat": d._NAO_REPITA,
    }
    g.write(
        "section_hints",
        dumps(expected),
        legacy="deliverable._SECTION_HINTS, _HINT_BASTIDORES_COMITE (+ the _hint_for marker), "
        "_REGRA_DE_ESCRITA, _NAO_REPITA",
        data={"file": "section_hints"},
    )
    cases = [
        ("hint_decisao", "decisao", DECISAO_FRAGMENT["decisao"]),
        ("hint_bastidores_committee", "bastidores", BASTIDORES_COMMITTEE["bastidores"]),
        ("hint_bastidores_generic", "bastidores", BASTIDORES_GENERIC["bastidores"]),
        ("hint_without_entry", "anexos", NO_HINT_FRAGMENT["anexos"]),
    ]
    for name, key, schema in cases:
        g.write(
            name,
            d._hint_for(key, schema),
            legacy="deliverable._hint_for",
            builder=("hint", {"key": key, "schema": schema}),
        )


def _section_vars(
    d: Any, fragment: dict[str, Any], prompt: str, prior: str, extra: str
) -> dict[str, str]:
    keys = ", ".join(fragment)
    hint = " ".join(h for k in fragment if (h := d._hint_for(k, fragment[k]))).strip()
    if extra:
        hint = f"{hint} {extra}".strip()
    head = f"Você preenche UMA parte do entregável final: {keys}. {hint}"
    return {
        "challenge": CHALLENGE,
        "prior": prior or "(nenhum)",
        "keys": keys,
        "hint": hint,
        "members_line": between(prompt, head, "\n\nDevolva SOMENTE"),
        "schema": dumps(fragment),
    }


def section(g: Goldens) -> None:
    d = g.legacy.d
    cases: list[tuple[str, dict[str, Any], str, list[str] | None, str]] = [
        ("section_decisao_members", DECISAO_FRAGMENT, PRIOR, MEMBERS, ""),
        ("section_conceitos_card", CONCEITOS_FRAGMENT, PRIOR, MEMBERS, _card_extra(g)),
        (
            "section_bastidores_committee_winner",
            BASTIDORES_COMMITTEE,
            PRIOR,
            MEMBERS,
            _winner_extra(g),
        ),
        ("section_bastidores_generic", BASTIDORES_GENERIC, PRIOR, MEMBERS, ""),
        ("section_scalars_multi_key", SCALARS_FRAGMENT, PRIOR, None, ""),
        ("section_without_hint_empty_prior", NO_HINT_FRAGMENT, "", None, ""),
        ("section_without_hint_with_members", NO_HINT_FRAGMENT, PRIOR, MEMBERS, ""),
        ("section_without_hint_with_extra", NO_HINT_FRAGMENT, PRIOR, None, "Extra solto."),
    ]
    for name, fragment, prior, members, extra in cases:
        prompt = d._section_prompt(CHALLENGE, fragment, prior, members=members, extra=extra)
        g.write(
            name,
            prompt,
            legacy="deliverable._section_prompt",
            template=("section", _section_vars(d, fragment, prompt, prior, extra)),
            builder=(
                "section_prompt",
                {
                    "challenge": CHALLENGE,
                    "fragment": fragment,
                    "prior": prior,
                    "members": members,
                    "extra": extra,
                },
            ),
        )
    with_members = d._section_prompt(CHALLENGE, NO_HINT_FRAGMENT, PRIOR, members=MEMBERS)
    without = d._section_prompt(CHALLENGE, NO_HINT_FRAGMENT, PRIOR)
    g.write(
        "section_members",
        inserted(with_members, without, without.index("\n\nDevolva SOMENTE")),
        legacy="deliverable._section_prompt member line (sliced)",
        template=("section_members", {"members": ", ".join(MEMBERS)}),
    )


def _montagem() -> Any:
    return SimpleNamespace(
        synth_provider=Capture(),
        challenge=CHALLENGE,
        member_names=MEMBERS,
        session_id="",
        usage_id=None,
    )


def _card_extra(g: Goldens) -> str:
    lg, d = g.legacy, g.legacy.d
    (card,) = lg.extras_of(
        lambda: d._card_do_conceito(
            "Antecipação via Pix", m=_montagem(), frag={}, foco="", have=[], rows=[]
        )
    )
    return card


def _winner_extra(g: Goldens) -> str:
    lg, d = g.legacy, g.legacy.d
    example = {**DECISAO_FRAGMENT, **SCALARS_FRAGMENT}

    def build() -> Any:
        return d.build_deliverable(
            recipe=lg.models.Recipe(name="golden", readout_template="golden.html"),
            squad=lg.models.Squad(name="golden", recipe="golden", orchestrator_title="Facilitador"),
            challenge=CHALLENGE,
            member_names=MEMBERS,
            prior=PRIOR,
            artifacts=[],
            synth_provider=Capture(),
        )

    seen: list[str] = []

    def wave(_m: Any, _fragments: Any, extra: str = "") -> int:
        seen.append(extra)
        if len(seen) == 2:
            raise StopFlowError
        return 0

    with (
        lg.patched(
            d,
            _skill_path=lambda _rel: __file__,
            _load_context_example=lambda _rel: example,
            _run_wave=wave,
            _winner_name=lambda _analysis: WINNER,
        ),
        contextlib.suppress(StopFlowError),
    ):
        build()
    if seen[0] != "" or not seen[1]:
        raise RuntimeError(f"unexpected wave extras: {seen!r}")
    return seen[1]


def extras(g: Goldens) -> None:
    lg, d = g.legacy, g.legacy.d
    m = _montagem()
    winner = _winner_extra(g)
    g.write(
        "extra_winner",
        winner,
        legacy="deliverable.build_deliverable winner_extra (second wave)",
        template=("extra_winner", {"winner": WINNER}),
    )

    repair_m = SimpleNamespace(
        example={"sintese": {}, "plano": {}, "decisao": {}},
        analysis={"sintese": {"nome_da_recomendacao": "Score compartilhado com cooperativas"}},
        winner=WINNER,
        finaliza=lambda: None,
    )
    (headline,) = lg.extras_of(lambda: d._repara_headline(repair_m), target="_run_wave")
    g.write(
        "extra_headline_repair",
        headline,
        legacy="deliverable._repara_headline",
        template=("extra_headline_repair", {"winner": WINNER}),
    )

    lenses = "Especialista Setorial, Voz do Cliente"
    (line_with,) = lg.extras_of(
        lambda: d._linha_da_matriz(
            "Antecipação via Pix", m=m, frag={}, foco="", n_cols=6, lentes=lenses, boas=[], alvos=[]
        )
    )
    (line_without,) = lg.extras_of(
        lambda: d._linha_da_matriz(
            "Antecipação via Pix", m=m, frag={}, foco="", n_cols=6, lentes="", boas=[], alvos=[]
        )
    )
    lenses_piece = inserted(line_with, line_without, line_without.index(". Extraia"))
    for name, text, lens_var in (
        ("extra_matrix_line_lenses", line_with, lenses_piece),
        ("extra_matrix_line", line_without, ""),
    ):
        g.write(
            name,
            text,
            legacy="deliverable._linha_da_matriz extra",
            template=(
                "extra_matrix_line",
                {"name": "Antecipação via Pix", "n_cols": "6", "lenses": lens_var},
            ),
            builder=(
                "extra_matrix_line",
                {"name": "Antecipação via Pix", "n_cols": 6, "lenses": lenses if lens_var else ""},
            ),
        )
    g.write(
        "extra_matrix_line_lens_order",
        lenses_piece,
        legacy="deliverable._linha_da_matriz extra, lens order piece (sliced)",
        template=("extra_matrix_line_lens_order", {"lenses": lenses}),
    )
    g.write(
        "extra_concept_card",
        _card_extra(g),
        legacy="deliverable._card_do_conceito extra",
        template=("extra_concept_card", {"name": "Antecipação via Pix"}),
    )
    (lens,) = lg.extras_of(lambda: d._linha_da_lente("Analista de Risco", m=m, frag={}, foco=""))
    g.write(
        "extra_lens_line",
        lens,
        legacy="deliverable._linha_da_lente extra",
        template=("extra_lens_line", {"name": "Analista de Risco"}),
    )


# ── gate repair ─────────────────────────────────────────────────────────────

VERIFICATION_FAIL: dict[str, Any] = {
    "veredito": "fail",
    "dimensoes": [
        {
            "dimensao": "Consistência interna",
            "status": "falha",
            "observacao": "a recomendação nomeia outro conceito",
        },
        {"dimensao": "Acionabilidade", "status": "falha", "observacao": ""},
        {"dimensao": "Completude vs. contrato", "status": "ok", "observacao": "ok"},
    ],
    "itens": [
        {"severidade": "alta", "item": "alinhar a recomendação à vencedora"},
        {"severidade": "media", "item": "citar a fonte do sizing"},
    ],
}


def gate_repair(g: Goldens) -> None:
    lg, d = g.legacy, g.legacy.d
    motives = d._motivos_de_dimensao(VERIFICATION_FAIL)
    g.write(
        "repair_dimension",
        motives[0],
        legacy="deliverable._motivos_de_dimensao (with observation)",
        template=(
            "repair_dimension",
            {"name": "Consistência interna", "observation": "a recomendação nomeia outro conceito"},
        ),
    )
    g.write(
        "repair_dimension_without_observation",
        motives[1],
        legacy="deliverable._motivos_de_dimensao (without observation)",
        template=("repair_dimension_without_observation", {"name": "Acionabilidade"}),
    )
    defects = {
        "matrix_defect": "matriz de decisão incompleta ou não numérica (linha «A» sem células)",
        "parity_defect": "seção de conceitos incompleta: 1 card(s) para 2 conceito(s)",
        "mapa_defect": "mapa de impactos com 3 item(ns) — o contrato exige de 5 a 8",
        "fonte_defect": "fonte inexistente no dossiê: inventado.md",
    }
    for key, template in (
        ("matrix_defect", "repair_matrix"),
        ("mapa_defect", "repair_mapa"),
        ("fonte_defect", "repair_fonte"),
    ):
        only = {k: (v if k == key else "") for k, v in defects.items()}
        g.write(
            template,
            d._instrucoes_de_reparo([], [], **only),
            legacy=f"deliverable._instrucoes_de_reparo ({key} only)",
            template=(template, {"defect": defects[key]}),
        )
    g.write(
        "repair_instructions_all",
        d._instrucoes_de_reparo(VERIFICATION_FAIL["itens"], motives, **defects),
        legacy="deliverable._instrucoes_de_reparo (items, dimensions and every defect)",
        builder=(
            "repair_instructions",
            {"items": VERIFICATION_FAIL["itens"], "dimension_motives": motives, **defects},
        ),
    )
    g.write(
        "repair_instructions_items_only",
        d._instrucoes_de_reparo(VERIFICATION_FAIL["itens"], [], **dict.fromkeys(defects, "")),
        legacy="deliverable._instrucoes_de_reparo (items only)",
        builder=(
            "repair_instructions",
            {
                "items": VERIFICATION_FAIL["itens"],
                "dimension_motives": [],
                **dict.fromkeys(defects, ""),
            },
        ),
    )
    g.write(
        "repair_dimension_motives",
        dumps(motives),
        legacy="deliverable._motivos_de_dimensao (JSON list)",
        builder=("dimension_motives", {"verification": VERIFICATION_FAIL}),
    )
    m = SimpleNamespace(analysis={}, session_id="")
    (gate,) = lg.extras_of(
        lambda: d._talvez_reparar(
            m,
            verify_fn=None,
            verification=VERIFICATION_FAIL,
            meta={},
            fragments=[DECISAO_FRAGMENT],
            itens=VERIFICATION_FAIL["itens"],
            reproved=True,
            matrix_defect="",
            mapa_defect="",
            fonte_defect="",
        ),
        target="_run_wave",
    )
    fixes = d._instrucoes_de_reparo(
        VERIFICATION_FAIL["itens"],
        motives,
        matrix_defect="",
        parity_defect="",
        mapa_defect="",
        fonte_defect="",
    )
    g.write(
        "extra_gate_repair",
        gate,
        legacy="deliverable._talvez_reparar repair wave extra",
        template=("extra_gate_repair", {"fixes": fixes}),
    )


def defect_texts(g: Goldens) -> None:
    d = g.legacy.d
    expected: dict[str, str] = {}
    cases: dict[str, dict[str, Any]] = {}

    def case(name: str, text: str, entry: str, variables: dict[str, str]) -> None:
        expected[name] = text
        cases[name] = {"entry": entry, "vars": variables}

    case(
        "matrix_missing",
        d._matrix_integrity_defect({"decisao": {}}, expected=True),
        "matrix_missing",
        {},
    )
    case(
        "weights_partial",
        d._defeito_dos_pesos([{"peso": 2}, {"nome": "x"}])[0],
        "weights_partial",
        {},
    )
    case(
        "row_not_numeric",
        d._defeito_da_linha({"ideia": "Antecipação via Pix", "celulas": ["x"], "total": 1}, [])[0],
        "row_not_numeric",
        {"name": "Antecipação via Pix"},
    )
    case(
        "row_out_of_scale",
        d._defeito_da_linha({"ideia": "Antecipação via Pix", "celulas": [6], "total": 1}, [])[0],
        "row_out_of_scale",
        {"name": "Antecipação via Pix"},
    )
    ranking_only = d._matrix_integrity_defect(
        {"decisao": {"ranking": [{"ideia": "Score compartilhado"}]}}
    )
    summary = between(ranking_only, "(", ")")
    case("ranking_without_score", summary, "ranking_without_score", {"name": "Score compartilhado"})
    case("matrix_incomplete", ranking_only, "matrix_incomplete", {"summary": summary})

    mapa = d._mapa_integrity_defect(
        {
            "mapa_impactos": [
                {
                    "area": "Crédito",
                    "horizonte": "amanhã",
                    "severidade": "alta",
                    "probabilidade": "alta",
                },
                {"horizonte": "imediato", "severidade": "x", "probabilidade": "alta"},
            ],
            "recomendacao_estrategica": {
                "postura": "Agressiva",
                "acoes_prioritarias": [
                    {"acao": "a", "responsavel": "", "prazo": "p", "esforco": "e"}
                ],
            },
        },
        expected=True,
    )
    parts = mapa.split("; ")
    if len(parts) != 5:
        raise RuntimeError(f"unexpected crisis defects: {parts!r}")
    case("impact_map_count", parts[0], "impact_map_count", {"count": "2"})
    case("impact_map_enums", parts[1], "impact_map_enums", {"areas": "Crédito, item 2"})
    case("posture_out_of_enum", parts[2], "posture_out_of_enum", {"posture": "Agressiva"})
    case("actions_count", parts[3], "actions_count", {"count": "1"})
    case("actions_incomplete", parts[4], "actions_incomplete", {"count": "1"})
    case(
        "impact_matrix_authorship",
        d._matriz_parity_defect(
            {"matriz_impacto": [{"especialista": "Voz do Cliente"}]}, MEMBERS, True
        ),
        "impact_matrix_authorship",
        {"count": "2", "names": "Especialista Setorial, Analista de Risco"},
    )
    case(
        "concepts_parity",
        d._conceitos_parity_defect(
            {"conceitos": [{}], "decisao": {"matriz": [{"ideia": "A"}, {"ideia": "B"}]}}
        ),
        "concepts_parity",
        {"cards": "1", "rows": "2"},
    )
    fonte = d._fonte_defect(
        {"a": "x [fonte: setor/nao-lido.md] y [fonte: setor/inventado.md]"},
        {"setor/lido.md"},
        {"setor/nao-lido.md", "setor/lido.md"},
    )
    not_injected, missing = fonte.split("; ")
    case("source_not_injected", not_injected, "source_not_injected", {"files": "nao-lido.md"})
    case("source_missing", missing, "source_missing", {"files": "inventado.md"})
    g.write(
        "defect_texts",
        dumps(expected),
        legacy="deliverable dentes (_matrix_integrity_defect, _mapa_integrity_defect, "
        "_matriz_parity_defect, _conceitos_parity_defect, _fonte_defect)",
        data={"file": "defect_texts", "cases": cases},
    )


# ── judge ───────────────────────────────────────────────────────────────────


def judge(g: Goldens) -> None:
    v = g.legacy.v
    g.write(
        "judge_system",
        v._SYSTEM.format(language=LANGUAGE),
        legacy="verification._SYSTEM.format(language=...)",
        template=("judge_system", {"language": LANGUAGE}),
    )
    g.write(
        "judge_data",
        dumps(
            {
                "canonical_dimensions": v.CANONICAL_DIMENSIONS,
                "dimension_help": v._DIMENSION_HELP,
                "text_schema": v._SCHEMA,
                "grounding_schema": v._GROUNDING_SCHEMA,
                "temperature": v.JUDGE_TEMPERATURE,
                "sample_temperature": v.JUDGE_SAMPLE_TEMPERATURE,
            }
        ),
        legacy="verification CANONICAL_DIMENSIONS, _DIMENSION_HELP, _SCHEMA, _GROUNDING_SCHEMA, "
        "JUDGE_TEMPERATURE, JUDGE_SAMPLE_TEMPERATURE",
        data={"file": "judge"},
    )
    dims_enum = [*v.CANONICAL_DIMENSIONS]
    for name in v._dimensoes_da_rubrica(RUBRIC):
        if name not in dims_enum:
            dims_enum.append(name)
    g.write(
        "judge_response_format",
        dumps(v._response_format(dims_enum)),
        legacy="verification._response_format (canonical + rubric dimensions)",
        data={"file": "judge", "key": "response_format", "dimensions": dims_enum},
        builder=("judge_response_format", {"dimensions": dims_enum}),
    )
    custom = [*v.CANONICAL_DIMENSIONS[:2], "Dimensão sem ajuda"]
    cases = [
        ("judge_user_structured_rubric", v.CANONICAL_DIMENSIONS, RUBRIC, True),
        ("judge_user_text_rubric", v.CANONICAL_DIMENSIONS, RUBRIC, False),
        ("judge_user_structured_plain", custom, None, True),
        ("judge_user_text_plain", custom, None, False),
    ]
    for name, dims, rubric, structured in cases:
        user = v._build_user(CHALLENGE, DELIVERABLE_TEXT, dims, rubric, structured=structured)
        rubric_block = f"\n\nRubrica de domínio adicional a aplicar:\n{rubric}\n" if rubric else ""
        dims_block = between(user, "se faltar base):\n", rubric_block + "\n\nREGRA DE CITAÇÃO")
        g.write(
            name,
            user,
            legacy=f"verification._build_user (structured={structured})",
            template=(
                "judge_user",
                {
                    "challenge": CHALLENGE,
                    "body": v._cap_prior(DELIVERABLE_TEXT),
                    "dimensions": dims_block,
                    "rubric": rubric_block,
                    "closing": user[user.index("existe — não a invente") :].split("\n\n", 1)[1],
                },
            ),
            builder=(
                "judge_user",
                {
                    "challenge": CHALLENGE,
                    "deliverable_text": DELIVERABLE_TEXT,
                    "dimensions": dims,
                    "rubric_text": rubric,
                    "structured": structured,
                },
            ),
        )
        if name == "judge_user_structured_rubric":
            g.write(
                "judge_rubric",
                rubric_block,
                legacy="verification._build_user rubric block (sliced)",
                template=("judge_rubric", {"rubric": RUBRIC}),
            )
            g.write(
                "judge_closing_structured",
                user[user.index("existe — não a invente") :].split("\n\n", 1)[1],
                legacy="verification._build_user closing, structured path (sliced)",
                template=("judge_closing_structured", {}),
            )
            dim = v.CANONICAL_DIMENSIONS[0]
            g.write(
                "judge_dimension",
                dims_block.split("\n- ", 1)[0],
                legacy="verification._build_user one dimension with help (sliced)",
                template=("judge_dimension", {"name": dim, "help": v._DIMENSION_HELP[dim]}),
            )
        if name == "judge_user_text_rubric":
            g.write(
                "judge_closing_text",
                user[user.index("existe — não a invente") :].split("\n\n", 1)[1],
                legacy="verification._build_user closing, text path (sliced)",
                template=("judge_closing_text", {"schema": dumps(v._SCHEMA)}),
            )
            structured_user = v._build_user(
                CHALLENGE, DELIVERABLE_TEXT, dims, rubric, structured=True
            )
            structured_dims = between(
                structured_user, "se faltar base):\n", rubric_block + "\n\nREGRA DE CITAÇÃO"
            )
            g.write(
                "judge_dimension_name_rule",
                dims_block[len(structured_dims) :],
                legacy="verification._build_user dimension-name rule, text path (sliced)",
                template=("judge_dimension_name_rule", {}),
            )


def grounding(g: Goldens) -> None:
    v = g.legacy.v
    cap = Capture('{"claims": []}')
    v.ground_claims(
        provider=cap,
        claims=CLAIMS,
        artifacts_text=ARTIFACTS_TEXT,
        language=LANGUAGE,
        secoes=ARTIFACTS_SECOES,
    )
    (call,) = cap.calls
    if call.get("temperature") != v.JUDGE_TEMPERATURE:
        raise RuntimeError("grounding temperature changed")
    g.write(
        "grounding_system",
        call["system"],
        legacy="verification._GROUNDING_SYSTEM.format(language=...)",
        template=("grounding_system", {"language": LANGUAGE}),
    )
    g.write(
        "grounding_user",
        call["user"],
        legacy="verification.ground_claims user",
        template=(
            "grounding_user",
            {
                "body": v.corpus_para_grounding(ARTIFACTS_TEXT, ARTIFACTS_SECOES),
                "claims": "\n".join(f"{i + 1}. {c}" for i, c in enumerate(CLAIMS)),
                "schema": dumps(v._GROUNDING_SCHEMA),
            },
        ),
        builder=(
            "grounding_user",
            {"claims": CLAIMS, "artifacts_text": ARTIFACTS_TEXT, "sections": ARTIFACTS_SECOES},
        ),
    )


# ── chat (the live route is v1's) ───────────────────────────────────────────


def chat(g: Goldens) -> None:
    runner = g.legacy.v1_runner
    context = "## Enquadramento\nO banco quer receita nova.\n\n## Priorização\nVencedora: limite."
    history = "user: qual venceu?\nassistant: o limite pré-aprovado."
    question = "Qual o primeiro passo?"
    cases = [
        ("chat_user_with_history", context, history),
        ("chat_user_first_question", context, ""),
        ("chat_user_empty_context", "", ""),
    ]
    for name, ctx, hist in cases:
        cap = Capture("Resposta.")
        crew = runner.CrewRunner(provider=cap, synth_provider=cap, max_workers=1)
        crew.answer(challenge=CHALLENGE, context=ctx, question=question, history=hist)
        (call,) = cap.calls
        if name == "chat_user_with_history":
            g.write(
                "chat_system",
                call["system"],
                legacy="engine.runner._CHAT_SYSTEM (v1, the live chat)",
                template=("chat_system", {}),
            )
            history_block = between(call["user"], "\n\n", "Pergunta do cliente")
            history_block = history_block[history_block.index("Conversa até agora") :]
            g.write(
                "chat_history",
                history_block,
                legacy="engine.runner.CrewRunner.answer history block (sliced)",
                template=("chat_history", {"history": hist}),
            )
        g.write(
            name,
            call["user"],
            legacy="engine.runner.CrewRunner.answer user (v1, the live chat)",
            template=(
                "chat_user",
                {
                    "challenge": CHALLENGE,
                    "context": ctx or "(vazio)",
                    "history_block": f"Conversa até agora:\n{hist}\n\n" if hist else "",
                    "question": question,
                },
            ),
            builder=(
                "chat_user",
                {"challenge": CHALLENGE, "context": ctx, "question": question, "history": hist},
            ),
        )
    failing = runner.CrewRunner(
        provider=Capture(error=RuntimeError("timeout do provedor")), max_workers=1
    )
    g.write(
        "chat_unavailable",
        failing.answer(challenge=CHALLENGE, context=context, question=question),
        legacy="engine.runner.CrewRunner.answer on provider error",
        template=("chat_unavailable", {"error": "timeout do provedor"}),
    )


def main() -> None:
    out = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else DEFAULT_OUT
    out.mkdir(parents=True, exist_ok=True)
    for child in out.iterdir():
        if child.is_dir() and (child / "input.json").exists():
            shutil.rmtree(child)
    os.environ.setdefault("CREW_AUDIT_LOG", "0")
    goldens = Goldens(out, Legacy())
    for step in (
        synth_system,
        section_hints,
        section,
        extras,
        gate_repair,
        defect_texts,
        judge,
        grounding,
        chat,
    ):
        step(goldens)
    print(f"{len(goldens.names)} fixtures written to {out}")


if __name__ == "__main__":
    main()
