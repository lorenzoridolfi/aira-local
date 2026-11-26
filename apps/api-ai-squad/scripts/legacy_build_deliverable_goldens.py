"""Parity fixtures of the WHOLE legacy ``build_deliverable`` (wave 2, W5), run by the real code.

For each scenario (``opportunity-committee`` and ``crisis-committee``, the two readouts in
production), this script runs the legacy v2 ``build_deliverable`` — with the legacy
``verify_deliverable`` as its ``verify_fn``, wired as ``runner._build_verify_fn`` does — over a
fixed set of phase records, with a scripted provider. Every model call is recorded as
``sha256(system, user, structured?)`` → the answers it got, in order. The v4 parity test
(``test_deliverable_parity.py``) seeds the same run, answers each request by looking its hash
up (so every v4 prompt must be byte-identical to the legacy one) and compares the resulting
``data`` (the template context) and the degradation fields with the legacy ``Deliverable``.

Run it with the LEGACY app's interpreter, from the repository root::

    apps/api-ai-squad-old/.venv/bin/python apps/api-ai-squad/scripts/legacy_build_deliverable_goldens.py

An optional argument overrides the output directory (default
``apps/api-ai-squad/tests/unit/orchestration/application/engine/deliverable/parity_golden``).

Pinned to make the run deterministic: the meta clock (``deliverable.datetime``), the dossier
collection and titles (``_fontes_do_disco``/``_titulos_do_disco``, read from the scenario's
``acervo`` instead of the disk), timing/audit off. The scripted provider answers by the content
of the prompt (fragment keys, per-item extras, judge vs. grounding), sanitizing like the real
``OpenAICompatProvider`` does, and announces ``supports_json_schema``.
"""

# A one-off generator, not product code: long literal records, imports after sys.path setup.
# ruff: noqa: E501, RUF001, PLR0911

from __future__ import annotations

import hashlib
import importlib
import json
import logging
import re
import shutil
import sys
import threading
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

REPO = Path(__file__).resolve().parents[3]
LEGACY_ROOT = REPO / "apps" / "api-ai-squad-old"
sys.path.insert(0, str(LEGACY_ROOT / "src"))


def _load(module: str) -> Any:
    """A legacy module, untyped on purpose: the v4 type checker does not see the legacy code."""
    return importlib.import_module(module)


_provider = _load("llm.provider")
LLMProvider: Any = _provider.LLMProvider
_sanitize = _provider._sanitize
L = _load("v2.engine.deliverable")
R = _load("v2.engine.runner")
LT = _load("v2.engine.timing")
LV = _load("v2.engine.verification")
slice_title = _load("v2.engine.dossier").slice_title
_models = _load("v2.engine.models")
PhaseArtifact = _models.PhaseArtifact
PhaseContribution = _models.PhaseContribution
Recipe = _models.Recipe
Squad = _models.Squad

LT.record = lambda **_: None  # no telemetry files
logging.disable(logging.CRITICAL)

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
    / "parity_golden"
)
EXAMPLES_DIR = LEGACY_ROOT / "crew_data" / "library" / "visual-artifacts"
NOW = datetime(2026, 10, 9, 15, 30, tzinfo=UTC)
CHALLENGE = "Como um banco médio pode monetizar o Open Finance com crédito para PMEs em 2027?"

RUBRIC = (
    "# Rubrica do readout\n\n"
    "| Dimensão | O que verificar | Severidade se violada |\n"
    "|---|---|---|\n"
    "| Rastreabilidade dos trilhos | cada afirmação tem origem num NN-*.md | media |\n"
    "| Recomendação acionável | a primeira ação é única e concreta | alta |\n"
)

ACERVO = [
    ["setor", "credito-pme.md", "# Crédito PME no SFN\nA carteira PME soma R$ 1,1 tri."],
    ["setor", "outro.md", "# Outro estudo — fintechs\nCorpo."],
    ["regulacao", "open-finance.md", "# Open Finance: fases e consentimento\nCorpo."],
]
INJETADAS = [
    "setor/credito-pme.md",
    "credito-pme.md",
    "regulacao/open-finance.md",
    "open-finance.md",
]


def lens(
    name: str, role: str, text: str, ok: bool = True, citations: list[str] | None = None
) -> dict[str, Any]:
    return {"name": name, "role": role, "text": text, "ok": ok, "citations": citations or []}


OPPORTUNITY = {
    "name": "opportunity-committee",
    "template": "library/visual-artifacts/readout-opportunity-committee.html",
    "squad_name": "Comitê de Oportunidades",
    "orchestrator_title": "Facilitadora",
    "gate": True,
    "rubric": RUBRIC,
    "phases": [
        {
            "key": "enquadrar",
            "name": "Enquadramento",
            "primitive": "frame-challenge",
            "artifact": "01-enquadramento",
            "text": "## Resumo\nO banco quer receita nova com crédito PME via Open Finance.\n\n## Desafio\nMonetizar dados de fluxo de caixa.",
            "contributors_ok": 0,
            "contributors_total": 0,
            "phase_ok": True,
            "lenses": [],
        },
        {
            "key": "ler-setor",
            "name": "Leitura setorial",
            "primitive": "parallel-inquiry",
            "artifact": "02-leitura",
            "text": "## Resumo\nCarteira PME de R$ 1,1 tri [fonte: setor/credito-pme.md]. Fintechs avançam.\n\n## Por lente\nCliente quer limite rápido.",
            "contributors_ok": 2,
            "contributors_total": 2,
            "phase_ok": True,
            "lenses": [
                lens(
                    "Especialista Setorial",
                    "setorial",
                    "Carteira PME de R$ 1,1 tri [fonte: setor/credito-pme.md].",
                    citations=["setor/credito-pme.md", "credito-pme.md"],
                ),
                lens(
                    "Voz do Cliente",
                    "cliente",
                    "PMEs querem limite rápido e sem papelada.",
                    citations=["regulacao/open-finance.md", "open-finance.md"],
                ),
            ],
        },
        {
            "key": "agrupar",
            "name": "Clusterização",
            "primitive": "converge-cluster",
            "artifact": "03-clusters",
            "text": "## Resumo\nTrês grupos.\n\n## G1 — Limite pré-aprovado\nCrédito por fluxo de caixa.\n\n## G2 — Antecipação via Pix\nRecebíveis Pix.\n\n## G3 — Conta PJ integrada\nERP e conta.",
            "contributors_ok": 1,
            "contributors_total": 1,
            "phase_ok": True,
            "lenses": [lens("Especialista Setorial", "setorial", "G1, G2 e G3 agrupados.")],
        },
        {
            "key": "priorizar",
            "name": "Priorização",
            "primitive": "converge-decision-matrix",
            "artifact": "05-priorizacao",
            "text": "## Resumo\nVencedora: Limite pré-aprovado (G1), 90.\n\n## Matriz\n| Conceito | Total |\n|---|---|\n| Limite pré-aprovado | 90 |",
            "contributors_ok": 2,
            "contributors_total": 3,
            "phase_ok": True,
            "lenses": [
                lens(
                    "Especialista Setorial",
                    "setorial",
                    "NOTA Especialista Setorial — Limite pré-aprovado: 5\nNOTA Especialista Setorial — Antecipação via Pix: 3",
                ),
                lens("Voz do Cliente", "cliente", "NOTA Voz do Cliente — Limite pré-aprovado: 4"),
                lens(
                    "Analista de Risco", "risco", "_(contribuição indisponível: timeout)_", ok=False
                ),
            ],
        },
        {
            "key": "sintese",
            "name": "Síntese Executiva",
            "primitive": "synthesis",
            "artifact": "07-sintese",
            "text": "## Resumo\nRecomendamos o Limite pré-aprovado. Próximo passo: piloto com 500 PMEs.",
            "contributors_ok": 0,
            "contributors_total": 0,
            "phase_ok": True,
            "lenses": [],
        },
    ],
}

CRISIS = {
    "name": "crisis-committee",
    "template": "library/visual-artifacts/readout-crisis-committee.html",
    "squad_name": "Comitê de Crise",
    "orchestrator_title": "Coordenador de Crise",
    "gate": True,
    "rubric": None,
    "phases": [
        {
            "key": "enquadrar",
            "name": "Enquadramento do cenário",
            "primitive": "frame-challenge",
            "artifact": "",
            "text": "## Resumo\nCenário: o BCB limita o compartilhamento de dados em 2027.",
            "contributors_ok": 0,
            "contributors_total": 0,
            "phase_ok": True,
            "lenses": [],
        },
        {
            "key": "deliberar",
            "name": "Deliberação do painel",
            "primitive": "parallel-inquiry",
            "artifact": "02-deliberacao",
            "text": "## Resumo\nO painel vê perda de receita e risco regulatório [fonte: regulacao/open-finance.md].",
            "contributors_ok": 3,
            "contributors_total": 3,
            "phase_ok": True,
            "lenses": [
                lens(
                    "Estrategista de Negócio",
                    "estrategia",
                    "Receita PME cai 15% [premissa: 1/3 da carteira depende de dados].",
                    citations=["regulacao/open-finance.md", "open-finance.md"],
                ),
                lens(
                    "Regulador / Compliance",
                    "regulatoria",
                    "Consentimento renovado a cada 12 meses.",
                ),
                lens("Analista de Mercado", "mercado", "Fintechs perdem vantagem."),
            ],
        },
        {
            "key": "sintese",
            "name": "Síntese do comitê",
            "primitive": "synthesis",
            "artifact": "04-sintese",
            "text": "## Resumo\nPostura proativa: renegociar consentimentos.",
            "contributors_ok": 0,
            "contributors_total": 0,
            "phase_ok": False,
            "lenses": [],
        },
    ],
}

# ── scripted answers ─────────────────────────────────────────────────────────────

KEYS_RE = re.compile(r"Você preenche UMA parte do entregável final: ([^.]+)\. ")
SCHEMA_RE = re.compile(r"<schema>\n(.*)\n</schema>", re.DOTALL)
PINNED_RE = re.compile(r"(?:conceito|lente) «([^»]+)»")

CONCEITOS = ["Limite pré-aprovado", "Antecipação via Pix", "Conta PJ integrada"]


def fill_dict(schema: Any, path: str) -> dict[str, Any]:
    """:func:`fill` of an object example."""
    out: dict[str, Any] = fill(schema, path)
    return out


def _group(rx: re.Pattern[str], text: str) -> str:
    """The first group of ``rx`` in ``text``; every scripted prompt carries it."""
    m = rx.search(text)
    if m is None:
        raise ValueError(f"scripted prompt without {rx.pattern!r}")
    return m.group(1)


def fill(schema: Any, path: str) -> Any:
    """A deterministic value shaped after the example (two items per list)."""
    if isinstance(schema, dict):
        return {k: fill(v, f"{path}.{k}") for k, v in schema.items()}
    if isinstance(schema, list):
        if not schema:
            return []
        return [fill(schema[0], f"{path}[{i}]") for i in range(2)]
    if isinstance(schema, bool):
        return False
    if isinstance(schema, (int, float)):
        return 3
    if "sizing" in path:
        return "R$ 120 milhões [premissa: 40 mil PMEs × R$ 3.000]"
    if path.endswith("contexto_de_mercado"):
        return "Fintechs avançam — e a carteira soma R$ 1,1 tri [fonte: setor/credito-pme.md]."
    if path.endswith("custo_de_inacao"):
        return "Perda de R$ 40 milhões ao ano [fonte: setor/outro.md]."
    return f"Conteúdo de {path} na sessão."


def opportunity_section(keys: list[str], schema: dict[str, Any], user: str) -> dict[str, Any]:
    pinned = PINNED_RE.findall(user.split("Você preenche UMA parte", 1)[1])
    if keys == ["decisao"]:
        if "Gere APENAS a linha da matriz" in user:
            nome = pinned[0]
            return {
                "decisao": {
                    "matriz": [{"ideia": nome, "celulas": [3, 4, 3, 4, 3, 3], "total": None}]
                }
            }
        criterios = [
            {"nome": n}
            for n in (
                "Setorial",
                "Cliente",
                "Crescimento",
                "Viabilidade",
                "Parceria",
                "Regulatória",
            )
        ]
        return {
            "decisao": {
                "criterios": criterios,
                "ranking": [
                    {"ideia": "Limite pré-aprovado", "score": 90, "impacto": 80, "esforco": 30},
                    {"ideia": "G2, Antecipação via Pix", "score": 70, "impacto": 60, "esforco": 40},
                    {"ideia": "Conta PJ integrada", "score": 50, "impacto": 40, "esforco": 70},
                ],
                "matriz": [
                    {
                        "ideia": "Limite pré-aprovado",
                        "celulas": [5, 4, 5, 4, 4, 5],
                        "total": 90,
                        "justificativas": ["Mercado grande."] * 6,
                    },
                    {
                        "ideia": "Antecipação via Pix",
                        "celulas": [3, "alto", 3, 4, 3, 3],
                        "total": "70",
                    },
                    {"ideia": "Conta PJ integrada", "celulas": [2, 3, 2, 3, 3, 2], "total": 50},
                ],
                "eliminados": [{"conceito": "Cashback PME", "motivo": "Sem base regulatória."}],
            }
        }
    if keys == ["conceitos"]:

        def card(nome: str, rank: int) -> dict[str, Any]:
            base = fill_dict(schema["conceitos"][0], "conceitos[0]")
            base.update({"nome": nome, "rank": rank, "score": None})
            return base

        if "Gere APENAS o card do conceito" in user:
            return {"conceitos": [card(pinned[0], 3)]}
        return {"conceitos": [card(CONCEITOS[0], 1), card(f"G2 — {CONCEITOS[1]}", 2)]}
    if keys == ["recomendacao"]:
        out = fill_dict(schema, "")
        out["recomendacao"]["principal"] = (
            "Limite pré-aprovado: crédito por fluxo de caixa [fonte: setor/outro.md]."
        )
        out["recomendacao"]["racional"] = "G1 tem o maior score e a menor dependência de parceiro."
        return out
    return fill_dict(schema, "")


def crisis_section(keys: list[str], schema: dict[str, Any], user: str) -> dict[str, Any]:
    pinned = PINNED_RE.findall(user.split("Você preenche UMA parte", 1)[1])
    if keys == ["matriz_impacto"]:
        row = fill(schema["matriz_impacto"][0], "matriz_impacto[0]")
        if "Gere APENAS a linha da lente" in user:
            row["especialista"] = pinned[0]
            return {"matriz_impacto": [row]}
        row["especialista"] = "Estrategista de Negócio"
        other = dict(row, especialista="(Inferido da Deliberação)")
        return {"matriz_impacto": [row, other]}
    if keys == ["mapa_impactos"]:
        levels = ["alta", "media", "baixa", "alta, confiança da simulação", "media"]
        horizons = ["imediato", "curto prazo", "medio-longo prazo", "curto prazo", "imediato"]
        return {
            "mapa_impactos": [
                {
                    "area": f"Área {i + 1}",
                    "descricao": f"Impacto {i + 1} no crédito PME.",
                    "horizonte": horizons[i],
                    "severidade": levels[i],
                    "probabilidade": levels[(i + 1) % 5],
                    "acao_dependencia": "Depende de Produtos.",
                }
                for i in range(5)
            ]
        }
    if keys == ["recomendacao_estrategica"]:
        out = fill_dict(schema, "")
        re_ = out["recomendacao_estrategica"]
        re_["postura"] = "Proativa"
        re_["confianca"] = "Alta"
        re_["acoes_prioritarias"] = [
            {
                "acao": f"Ação {i}",
                "responsavel": "Diretoria de Produtos",
                "prazo": "90 dias",
                "esforco": "Médio",
            }
            for i in range(1, 4)
        ]
        return out
    return fill_dict(schema, "")


class Scripted:
    def __init__(self, scenario: dict[str, Any]) -> None:
        self.scenario = scenario
        self.calls: dict[str, list[str]] = {}
        self.order: list[str] = []
        self.judged = 0
        self.lock = threading.Lock()

    def key(self, system: str, user: str, structured: bool) -> str:
        blob = json.dumps([system, user, structured], ensure_ascii=False)
        return hashlib.sha256(blob.encode("utf-8")).hexdigest()

    def answer(self, system: str, user: str, response_format: dict[str, Any] | None) -> str:
        if user.startswith("Registros das fases da sessão"):
            body = self.grounding(user)
        elif user.startswith("Desafio original da sessão"):
            with self.lock:
                self.judged += 1
                n = self.judged
            body = self.judge(n)
        else:
            body = self.section(user)
        with self.lock:
            k = self.key(system, user, response_format is not None)
            self.calls.setdefault(k, []).append(body)
            self.order.append(k)
        return body

    def section(self, user: str) -> str:
        keys = [k.strip() for k in _group(KEYS_RE, user).split(",")]
        schema = json.loads(_group(SCHEMA_RE, user))
        if self.scenario["name"] == "opportunity-committee":
            if (
                keys == ["riscos"]
                and "verificador independente" not in user
                and not self.scenario.get("_riscos_retried")
            ):
                # One unreadable answer: the fragment is retried with the SAME prompt.
                self.scenario["_riscos_retried"] = True
                return "Não consegui estruturar."
            out = opportunity_section(keys, schema, user)
        else:
            out = crisis_section(keys, schema, user)
        return "```json\n" + json.dumps(out, ensure_ascii=False, indent=1) + "\n```"

    def judge(self, n: int) -> str:
        if self.scenario["name"] == "opportunity-committee" and n == 1:
            verdict = {
                "veredito": "fail",
                "dimensoes": [
                    {
                        "dimensao": "Consistência interna",
                        "status": "falha",
                        "observacao": "a recomendação cita fonte não injetada",
                    },
                    {
                        "dimensao": "Rastreabilidade dos trilhos",
                        "status": "falha",
                        "observacao": "sem trilho",
                    },
                    {"dimensao": "Acionabilidade", "status": "ok", "observacao": "ok"},
                ],
                "itens": [
                    {
                        "severidade": "alta",
                        "item": "remover a fonte não injetada",
                        "citacao": "isto não está no entregável",
                    },
                    {"severidade": "media", "item": "citar os trilhos", "citacao": ""},
                ],
            }
        else:
            verdict = {
                "veredito": "pass",
                "dimensoes": [
                    {"dimensao": d, "status": "ok", "observacao": "ok"}
                    for d in ("Completude vs. contrato", "Consistência interna", "Acionabilidade")
                ],
                "itens": [{"severidade": "baixa", "item": "encurtar o título", "citacao": ""}],
            }
        return json.dumps(verdict, ensure_ascii=False)

    def grounding(self, user: str) -> str:
        claims = re.findall(
            r"^\d+\. (.+)$",
            user.split("Afirmações-chave do entregável:\n", 1)[1].split("\n\n", 1)[0],
            re.MULTILINE,
        )
        graded = []
        for i, c in enumerate(claims):
            suporte = "suportada"
            if self.scenario["name"] == "crisis-committee" and i == 0:
                suporte = "sem-lastro"
            elif i == 1:
                suporte = "parcial"
            graded.append(
                {
                    "claim": c,
                    "suporte": suporte,
                    "fonte": "02-deliberacao.md" if suporte != "sem-lastro" else "",
                }
            )
        return json.dumps({"claims": graded}, ensure_ascii=False)


class StubProvider(LLMProvider):  # type: ignore[misc]  # the legacy base is untyped here
    def __init__(self, scripted: Scripted) -> None:
        self.scripted = scripted

    def supports_json_schema(self) -> bool:
        return True

    def complete(
        self,
        system: str,
        user: str,
        *,
        temperature: float | None = None,
        max_tokens: int | None = None,
        on_delta: Any = None,
        on_usage: Any = None,
        response_format: dict[str, Any] | None = None,
    ) -> Any:
        # The real OpenAICompatProvider sanitizes every answer (``_sanitize``).
        return _sanitize(self.scripted.answer(system, user, response_format))


class _FixedDatetime(datetime):
    @classmethod
    def now(cls, tz: Any = None) -> Any:
        return NOW


def run_scenario(scenario: dict[str, Any]) -> dict[str, Any]:
    scripted = Scripted(scenario)
    provider = StubProvider(scripted)
    artifacts = [
        PhaseArtifact(
            phase_id=p["key"],
            name=p["name"],
            primitive=p["primitive"],
            text=p["text"],
            contributors=[x["name"] for x in p["lenses"]],
            contributors_ok=p["contributors_ok"],
            contributors_total=p["contributors_total"],
            phase_ok=p["phase_ok"],
            contributions=[
                PhaseContribution(
                    agent_slug=x["name"].lower().replace(" ", "-"),
                    agent_name=x["name"],
                    role=x["role"],
                    text=x["text"],
                    ok=x["ok"],
                )
                for x in p["lenses"]
            ],
            artifact=p["artifact"],
        )
        for p in scenario["phases"]
    ]
    members = list(dict.fromkeys(x["name"] for p in scenario["phases"] for x in p["lenses"]))
    fontes = {r for p in scenario["phases"] for x in p["lenses"] for r in x["citations"]} or None
    prior = R._compose_prior([(a.name, a.text) for a in artifacts], direct=3)

    L.datetime = _FixedDatetime
    L._fontes_do_disco = lambda: {f for s, a, _ in ACERVO for f in (a, f"{s}/{a}")}
    L._titulos_do_disco = lambda: {a.lower(): t for _s, a, b in ACERVO if (t := slice_title(b))}

    verify_fn = None
    if scenario["gate"]:
        artifacts_text, secoes = R._corpus_do_grounding(artifacts, ligado=True)

        def verify_fn(texto: str, claims: list[str] | None = None) -> dict[str, Any]:
            verdict: dict[str, Any] = LV.verify_deliverable(
                provider=provider,
                challenge=CHALLENGE,
                deliverable_text=texto,
                language="pt-BR",
                rubric_text=scenario["rubric"],
                claims=claims,
                artifacts_text=artifacts_text,
                artifacts_secoes=secoes,
                samples=1,
            ).model_dump()
            return verdict

    deliverable = L.build_deliverable(
        recipe=Recipe(name=scenario["name"], readout_template=scenario["template"]),
        squad=Squad(
            name=scenario["squad_name"],
            recipe=scenario["name"],
            orchestrator_title=scenario["orchestrator_title"],
        ),
        challenge=CHALLENGE,
        member_names=members,
        prior=prior,
        artifacts=artifacts,
        synth_provider=provider,
        verify_fn=verify_fn,
        fontes_injetadas=fontes,
    )
    if deliverable is None:
        raise SystemExit(f"{scenario['name']}: the legacy build returned no deliverable")
    example = json.loads(
        (
            EXAMPLES_DIR / Path(scenario["template"]).name.replace(".html", ".context.json")
        ).read_text(encoding="utf-8")
    )
    return {
        "legacy": "v2.engine.deliverable.build_deliverable + verification.verify_deliverable",
        "now": NOW.isoformat(),
        "challenge": CHALLENGE,
        "squad_name": scenario["squad_name"],
        "orchestrator_title": scenario["orchestrator_title"],
        "gate": scenario["gate"],
        "rubric": scenario["rubric"],
        "acervo": ACERVO,
        "phases": scenario["phases"],
        "member_names": members,
        "example": example,
        "calls": dict(sorted(scripted.calls.items())),
        "call_count": len(scripted.order),
        "expected": {
            "data": json.loads(json.dumps(deliverable.data, ensure_ascii=False)),
            "degraded": deliverable.degraded,
            "degraded_reason": deliverable.degraded_reason,
            "panel_ok": deliverable.panel_ok,
            "panel_total": deliverable.panel_total,
            "missing_slots": list(deliverable.missing_slots),
        },
    }


def main() -> None:
    out = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else DEFAULT_OUT
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    for scenario in (OPPORTUNITY, CRISIS):
        fixture = run_scenario(dict(scenario))
        (out / f"{scenario['name']}.json").write_text(
            json.dumps(fixture, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
        )
        print(
            f"{scenario['name']}: {fixture['call_count']} calls, degraded={fixture['expected']['degraded']} ({fixture['expected']['degraded_reason']})"
        )


if __name__ == "__main__":
    main()
