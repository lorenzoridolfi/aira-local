"""Generate the session prompt goldens from the legacy v2 engine (LG-21, T6).

One-off, local-only tool. It imports the REAL legacy code (``apps/api-ai-squad-old/src/v2/engine``)
and records what the v2 engine sends to the LLM for a set of representative inputs. The v4 session
engine must render the same bytes from the same inputs (``prompts/session/*.v1.txt``).

Run it with the LEGACY app's interpreter (it needs the legacy dependencies, not the v4 ones),
from the repository root::

    apps/api-ai-squad-old/.venv/bin/python apps/api-ai-squad/scripts/legacy_prompt_goldens.py

(no venv yet? ``cd apps/api-ai-squad-old && python3.13 -m venv .venv &&
.venv/bin/pip install -r requirements.txt``). An optional argument overrides the output
directory. The default is
``apps/api-ai-squad/tests/unit/orchestration/application/engine/prompts_golden``, whose
fixture sub-directories are deleted and rewritten on every run.

Each fixture is ``<name>/input.json`` + ``<name>/expected.txt`` (the exact legacy string, no
trailing newline added). ``input.json`` keys:

- ``legacy``: the legacy function the expected text came from;
- ``config``: the legacy caps pinned while rendering (they shape the text);
- ``template`` (optional): ``{"name", "vars"}``. The prompt maps 1:1 to one session template and
  plain ``string.Template.substitute(vars)`` must give ``expected.txt``. The vars come from legacy
  helpers or from slicing legacy output, never from re-typed prompt text;
- ``builder`` + ``args`` (optional): the composite prompt that the T7 ``SessionPromptBuilder``
  must render from these semantic inputs;
- ``data`` (optional): the expected text is JSON built from ``generic_tasks.v1.json`` or
  ``tools.v1.json``.

Nothing reaches an LLM: a capturing fake provider records the prompts. Telemetry (timing, audit,
usage ledger) is stubbed out, and slice and method bodies come from the fixture inputs.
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
    / "prompts_golden"
)

# Legacy caps pinned while rendering. They are the legacy defaults (v2/config.py) except
# SPAWN_WORD_CAP, which each lens fixture states explicitly.
CONFIG: dict[str, Any] = {
    "SPAWN_WORD_CAP": 0,
    "ORCH_SECTION_MAX_CHARS": 2800,
    "ORCH_CONTEXT_MAX_CHARS": 12000,
    "PRIOR_DIRECT_MAX_CHARS": 8000,
    "PRIOR_SUMMARY_MAX_CHARS": 3500,
    "DOSSIER_FILE_MAX_CHARS": 45000,
    "DOSSIER_AGENT_MAX_CHARS": 100000,
    "METHOD_FILE_MAX_CHARS": 6500,
    "METHOD_AGENT_MAX_CHARS": 9000,
    "DOSSIER_MODE": "declared",
    "METHODS_MODE": "declared",
    "SPAWN_TOOLS": "auto",
    "PHASE_JSON_SCHEMA": "off",
    "AUDIT_LOG": False,
    "PHASE_EFFORT": {},
    "MAX_WORKERS": 1,
}

LANGUAGE = "pt-BR"
TITLE = "Facilitador do Comitê de Oportunidades"
CHALLENGE = "Como um banco médio pode monetizar o Open Finance com crédito para PMEs em 2027"
CONTEXT = (
    "Setor financeiro brasileiro: bancos médios, cooperativas e fintechs de crédito, sob "
    "regulação do Banco Central (Resolução Conjunta 1/2020 e Open Finance fase 4)."
)
POSTURE = [
    "Cada especialista entrega Impacto / Efeito / Recomendação como listas curtas.",
    "Vocabulário: use 'cliente PME', evite 'usuário'.",
]
BRIEFING = (
    "## Resumo\nO banco quer receita nova com dados de Open Finance sem canibalizar a carteira "
    "atual de capital de giro. A tensão central é risco de crédito versus velocidade de "
    "aprovação.\n\n## Briefing\nProblema real: 62% das PMEs da base usam outro banco como "
    "principal [premissa: base do CRM]."
)

PERSONA_TOOLS = """<!-- REGRA DE PORTABILIDADE: este card não cita times nem fases. -->
# Especialista Setorial

Você é o especialista em crédito para PMEs no setor financeiro brasileiro.

## Seus dossiês

| Dossiê | Arquivo(s) | Para que serve |
|---|---|---|
| `setor-financeiro` | `credito-pme.md`, `inadimplencia.md` | Números de carteira e risco de PMEs |
| `setor-financeiro` | `open-finance.md` | Regras e adesão ao Open Finance |

Sua âncora é o dossiê. Sem dados reais, trabalhe com ordens de grandeza marcadas como estimativa.

## Seus instrumentos

| Método | Para que serve | Modos |
|---|---|---|
| `jobs-to-be-done` | Entender o trabalho que a PME contrata | inquiry, divergence |
| `pre-mortem` | Antecipar como a ideia falha | |

## Estilo

Direto, com números.
"""

PERSONA_PLAIN = """# Voz do Cliente

Você representa o dono de PME que toma crédito para capital de giro.
Fala em primeira pessoa e desconfia de taxa escondida."""

SLICE_BODIES = {
    "setor-financeiro/credito-pme.md": (
        "---\ntitulo: Crédito PME\n---\n# Crédito para PMEs\n\nCarteira PME no SFN: "
        "R$ 1,1 tri em 2026."
    ),
    "setor-financeiro/inadimplencia.md": (
        "# Inadimplência\n\nInadimplência PME acima de 90 dias: 4,8%."
    ),
    "setor-financeiro/open-finance.md": "# Open Finance\n\n45 milhões de consentimentos ativos.",
}
METHOD_BODIES = {
    "jobs-to-be-done": (
        "1. Liste o progresso que o cliente busca.\n2. Separe o funcional do emocional."
    ),
    "pre-mortem": "1. Imagine que a ideia falhou em 12 meses.\n2. Liste as causas mais prováveis.",
}

PRIOR_BLOCKS = [
    ("Enquadramento", BRIEFING),
    (
        "Leitura setorial",
        "## Resumo\nCrédito PME cresce 9% ao ano; Open Finance reduz custo de análise.\n\n"
        "### Especialista Setorial (especialista-setorial)\nCarteira de R$ 1,1 tri "
        "[fonte: setor-financeiro/credito-pme.md].",
    ),
    (
        "Ideação",
        "## Resumo\nTrês ideias: limite pré-aprovado por fluxo de caixa, antecipação de "
        "recebíveis via Pix e score compartilhado com cooperativas.",
    ),
]


# ── legacy runtime ──────────────────────────────────────────────────────────


def _load(module: str) -> Any:
    """A legacy module, untyped on purpose: the v4 type checker does not see the legacy code."""
    return importlib.import_module(module)


class Legacy:
    """The legacy modules, imported from ``apps/api-ai-squad-old/src`` with telemetry stubbed."""

    def __init__(self) -> None:
        sys.path.insert(0, str(LEGACY_SRC))
        self.config = _load("v2.config")
        self.runner = _load("v2.engine.runner")
        self.toolbox = _load("v2.engine.toolbox")
        self.dossier = _load("v2.engine.dossier")
        self.methods = _load("v2.engine.methods")
        self.models = _load("v2.engine.models")
        self.pin({})

        def noop(*_args: Any, **_kwargs: Any) -> None:
            return None

        @contextlib.contextmanager
        def no_usage(*_args: Any, **_kwargs: Any) -> Iterator[None]:
            yield

        self.runner.timing.record = noop
        self.runner.audit.record = noop
        self.runner.medindo = no_usage
        # Material bodies come from the fixture inputs, never from crew_data on disk.
        self.dossier._read = lambda path: SLICE_BODIES.get(
            f"{Path(path).parent.name}/{Path(path).name}", ""
        )
        self.methods._read = lambda path: METHOD_BODIES.get(Path(path).stem, "")

    def pin(self, overrides: dict[str, Any]) -> dict[str, Any]:
        values = {**CONFIG, **overrides}
        for key, value in values.items():
            setattr(self.config, key, value)
        return values

    def squad(self, *, context: str = "", posture: list[str] | None = None) -> Any:
        return self.models.Squad(
            name="golden",
            recipe="golden",
            language=LANGUAGE,
            orchestrator_title=TITLE,
            context=context,
            posture=posture or [],
        )

    def phase(self, **fields: Any) -> Any:
        fields.setdefault("id", "p1")
        return self.models.RecipePhase(**fields)

    def agent(self, slug: str, name: str, persona: str) -> Any:
        return self.models.Agent(slug=slug, name=name, persona=persona)

    def primitive(self, slug: str, mode: str = "") -> Any:
        return self.models.Primitive(slug=slug, mode=mode)

    def contribution(self, name: str, role: str, text: str, *, ok: bool = True) -> Any:
        return self.models.PhaseContribution(
            agent_slug=name.lower().replace(" ", "-"), agent_name=name, role=role, text=text, ok=ok
        )

    def crew(self, provider: Capture) -> Any:
        return self.runner.CrewRunner(provider=provider, synth_provider=provider, max_workers=1)


class Capture:
    """Fake legacy provider: records every prompt and answers with canned text."""

    model = "golden"

    def __init__(self, *, tools: bool, replies: list[str] | None = None) -> None:
        self._tools = tools
        self._replies = list(replies or [])
        self.calls: list[dict[str, Any]] = []

    def supports_tools(self) -> bool:
        return self._tools

    def _reply(self) -> str:
        return self._replies.pop(0) if self._replies else "RESPOSTA"

    def complete(self, system: str, user: str, **_kwargs: Any) -> str:
        self.calls.append({"system": system, "user": user})
        return self._reply()

    def complete_tools(
        self,
        system: str,
        user: str,
        *,
        tools: list[dict[str, Any]],
        dispatch: Callable[[str, str], str],
        **_kwargs: Any,
    ) -> str:
        self.calls.append({"system": system, "user": user, "tools": tools, "dispatch": dispatch})
        return self._reply()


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
        config: dict[str, Any] | None = None,
        template: tuple[str, dict[str, Any]] | None = None,
        builder: tuple[str, dict[str, Any]] | None = None,
        data: dict[str, Any] | None = None,
    ) -> None:
        if name in self.names:
            raise ValueError(f"duplicate fixture {name}")
        self.names.append(name)
        payload: dict[str, Any] = {"legacy": legacy, "config": config or self.legacy.pin({})}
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


# ── orchestrator system ─────────────────────────────────────────────────────


def orchestrator_system(g: Goldens) -> None:
    lg, rn = g.legacy, g.legacy.runner
    plain = rn._ORCH_SYSTEM.format(title=TITLE, language=LANGUAGE) + rn._squad_system_extras(
        lg.squad()
    )
    g.write(
        "orchestrator_system_plain",
        plain,
        legacy="runner._ORCH_SYSTEM + _squad_system_extras (no context, no posture)",
        template=("orchestrator_system", {"title": TITLE, "language": LANGUAGE}),
        builder=(
            "orchestrator_system",
            {"title": TITLE, "language": LANGUAGE, "context": "", "posture": []},
        ),
    )
    # The squad extras, as the orchestrator really receives them (captured from a call).
    cap = Capture(tools=False)
    crew = lg.crew(cap)
    crew._fase_de_orquestrador(
        lg.squad(context=CONTEXT, posture=POSTURE),
        lg.phase(name="Enquadramento", primitive="frame-challenge"),
        CHALLENGE,
        "",
    )
    g.write(
        "orchestrator_system_squad_extras",
        cap.calls[0]["system"],
        legacy="runner._orch_call system (_ORCH_SYSTEM + _squad_system_extras)",
        builder=(
            "orchestrator_system",
            {"title": TITLE, "language": LANGUAGE, "context": CONTEXT, "posture": POSTURE},
        ),
    )
    g.write(
        "orchestrator_context",
        rn._squad_system_extras(lg.squad(context=CONTEXT)),
        legacy="runner._squad_system_extras (context only)",
        template=("orchestrator_context", {"context": CONTEXT}),
    )
    g.write(
        "posture",
        rn._squad_system_extras(lg.squad(posture=POSTURE)),
        legacy="runner._squad_system_extras (posture only)",
        template=("posture", {"posture_lines": "\n".join(f"- {p}" for p in POSTURE)}),
    )


# ── lens system ─────────────────────────────────────────────────────────────


def lens_system(g: Goldens) -> None:
    lg, rn = g.legacy, g.legacy.runner
    persona = rn._strip_declarations(PERSONA_TOOLS)
    no_dash = "- " + rn._NO_DASH
    cases = [
        ("lens_system_cap", PERSONA_TOOLS, CONTEXT, POSTURE, 300, ""),
        ("lens_system_free", PERSONA_PLAIN, "", [], 0, ""),
        ("lens_system_divergence", PERSONA_TOOLS, CONTEXT, [], 250, "divergence"),
    ]
    for name, card, context, posture, cap, mode in cases:
        cfg = lg.pin({"SPAWN_WORD_CAP": 0})
        full = rn._agent_system(card, LANGUAGE, context, cap, mode, posture=posture)
        stripped = rn._strip_declarations(card)
        bare = rn._agent_system(card, LANGUAGE, "", cap, mode, posture=None)
        with_ctx = rn._agent_system(card, LANGUAGE, context, cap, mode, posture=None)
        context_block = inserted(with_ctx, bare, len(stripped))
        posture_block = inserted(full, with_ctx, len(stripped) + len(context_block))
        grounding = (
            rn._GROUNDING_DIVERGENCE_RULE if mode == "divergence" else rn._GROUNDING_TAG_RULE
        )
        depth = full[full.index(grounding) + len(grounding) : len(full) - len(no_dash)]
        g.write(
            name,
            full,
            legacy="runner._agent_system",
            config=cfg,
            template=(
                "lens_system",
                {
                    "persona": stripped,
                    "context_block": context_block,
                    "posture_block": posture_block,
                    "language": LANGUAGE,
                    "grounding_rule": grounding,
                    "depth": depth,
                },
            ),
            builder=(
                "lens_system",
                {
                    "persona": card,
                    "language": LANGUAGE,
                    "context": context,
                    "posture": posture,
                    "word_cap": cap,
                    "mode": mode,
                },
            ),
        )
        if name == "lens_system_cap":
            g.write(
                "lens_context",
                context_block,
                legacy="runner._agent_system context block (sliced)",
                template=("lens_context", {"context": context}),
            )
            g.write(
                "depth_cap",
                depth,
                legacy="runner._agent_system depth with cap > 0 (sliced)",
                template=("depth_cap", {"cap": str(cap)}),
            )
            g.write(
                "strip_declarations",
                persona,
                legacy="runner._strip_declarations",
                builder=("strip_declarations", {"persona": card}),
            )
        if name == "lens_system_free":
            g.write(
                "depth_free",
                depth,
                legacy="runner._agent_system depth with cap == 0 (sliced)",
                template=("depth_free", {}),
            )
    g.write(
        "grounding_tag",
        rn._GROUNDING_TAG_RULE,
        legacy="runner._GROUNDING_TAG_RULE",
        template=("grounding_tag", {}),
    )
    g.write(
        "grounding_divergence",
        rn._GROUNDING_DIVERGENCE_RULE,
        legacy="runner._GROUNDING_DIVERGENCE_RULE",
        template=("grounding_divergence", {}),
    )


# ── lens user + material ────────────────────────────────────────────────────


def _slices(lg: Legacy, persona: str) -> list[dict[str, str]]:
    return [{"ref": s.ref, "purpose": s.purpose} for s in lg.dossier.parse_declared(persona)]


def _methods(lg: Legacy, persona: str) -> list[dict[str, Any]]:
    return [
        {"slug": m.slug, "purpose": m.purpose, "modes": list(m.modes)}
        for m in lg.methods.parse_declared(persona)
    ]


def _material_args(lg: Legacy, persona: str, path: str) -> dict[str, Any]:
    slices = _slices(lg, persona)
    methods = _methods(lg, persona)
    return {
        "path": path,
        "mode": "",
        "dossier_slices": slices,
        "methods": methods,
        "dossier_limit": None,
        "methods_limit": None,
        "slice_bodies": {s["ref"]: SLICE_BODIES[s["ref"]] for s in slices},
        "method_bodies": {m["slug"]: METHOD_BODIES[m["slug"]] for m in methods},
    }


def _run_lens(
    lg: Legacy,
    *,
    tools: bool,
    agent: Any,
    role: str,
    phase: Any,
    prior: str,
    preload_dossier: bool,
) -> tuple[Capture, Any]:
    cap = Capture(tools=tools)
    crew = lg.crew(cap)
    if preload_dossier:
        crew._dossiers[agent.slug] = lg.dossier.resolve(agent.persona, None)
    crew._uma_lente(
        (agent, role),
        phase,
        lg.primitive(phase.primitive),
        CHALLENGE,
        prior,
        LANGUAGE,
        CONTEXT,
        POSTURE,
        False,
    )
    return cap, crew


def lens_user(g: Goldens) -> None:
    lg, rn, tb = g.legacy, g.legacy.runner, g.legacy.toolbox
    prior = rn._compose_prior(PRIOR_BLOCKS, direct=1)
    task = "Leia o desafio pela ótica de crédito e risco de PMEs."
    phase = lg.phase(
        name="Leitura setorial",
        primitive="parallel-inquiry",
        participants=["especialista-setorial"],
        tasks={"especialista-setorial": task},
    )
    agent = lg.agent("especialista-setorial", "Especialista Setorial", PERSONA_TOOLS)

    # Tool path: the catalogue goes in the prompt; the lens opens slices and methods on demand.
    cfg = lg.pin({"SPAWN_WORD_CAP": 0})
    cap, _crew = _run_lens(
        lg,
        tools=True,
        agent=agent,
        role="especialista-setorial",
        phase=phase,
        prior=prior,
        preload_dossier=False,
    )
    call = cap.calls[0]
    st = tb.build(PERSONA_TOOLS)
    lens_args = {
        "challenge": CHALLENGE,
        "prior": prior,
        "phase_name": phase.name,
        "primitive": phase.primitive,
        "role": "especialista-setorial",
        "agent_key": agent.slug,
        "tasks": dict(phase.tasks),
    }
    g.write(
        "lens_user_tools",
        call["user"],
        legacy="runner._uma_lente user (tool path, provider supports tools)",
        config=cfg,
        template=(
            "lens_user",
            {
                "challenge": CHALLENGE,
                "material": f"{st.catalogo}\n",
                "prior": prior,
                "phase_name": phase.name,
                "task": task,
            },
        ),
        builder=(
            "lens_user",
            {**lens_args, "material": _material_args(lg, PERSONA_TOOLS, "tools")},
        ),
    )
    g.write(
        "tool_definitions",
        json.dumps(call["tools"], ensure_ascii=False, indent=2),
        legacy="toolbox.build(...).tools (OpenAI function format)",
        config=cfg,
        data={
            "file": "tools",
            "dossier_enum": sorted({s["ref"] for s in _slices(lg, PERSONA_TOOLS)}),
            "method_enum": sorted(m["slug"] for m in _methods(lg, PERSONA_TOOLS)),
        },
    )

    # The catalogue pieces (legacy _arma_dossie / _arma_metodos / _linhas).
    slices = lg.dossier.parse_declared(PERSONA_TOOLS)
    methods = lg.methods.parse_declared(PERSONA_TOOLS)
    st_d = tb.SpawnTools()
    dossier_part = tb._arma_dossie(st_d, slices, None)
    st_m = tb.SpawnTools()
    methods_part = tb._arma_metodos(st_m, methods, None, "")
    g.write(
        "material_tools",
        tb.build(PERSONA_TOOLS).catalogo,
        legacy="toolbox.build(...).catalogo",
        config=cfg,
        template=("material_tools", {"catalog": f"{dossier_part}\n\n{methods_part}"}),
    )
    g.write(
        "material_tools_dossier",
        dossier_part,
        legacy="toolbox._arma_dossie",
        config=cfg,
        template=(
            "material_tools_dossier",
            {
                "limit": str(len(slices)),
                "lines": tb._linhas([(s.ref, s.purpose) for s in slices]),
            },
        ),
    )
    g.write(
        "material_tools_methods",
        methods_part,
        legacy="toolbox._arma_metodos (mode '')",
        config=cfg,
        template=(
            "material_tools_methods",
            {
                "mode_scope": "",
                "limit": str(len(methods)),
                "lines": tb._linhas([(m.slug, m.purpose) for m in methods]),
            },
        ),
    )
    with_mode = tb._arma_metodos(tb.SpawnTools(), methods, 1, "divergence")
    mode_scope = inserted(
        with_mode,
        tb._arma_metodos(tb.SpawnTools(), methods, 1, ""),
        len("Seu repertório de métodos"),
    )
    g.write(
        "mode_scope",
        mode_scope,
        legacy="toolbox._arma_metodos mode scope (sliced)",
        config=cfg,
        template=("mode_scope", {"mode": "divergence"}),
    )

    # Pre-injection path: provider without tools, dossier and methods go in the prompt.
    cap, crew = _run_lens(
        lg,
        tools=False,
        agent=agent,
        role="especialista-setorial",
        phase=phase,
        prior=prior,
        preload_dossier=True,
    )
    _st, material, minj, inj = crew._material_da_lente(
        Capture(tools=False), agent, phase, lg.primitive(phase.primitive)
    )
    g.write(
        "lens_user_preinjection",
        cap.calls[0]["user"],
        legacy="runner._uma_lente user (pre-injection path, provider without tools)",
        config=cfg,
        template=(
            "lens_user",
            {
                "challenge": CHALLENGE,
                "material": material,
                "prior": prior,
                "phase_name": phase.name,
                "task": task,
            },
        ),
        builder=(
            "lens_user",
            {**lens_args, "material": _material_args(lg, PERSONA_TOOLS, "preinjection")},
        ),
    )
    dossier_header = lg.dossier._header(inj.injected)
    g.write(
        "material_dossier",
        inj.text,
        legacy="dossier.resolve(...).text (declared mode)",
        config=cfg,
        template=(
            "material_dossier",
            {
                "lines": between(dossier_header, "[fonte: …]:\n", "\nFora desta lista"),
                "bodies": inj.text[len(dossier_header) + 1 :],
            },
        ),
    )
    methods_header = lg.methods._header(minj.injected, "")
    g.write(
        "material_methods",
        minj.text,
        legacy="methods.resolve(...).text",
        config=cfg,
        template=(
            "material_methods",
            {
                "mode_scope": "",
                "lines": between(methods_header, "não o descreva:\n", "\nAo final do output"),
                "bodies": minj.text[len(methods_header) + 1 :],
            },
        ),
    )

    # No material, first phase (empty prior), no task for the role: the generic task.
    plain_phase = lg.phase(
        name="Ideação", primitive="parallel-diverge", participants=["voz-do-cliente"]
    )
    plain_agent = lg.agent("voz-do-cliente", "Voz do Cliente", PERSONA_PLAIN)
    cap, _crew = _run_lens(
        lg,
        tools=True,
        agent=plain_agent,
        role="voz-do-cliente",
        phase=plain_phase,
        prior="",
        preload_dossier=False,
    )
    generic = rn._GENERIC_TASK["parallel-diverge"]
    g.write(
        "lens_user_generic_task",
        cap.calls[0]["user"],
        legacy="runner._uma_lente user (no material, empty prior, generic task)",
        config=cfg,
        template=(
            "lens_user",
            {
                "challenge": CHALLENGE,
                "material": "",
                "prior": "(nenhum ainda)",
                "phase_name": plain_phase.name,
                "task": generic,
            },
        ),
        builder=(
            "lens_user",
            {
                "challenge": CHALLENGE,
                "prior": "",
                "phase_name": plain_phase.name,
                "primitive": plain_phase.primitive,
                "role": "voz-do-cliente",
                "agent_key": plain_agent.slug,
                "tasks": {},
                "material": _material_args(lg, PERSONA_PLAIN, "tools"),
            },
        ),
    )


def tool_messages(g: Goldens) -> None:
    """Every ``SpawnTools.dispatch`` answer of the legacy tool loop."""
    lg, tb = g.legacy, g.legacy.toolbox
    expected: dict[str, str] = {}
    cases: dict[str, dict[str, Any]] = {}

    def case(name: str, answer: str, message: str | None, variables: dict[str, str]) -> None:
        expected[name] = answer
        cases[name] = {"message": message, "vars": variables}

    def args(key: str, value: str) -> str:
        return json.dumps({key: value})

    st = tb.build(PERSONA_TOOLS)
    case(
        "dossier_not_in_catalog",
        st.dispatch("abrir_dossie", args("arquivo", "outro/x.md")),
        "dossier_not_in_catalog",
        {"key": "outro/x.md"},
    )
    ref = "setor-financeiro/credito-pme.md"
    case(
        "dossier_opened",
        st.dispatch("abrir_dossie", args("arquivo", ref)),
        None,
        {"ref": ref, "body": SLICE_BODIES[ref]},
    )
    case(
        "dossier_opened_by_file_name",
        st.dispatch("abrir_dossie", args("arquivo", "open-finance.md")),
        None,
        {"ref": "setor-financeiro/open-finance.md"},
    )
    case(
        "dossier_already_open",
        st.dispatch("abrir_dossie", args("arquivo", ref)),
        "dossier_already_open",
        {"ref": ref},
    )
    case(
        "method_not_in_repertoire",
        st.dispatch("abrir_metodo", args("metodo", "swot")),
        "method_not_in_repertoire",
        {"slug": "swot"},
    )
    case(
        "method_opened",
        st.dispatch("abrir_metodo", args("metodo", "pre-mortem")),
        None,
        {"slug": "pre-mortem", "body": METHOD_BODIES["pre-mortem"]},
    )
    case(
        "method_already_open",
        st.dispatch("abrir_metodo", args("metodo", "pre-mortem")),
        "method_already_open",
        {"slug": "pre-mortem"},
    )
    case(
        "unknown_tool",
        st.dispatch("buscar_na_web", "{}"),
        "unknown_tool",
        {"name": "buscar_na_web"},
    )

    limited = tb.build(PERSONA_TOOLS, dossier_limit=1, methods_limit=1)
    limited.dispatch("abrir_dossie", args("arquivo", ref))
    limited.dispatch("abrir_metodo", args("metodo", "pre-mortem"))
    case(
        "dossier_limit_reached",
        limited.dispatch("abrir_dossie", args("arquivo", "inadimplencia.md")),
        "dossier_limit_reached",
        {},
    )
    case(
        "method_limit_reached",
        limited.dispatch("abrir_metodo", args("metodo", "jobs-to-be-done")),
        "method_limit_reached",
        {},
    )

    missing_persona = PERSONA_TOOLS.replace("`open-finance.md`", "`sem-corpo.md`").replace(
        "`pre-mortem`", "`sem-card`"
    )
    missing = tb.build(missing_persona)
    case(
        "dossier_missing",
        missing.dispatch("abrir_dossie", args("arquivo", "sem-corpo.md")),
        "dossier_missing",
        {"ref": "setor-financeiro/sem-corpo.md"},
    )
    case(
        "method_missing",
        missing.dispatch("abrir_metodo", args("metodo", "sem-card")),
        "method_missing",
        {"slug": "sem-card"},
    )

    lg.pin({"DOSSIER_AGENT_MAX_CHARS": 10, "METHOD_AGENT_MAX_CHARS": 10})
    tight = tb.build(PERSONA_TOOLS)
    case(
        "dossier_over_budget",
        tight.dispatch("abrir_dossie", args("arquivo", ref)),
        "dossier_over_budget",
        {"ref": ref},
    )
    case(
        "method_over_budget",
        tight.dispatch("abrir_metodo", args("metodo", "pre-mortem")),
        "method_over_budget",
        {"slug": "pre-mortem"},
    )
    lg.pin({})

    g.write(
        "tool_messages",
        json.dumps(expected, ensure_ascii=False, indent=2),
        legacy="toolbox.SpawnTools.dispatch (every answer); budget cases pin both caps to 10",
        data={"file": "tools", "cases": cases},
    )


# ── orchestrator phases ─────────────────────────────────────────────────────


def _orchestrator_call(g: Goldens, method: str, phase: Any, *call_args: Any) -> dict[str, Any]:
    lg = g.legacy
    cap = Capture(tools=False)
    crew = lg.crew(cap)
    getattr(crew, method)(lg.squad(context=CONTEXT, posture=POSTURE), phase, *call_args)
    if len(cap.calls) != 1:
        raise RuntimeError(f"{method} made {len(cap.calls)} LLM calls, expected 1")
    return cap.calls[0]


def _phase_args(phase: Any) -> dict[str, Any]:
    return {
        "phase_name": phase.name,
        "primitive": phase.primitive,
        "tasks": dict(phase.tasks),
        "variant": phase.variant,
        "gate": phase.gate,
    }


def frame_and_synthesis(g: Goldens) -> None:
    lg, rn = g.legacy, g.legacy.runner
    crew = lg.crew(Capture(tools=False))
    prior = rn._compose_prior(PRIOR_BLOCKS, direct=3)
    orch_task = "Inclua os critérios ponderados que o comitê vai usar na matriz."
    frames = [
        ("frame_challenge_plain", lg.phase(name="Enquadramento", primitive="frame-challenge")),
        (
            "frame_challenge_guided",
            lg.phase(
                name="Enquadramento",
                primitive="frame-challenge",
                tasks={"orchestrator": orch_task},
                variant="comitê de crédito",
            ),
        ),
        (
            "frame_challenge_auto_gate",
            lg.phase(
                name="Enquadramento",
                primitive="frame-challenge",
                tasks={"orchestrator": "Pergunte ao usuário quais critérios valida."},
                gate="validar-criterios",
            ),
        ),
    ]
    for name, phase in frames:
        call = _orchestrator_call(g, "_fase_de_orquestrador", phase, CHALLENGE, "")
        g.write(
            name,
            call["user"],
            legacy="runner._fase_de_orquestrador (frame-challenge, autonomous mode)",
            template=(
                "frame_challenge",
                {"phase_guidance": crew._phase_guidance(phase), "challenge": CHALLENGE},
            ),
            builder=("frame_challenge", {**_phase_args(phase), "challenge": CHALLENGE}),
        )
    only_orch = crew._phase_guidance(lg.phase(tasks={"orchestrator": orch_task}))
    only_variant = crew._phase_guidance(lg.phase(variant="comitê de crédito"))
    g.write(
        "phase_guidance_orchestrator",
        only_orch[1:],
        legacy="runner._phase_guidance (orchestrator task only, leading space removed)",
        template=("phase_guidance_orchestrator", {"orchestrator_task": orch_task}),
    )
    g.write(
        "phase_guidance_variant",
        only_variant[1:],
        legacy="runner._phase_guidance (variant only, leading space removed)",
        template=("phase_guidance_variant", {"variant": "comitê de crédito"}),
    )
    g.write(
        "auto_gate_guidance",
        rn._AUTO_GATE_GUIDANCE,
        legacy="runner._AUTO_GATE_GUIDANCE",
        template=("auto_gate_guidance", {}),
    )

    syntheses = [
        (
            "synthesis",
            lg.phase(
                name="Síntese & Readout",
                primitive="synthesis",
                tasks={
                    "orchestrator": "Valide com o usuário.",
                    "orchestrator_auto": "Feche com a recomendação e o plano de 90 dias.",
                },
                variant="readout executivo",
            ),
            prior,
        ),
        ("synthesis_empty_prior", lg.phase(name="Síntese", primitive="synthesis"), ""),
    ]
    for name, phase, phase_prior in syntheses:
        call = _orchestrator_call(g, "_fase_de_orquestrador", phase, CHALLENGE, phase_prior)
        g.write(
            name,
            call["user"],
            legacy="runner._fase_de_orquestrador (synthesis, autonomous mode)",
            template=(
                "synthesis",
                {"phase_guidance": crew._phase_guidance(phase), "prior": phase_prior or "(vazio)"},
            ),
            builder=("synthesis", {**_phase_args(phase), "prior": phase_prior}),
        )

    without = [
        (
            "phase_without_members_cluster",
            lg.phase(name="Clusterização", primitive="converge-cluster", variant="afinidade"),
            prior,
        ),
        (
            "phase_without_members_orchestrator_task",
            lg.phase(
                name="Consolidação",
                primitive="parallel-inquiry",
                tasks={"orchestrator": "Junte as leituras num mapa de riscos."},
            ),
            "",
        ),
        ("phase_without_members_default", lg.phase(name="Etapa livre", primitive=""), prior),
    ]
    for name, phase, phase_prior in without:
        call = _orchestrator_call(g, "_consolida_sem_membros", phase, phase_prior)
        user = call["user"]
        instruction = crew._orch_task(phase) or rn._ORCH_PHASE.get(
            phase.primitive, "Consolide os registros anteriores para esta fase."
        )
        g.write(
            name,
            user,
            legacy="runner._consolida_sem_membros",
            template=(
                "phase_without_members",
                {
                    "instruction": instruction,
                    "variant_hint": user[len(instruction) : user.index("\n\nABRA o registro")],
                    "prior": phase_prior or "(vazio)",
                },
            ),
            builder=("phase_without_members", {**_phase_args(phase), "prior": phase_prior}),
        )


# ── consolidation ───────────────────────────────────────────────────────────


def consolidation(g: Goldens) -> None:
    lg, rn = g.legacy, g.legacy.runner
    contribs = [
        lg.contribution(
            "Especialista Setorial",
            "especialista-setorial",
            "## Leitura\nCarteira PME de R$ 1,1 tri [fonte: setor-financeiro/credito-pme.md].",
        ),
        lg.contribution("Voz do Cliente", "voz-do-cliente", "Quero limite sem papelada."),
        lg.contribution(
            "Analista de Risco",
            "analista-de-risco",
            "_(contribuição indisponível: timeout)_",
            ok=False,
        ),
    ]
    contrib_args = [
        {"agent_name": c.agent_name, "role": c.role, "text": c.text, "ok": c.ok} for c in contribs
    ]
    prior = rn._compose_prior(PRIOR_BLOCKS, direct=1)
    prim = lg.primitive("parallel-inquiry")
    cases = [
        (
            "consolidate_synthesize",
            lg.phase(
                name="Leitura setorial",
                primitive="parallel-inquiry",
                tasks={"orchestrator": "Destaque as divergências entre risco e cliente."},
                variant="leitura ampla",
            ),
        ),
        (
            "consolidate_synthesize_units",
            lg.phase(name="Refinamento", primitive="parallel-inquiry", inject_record=1),
        ),
        (
            "consolidate_record",
            lg.phase(name="Ideação", primitive="parallel-diverge", consolidate="record"),
        ),
    ]
    for name, phase in cases:
        cap = Capture(tools=False, replies=["## Resumo\nCabeçalho.\n"])
        crew = lg.crew(cap)
        crew._briefing_text = BRIEFING
        crew._consolidate(
            lg.squad(context=CONTEXT, posture=POSTURE), phase, contribs, CHALLENGE, prior, prim
        )
        user = cap.calls[0]["user"]
        context = user[: user.index(f"Fase: {phase.name}.")]
        joined = rn.CrewRunner._join_contribs(contribs)
        no_verdict = crew._no_verdict_rule(prim)
        variables = {
            "context": context,
            "phase_name": phase.name,
            "phase_guidance": crew._phase_guidance(phase),
            "no_verdict_rule": no_verdict,
            "joined": joined,
        }
        template = "consolidate_synthesize"
        if phase.consolidate == "record":
            template = "consolidate_record"
            variables["phase_level_rule"] = crew._phase_level_rule(phase, "3")
        g.write(
            name,
            user,
            legacy=f"runner._consolidate (consolidate={phase.consolidate}, mode '')",
            template=(template, variables),
            builder=(
                "consolidate",
                {
                    **_phase_args(phase),
                    "consolidate": phase.consolidate,
                    "challenge": CHALLENGE,
                    "briefing": BRIEFING,
                    "prior": prior,
                    "inject_record": phase.inject_record,
                    "mode": "",
                    "contributions": contrib_args,
                },
            ),
        )
        if name == "consolidate_synthesize":
            briefing_at = context.index("Briefing da sessão")
            g.write(
                "consolidate_context_challenge",
                context[:briefing_at],
                legacy="runner._consolidate context, challenge piece (sliced)",
                template=("consolidate_context_challenge", {"challenge": CHALLENGE}),
            )
            g.write(
                "consolidate_context_briefing",
                context[briefing_at:],
                legacy="runner._consolidate context, briefing piece (sliced)",
                template=("consolidate_context_briefing", {"briefing": crew._briefing()}),
            )
            g.write(
                "join_contribs",
                joined,
                legacy="runner.CrewRunner._join_contribs",
                builder=("join_contribs", {"contributions": contrib_args}),
            )
            g.write(
                "no_verdict_rule",
                no_verdict,
                legacy="runner.CrewRunner._no_verdict_rule (mode '')",
                template=("no_verdict_rule", {}),
            )
        if name == "consolidate_synthesize_units":
            g.write(
                "consolidate_context_units",
                context[context.index("Unidades da fase anterior") :],
                legacy="runner._consolidate context, previous units piece (sliced)",
                template=(
                    "consolidate_context_units",
                    {"units": rn._cap(prior, CONFIG["ORCH_CONTEXT_MAX_CHARS"])},
                ),
            )
        if name == "consolidate_record":
            g.write(
                "phase_level_rule",
                variables["phase_level_rule"],
                legacy="runner._phase_level_rule (no phase_level fields)",
                template=("phase_level_rule", {"ordinal": "3"}),
            )


# ── round-robin ─────────────────────────────────────────────────────────────


def round_robin(g: Goldens) -> None:
    lg = g.legacy
    rounds = ["abertura", "réplica"]
    task = "Defenda o limite pré-aprovado por fluxo de caixa."
    phase = lg.phase(
        name="Debate",
        primitive="round-robin",
        participants=["especialista-setorial", "voz-do-cliente"],
        tasks={"especialista-setorial": task},
        rounds=rounds,
    )
    members = [
        (
            lg.agent("especialista-setorial", "Especialista Setorial", PERSONA_PLAIN),
            "especialista-setorial",
        ),
        (lg.agent("voz-do-cliente", "Voz do Cliente", PERSONA_PLAIN), "voz-do-cliente"),
    ]
    replies = ["Fala A1", "Fala B1", "Fala A2", "Fala B2", "CONSOLIDADO"]
    cap = Capture(tools=False, replies=list(replies))
    crew = lg.crew(cap)
    crew._run_round_robin(lg.squad(context=CONTEXT, posture=POSTURE), members, phase, CHALLENGE, "")
    if len(cap.calls) != len(replies):
        raise RuntimeError(f"round-robin made {len(cap.calls)} LLM calls")
    turns = [
        {"round": rnd, "agent_name": agent.name, "role": role, "text": replies[i]}
        for i, (rnd, (agent, role)) in enumerate(
            (rnd, member) for rnd in rounds for member in members
        )
    ]
    generic = lg.runner._GENERIC_TASK["round-robin"]
    for name, index, turn_task in (
        ("round_robin_turn_first", 0, task),
        ("round_robin_turn_later", 3, generic),
    ):
        user = cap.calls[index]["user"]
        turn = turns[index]
        g.write(
            name,
            user,
            legacy="runner._uma_fala",
            template=(
                "round_robin_turn",
                {
                    "challenge": CHALLENGE,
                    "prior": "(nenhum)",
                    "transcript": between(user, "Debate até agora nesta fase:\n", "\n\nRodada «"),
                    "round": turn["round"],
                    "task": turn_task,
                },
            ),
            builder=(
                "round_robin_turn",
                {
                    "challenge": CHALLENGE,
                    "prior": "",
                    "round": turn["round"],
                    "role": turn["role"],
                    "tasks": dict(phase.tasks),
                    "previous_turns": turns[:index],
                },
            ),
        )
    g.write(
        "round_robin_system",
        cap.calls[0]["system"],
        legacy="runner._uma_fala system (_agent_system without word cap and mode)",
        builder=(
            "lens_system",
            {
                "persona": PERSONA_PLAIN,
                "language": LANGUAGE,
                "context": CONTEXT,
                "posture": POSTURE,
                "word_cap": None,
                "mode": "",
            },
        ),
    )
    user = cap.calls[4]["user"]
    g.write(
        "round_robin_consolidate",
        user,
        legacy="runner._run_round_robin consolidation",
        template=(
            "round_robin_consolidate",
            {"phase_name": phase.name, "transcript": user.split("foi dito.\n\n", 1)[1]},
        ),
        builder=("round_robin_consolidate", {"phase_name": phase.name, "turns": turns}),
    )


# ── static data ─────────────────────────────────────────────────────────────


def generic_tasks(g: Goldens) -> None:
    rn = g.legacy.runner
    expected = {
        "lens_tasks": rn._GENERIC_TASK,
        "lens_default": rn._DEFAULT_TASK,
        "orchestrator_phase_tasks": rn._ORCH_PHASE,
        "orchestrator_phase_default": "Consolide os registros anteriores para esta fase.",
    }
    g.write(
        "generic_tasks",
        json.dumps(expected, ensure_ascii=False, indent=2),
        legacy="runner._GENERIC_TASK, _DEFAULT_TASK, _ORCH_PHASE (+ the inline default)",
        data={"file": "generic_tasks"},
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
        orchestrator_system,
        lens_system,
        lens_user,
        tool_messages,
        frame_and_synthesis,
        consolidation,
        round_robin,
        generic_tasks,
    ):
        step(goldens)
    print(f"{len(goldens.names)} fixtures written to {out}")


if __name__ == "__main__":
    main()
