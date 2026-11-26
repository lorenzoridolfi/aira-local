"""
Loader — lê o crew_v1 (markdown) e o manifesto (yaml) como DADO.

A receita e os agentes vivem no skill (CREW_SKILL_DIR); o manifesto do time
(o binding papel→agente) vive junto do protótipo (SQUADS_DIR). Nada é hard-coded:
o motor é runtime, o markdown é a fonte.
"""

from __future__ import annotations

import os
from functools import lru_cache

import yaml

from v2 import config
from v2.engine.models import (
    Agent,
    Primitive,
    QualityGate,
    Recipe,
    RecipePhase,
    RecipeRole,
    Squad,
    SquadMemberBinding,
)


def _split_frontmatter(text: str) -> tuple[dict, str]:
    """Separa o frontmatter YAML (entre '---') do corpo em prosa."""
    if text.lstrip().startswith("---"):
        parts = text.split("---", 2)
        if len(parts) >= 3:
            meta = yaml.safe_load(parts[1]) or {}
            return meta, parts[2].lstrip("\n")
    return {}, text


def _first_heading(body: str) -> str:
    for line in body.splitlines():
        s = line.strip()
        if s.startswith("# "):
            return s[2:].strip()
    return ""


def _inject(bloco: object, chave: str) -> int | None:
    """Uma entrada do bloco `inject:` da fase, nas três formas aceitas.

    `false` → 0 (não injeta) · `true`/ausente → None (tudo) · N → as N primeiras.
    Valor estranho vira None: política malformada não pode tirar do agente o
    material que ele receberia por default.
    """
    if not isinstance(bloco, dict):
        return None
    v = bloco.get(chave)
    if v is None or v is True:
        return None
    if v is False:
        return 0
    if isinstance(v, int):
        return max(0, v)
    return None


def _inject_record(bloco: object) -> int:
    """`inject.record` da fase: só `true` (ou um inteiro positivo) liga.

    Ausente/`false`/valor estranho → 0. O default é o oposto do `_inject` acima,
    e a assimetria é deliberada: dossiê e métodos ausentes querem dizer "tudo o
    que o card declara", enquanto registro ausente quer dizer "só o consolidado".
    Um valor malformado aqui não pode LIGAR a reinjeção de material verbatim —
    ao contrário do outro caso, onde o risco é tirar do agente o que ele teria.
    """
    if not isinstance(bloco, dict):
        return 0
    v = bloco.get("record")
    if v is True:
        return 1
    if isinstance(v, int) and not isinstance(v, bool):
        return 1 if v > 0 else 0
    return 0


def _inject_direct(bloco: object) -> int:
    """`inject.direct` da fase: quantos artefatos recentes vão INTEIROS.

    Ausente/inválido → 0, que o runner lê como "use o default do motor". Nunca
    derruba a receita: um número estranho aqui não pode mudar a composição do
    insumo de uma sessão inteira.
    """
    if not isinstance(bloco, dict):
        return 0
    v = bloco.get("direct")
    if isinstance(v, int) and not isinstance(v, bool) and v > 0:
        return v
    return 0


def _inject_prior(bloco: object) -> list[str]:
    """`inject.prior` da fase: os ids das fases que compõem o insumo.

    Ausente/forma estranha → vazio, que o runner lê como "todas as anteriores"
    (comportamento anterior). Um valor malformado nunca pode ESVAZIAR o insumo
    de uma fase: o risco de errar para o lado do silêncio é o agente trabalhar
    sem o material da tarefa.
    """
    if not isinstance(bloco, dict):
        return []
    v = bloco.get("prior")
    if isinstance(v, (str, int)) and not isinstance(v, bool):
        v = [v]
    if not isinstance(v, list):
        return []
    return [str(x).strip() for x in v if str(x).strip()]


def _inject_lens(bloco: object) -> list[str]:
    """`inject.lens` da fase: os papéis que recebem só a própria lente do insumo.

    `true` vira `["all"]` (todos os participantes); lista vira a lista. Como no
    `_inject_prior`, forma estranha → vazio, e vazio é o comportamento anterior:
    errar aqui tem de devolver material a mais, nunca a menos.
    """
    if not isinstance(bloco, dict):
        return []
    v = bloco.get("lens")
    if v is True:
        return ["all"]
    if not isinstance(v, list):
        return []
    return [str(x).strip() for x in v if str(x).strip()]


def _consolidate(valor: object) -> str:
    """`consolidate:` da fase. 'record', 'none' e 'transpose' mudam o
    comportamento; qualquer outra coisa (ausente, vazio, valor estranho) cai no
    default histórico."""
    v = str(valor or "").strip().lower()
    return v if v in {"record", "none", "transpose"} else "synthesize"


def _units(valor: object) -> int | dict[str, int] | None:
    """`units:` da fase: número, ou dict papel -> número.

    Forma estranha vira None (o motor decide pela primitiva) — nunca derruba o
    carregamento da receita.
    """
    if isinstance(valor, bool):
        return None
    if isinstance(valor, int):
        return valor
    if isinstance(valor, dict):
        saida = {
            str(k): int(v)
            for k, v in valor.items()
            if isinstance(v, int) and not isinstance(v, bool)
        }
        return saida or None
    return None


def _unit_label(valor: object) -> str | dict[str, str]:
    """`unit:` da fase: rótulo, ou dict papel -> rótulo."""
    if isinstance(valor, dict):
        return {str(k): str(v).strip() for k, v in valor.items() if str(v).strip()}
    return str(valor or "").strip()


def _per_unit(fields: object) -> list[str] | dict[str, list[str]]:
    """`fields.per_unit` da fase, nas duas formas que as receitas usam.

    Lista (vale para todos os papéis) ou dict papel -> lista (quando cada lente
    registra campos diferentes, ex.: a fase 1 do comitê). Qualquer outra forma
    vira vazio — campo malformado não pode derrubar o carregamento da receita.
    """
    if not isinstance(fields, dict):
        return []
    pu = fields.get("per_unit")
    if isinstance(pu, list):
        return [str(x) for x in pu]
    if isinstance(pu, dict):
        return {
            str(k): [str(x) for x in v]
            for k, v in pu.items()
            if isinstance(v, list)
        }
    return []


def _example(fields: object) -> str | dict[str, str]:
    """`fields.example` da fase: um bloco preenchido, string ou dict por papel.
    Forma estranha vira vazio (o contrato segue sem exemplo, nunca quebra)."""
    if not isinstance(fields, dict):
        return ""
    ex = fields.get("example")
    if isinstance(ex, str):
        return ex.strip()
    if isinstance(ex, dict):
        return {str(k): str(v).strip() for k, v in ex.items() if str(v).strip()}
    return ""


def _phase_level(fields: object) -> list[str]:
    """`fields.phase_level` da fase: os campos que SÓ o orquestrador produz.

    Forma estranha vira vazio — e vazio tem significado próprio na consolidação:
    a fase não tem nada de nível de fase, então o orquestrador escreve só o
    resumo (e o 'Por lente', no modo record). Nunca derruba a receita.
    """
    if not isinstance(fields, dict):
        return []
    pl = fields.get("phase_level")
    if isinstance(pl, str):
        pl = [pl]
    if not isinstance(pl, list):
        return []
    return [str(x).strip() for x in pl if str(x).strip()]


def _field_notes(fields: object) -> dict[str, str]:
    """`fields.notes` da fase: campo -> definição de uma frase. Forma estranha
    vira vazio (o contrato volta ao placeholder, nunca quebra a receita)."""
    if not isinstance(fields, dict):
        return {}
    notas = fields.get("notes")
    if not isinstance(notas, dict):
        return {}
    return {str(k): str(v).strip() for k, v in notas.items() if str(v).strip()}


@lru_cache(maxsize=64)
def load_primitive(slug: str) -> Primitive:
    """A primitiva da fase. Fail-soft: ausente/malformada vira Primitive vazia —
    o spawn perde o filtro de modo e o contrato de saída, nunca a sessão."""
    path = os.path.join(config.CREW_SKILL_DIR, "engine", "session-primitives", f"{slug}.md")
    try:
        with open(path, encoding="utf-8") as f:
            meta, _ = _split_frontmatter(f.read())
    except OSError:
        return Primitive(slug=slug)
    record = meta.get("record") or {}
    if not isinstance(record, dict):
        record = {}
    try:
        budget = int(record.get("budget_per_unit") or 0)
    except (TypeError, ValueError):
        budget = 0
    inv = record.get("invariants")
    return Primitive(
        slug=slug,
        mode=str(meta.get("mode") or ""),
        record_unit=str(record.get("unit") or ""),
        budget_per_unit=budget,
        invariants=[str(x) for x in inv] if isinstance(inv, list) else [],
    )


def load_recipe(slug: str) -> Recipe:
    path = os.path.join(config.CREW_SKILL_DIR, "engine", "session-recipes", f"{slug}.md")
    with open(path, encoding="utf-8") as f:
        meta, _ = _split_frontmatter(f.read())

    roles = [
        RecipeRole(id=r["id"], archetype=r.get("archetype", ""), hint=r.get("hint", ""))
        for r in meta.get("roles", [])
    ]

    phases: list[RecipePhase] = []
    for p in meta.get("phases", []):
        participants = p.get("participants", [])
        if isinstance(participants, str):
            participants = [participants]
        tasks = p.get("tasks") or {}
        phases.append(
            RecipePhase(
                id=str(p["id"]),
                name=p.get("name", ""),
                primitive=p.get("primitive", ""),
                participants=[str(x) for x in participants],
                tasks={str(k): str(v) for k, v in tasks.items()},
                rounds=[str(x) for x in (p.get("rounds") or [])],
                artifact=(str(p["artifact"]) if p.get("artifact") is not None else None),
                variant=p.get("variant"),
                gate=(str(p["gate"]) if p.get("gate") is not None else None),
                per_unit=_per_unit(p.get("fields")),
                field_notes=_field_notes(p.get("fields")),
                phase_level=_phase_level(p.get("fields")),
                example=_example(p.get("fields")),
                inject_dossier=_inject(p.get("inject"), "dossier"),
                inject_methods=_inject(p.get("inject"), "methods"),
                inject_record=_inject_record(p.get("inject")),
                inject_direct=_inject_direct(p.get("inject")),
                inject_prior=_inject_prior(p.get("inject")),
                inject_lens=_inject_lens(p.get("inject")),
                budget_words=(
                    int(p["budget"]) if isinstance(p.get("budget"), int) else None
                ),
                consolidate=_consolidate(p.get("consolidate")),
                units=_units(p.get("units")),
                unit_label=_unit_label(p.get("unit")),
                units_from=str(p.get("units_from") or "").strip().lower(),
            )
        )

    return Recipe(
        name=meta.get("name", slug),
        backbone=meta.get("backbone", ""),
        roles=roles,
        phases=phases,
        readout_template=meta.get("readout-template"),
    )


def load_agent(slug: str) -> Agent:
    # Layout flat do crew_v1.3: library/agents/{slug}.md (antes era {slug}/agent.md).
    path = os.path.join(config.CREW_SKILL_DIR, "library", "agents", f"{slug}.md")
    with open(path, encoding="utf-8") as f:
        meta, body = _split_frontmatter(f.read())
    return Agent(
        slug=slug,
        name=_first_heading(body) or meta.get("name", slug),
        archetype=meta.get("archetype", "expert"),
        description=meta.get("description", ""),
        persona=body.strip(),
    )


def _squad_path(slug: str) -> str:
    """Resolve o caminho do manifesto do time, aceitando dois layouts:

    - aninhado (kit de handoff): SQUADS_DIR/<slug>/manifest.yaml — o time é
      autocontido e o binding papel→agente viaja junto do team.md na pasta do
      designer;
    - flat (produção): SQUADS_DIR/<slug>.yaml — o layout histórico (ex-data/squads, hoje crew_data/squads).

    O aninhado tem precedência quando existe; senão cai no flat. Retrocompatível:
    o crew_data/squads/ atual (só arquivos flat) segue funcionando sem mudança."""
    nested = os.path.join(config.SQUADS_DIR, slug, "manifest.yaml")
    if os.path.exists(nested):
        return nested
    return os.path.join(config.SQUADS_DIR, f"{slug}.yaml")


def load_squad(slug: str) -> Squad:
    path = _squad_path(slug)
    with open(path, encoding="utf-8") as f:
        data = yaml.safe_load(f) or {}
    members = [
        SquadMemberBinding(role=m["role"], agent=m["agent"], dossier=m.get("dossier"))
        for m in data.get("members", [])
    ]
    orchestrator = data.get("orchestrator") or {}
    qg = data.get("quality_gate")
    quality_gate = QualityGate(**qg) if isinstance(qg, dict) else None
    posture = data.get("posture") or []
    if isinstance(posture, str):
        posture = [posture]
    return Squad(
        name=data["name"],
        recipe=data["recipe"],
        description=data.get("description", ""),
        language=data.get("language", "pt-BR"),
        orchestrator_title=orchestrator.get("title", "Facilitador"),
        members=members,
        synthesizer=data.get("synthesizer"),
        quality_gate=quality_gate,
        context=str(data.get("context") or "").strip(),
        posture=[str(p).strip() for p in posture if str(p).strip()],
    )


def _cap_dossier(text: str, max_chars: int) -> str:
    text = text or ""
    if len(text) <= max_chars:
        return text
    return text[:max_chars].rstrip() + "\n[…]"


def load_dossier(slug: str) -> str:
    """Concatena as slices de um dossiê (library/knowledge/dossiers/{slug}/*.md),
    INDEX.md primeiro, cada arquivo e o total capados (config.DOSSIER_*). Âncora
    factual injetada no spawn do agente dono (grounding-protocol). Fail-soft:
    pasta ausente ou vazia devolve "" (o spawn segue sem dossiê, declarando
    premissas como antes)."""
    base = os.path.join(config.CREW_SKILL_DIR, "library", "knowledge", "dossiers", slug)
    if not os.path.isdir(base):
        return ""
    names = sorted(f for f in os.listdir(base) if f.endswith(".md"))
    names.sort(key=lambda f: (f != "INDEX.md",))  # INDEX primeiro (mapa das slices)
    parts: list[str] = []
    for fn in names:
        try:
            with open(os.path.join(base, fn), encoding="utf-8") as f:
                body = f.read().strip()
        except OSError:
            continue
        if body:
            parts.append(_cap_dossier(f"### {fn}\n{body}", config.DOSSIER_FILE_MAX_CHARS))
    return _cap_dossier("\n\n".join(parts), config.DOSSIER_MAX_CHARS)


def _discover_slugs() -> list[str]:
    """Slugs de time em SQUADS_DIR, cobrindo os dois layouts (ver _squad_path):
    arquivos flat <slug>.yaml/.yml e subpastas <slug>/manifest.yaml. Ordenado e
    deduplicado (se um slug existir nos dois layouts, aparece uma vez só)."""
    slugs: list[str] = []
    seen: set[str] = set()
    for entry in sorted(os.listdir(config.SQUADS_DIR)):
        full = os.path.join(config.SQUADS_DIR, entry)
        if os.path.isdir(full):
            if not os.path.exists(os.path.join(full, "manifest.yaml")):
                continue
            slug = entry
        elif entry.endswith((".yaml", ".yml")):
            slug = entry.rsplit(".", 1)[0]
        else:
            continue
        if slug not in seen:
            seen.add(slug)
            slugs.append(slug)
    return slugs


def list_squads() -> list[dict]:
    """Catálogo: os times em SQUADS_DIR (slug, nome, receita, descrição), menos os
    ocultos (config.HIDDEN_SQUADS). Oculto sai do catálogo mas segue instalado e
    carregável — `load_squad(slug)` e uma sessão que peça o slug continuam
    funcionando, que é o que permite religar um time sem reinstalar nada."""
    out: list[dict] = []
    if not os.path.isdir(config.SQUADS_DIR):
        return out
    hidden = set(config.HIDDEN_SQUADS)
    for slug in _discover_slugs():
        if slug in hidden:
            continue
        try:
            t = load_squad(slug)
        except Exception:  # manifesto inválido não derruba o catálogo
            continue
        out.append(
            {"slug": slug, "name": t.name, "recipe": t.recipe, "description": t.description}
        )
    return out
