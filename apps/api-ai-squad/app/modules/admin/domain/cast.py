"""The Studio's cast suggestion: WHO SITS in each vacant seat of a saved squad (SSE-05..07).

Port of ``apps/api-ai-squad/src/studio_compose.py`` (itself the cast-only part of the mock's
composition assistant). The process (seats and phases) is the client's; the model only fills
the vacant seats, choosing among agents of the library (D-9: the seat absorbed the role, so
a seat is named by its number). Three parts, in the order the use case uses
them:

1. :data:`SYSTEM_PROMPT` + :func:`user_prompt` — the request, with the original's rules and
   labels: the decision leads, the context picks the domain, only library slugs, a declared
   gap instead of a plausible seat.
2. :data:`CHOICES_SCHEMA` + :func:`parse_choices` — the JSON the model returns (strict schema
   for the provider; tolerant reading here: a missing or mistyped field is its default).
3. :func:`validate_choices` — the choices checked against seats and library. An unknown slug
   does not sit: it becomes a gap ("agente desconhecido vira lacuna").

⚠ No agent ``persona`` or ``model`` ever reaches this module: what goes into the prompt can
come back in ``motivo``, and ``motivo`` reaches the client.
"""

from collections.abc import Sequence
from dataclasses import dataclass

from app.modules.admin.domain.json_types import JsonObject, JsonValue

# ── The request ──────────────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class CastBrief:
    """Block 1 of the plan, as the saved squad keeps it."""

    name: str = ""
    decision: str = ""
    goal: str = ""
    truth: str = ""
    context: str = ""
    description: str = ""


@dataclass(frozen=True, slots=True)
class Seat:
    """A vacant seat of the process — the one to fill. ``role_id`` is its v3 role, answered
    beside the ordinal for one more version of the Studio's contract."""

    ordinal: int
    role_id: str
    archetype: str = ""
    focus: str = ""


@dataclass(frozen=True, slots=True)
class CastCandidate:
    """An agent as the suggestion sees it: only the fields that help decide (no persona, no
    model — see the module's ⚠)."""

    slug: str
    name: str
    archetype: str = ""
    description: str = ""
    tensions: tuple[str, ...] = ()


SYSTEM_PROMPT = """Você é o assistente de composição do Squad Studio da Aira. O processo do squad já está definido: você recebe os ASSENTOS VAGOS da mesa e o ACERVO de agentes, e escolhe quem ocupa cada assento para a decisão que a pessoa quer tomar.

Regras, nesta ordem:
1. Comece pela decisão. Cada assento existe para responder uma parte dela; escolha o agente que muda a decisão naquele assento, não o que só combina com o foco do assento.
2. O contexto escolhe o domínio: mercado, regulação, vocabulário, para quem a síntese é escrita. Um agente do setor errado não entra por parecer com o foco do assento.
3. Só slugs do acervo, no campo `agente`. Agente que não está no acervo não existe. Se nenhum agente do acervo cobre um assento, deixe `agente` nulo e descreva em `novo` a lente que falta (nome e descrição em uma frase): declarar a lacuna vale mais que sentar alguém parecido.
4. Use só os números de `assento` listados, um item por assento. Um agente ocupa no máximo um assento.
5. Cada escolha tem um `motivo` de uma frase, em português do Brasil, para quem vai podar a proposta: o que naquele agente atende àquele assento nesta decisão. Sem floreio, sem CAPSLOCK, sem repetir o nome da coisa.
6. Responda só com o JSON pedido, nada antes nem depois."""  # noqa: E501 — the original prompt, in seats

#: Longest catalog line fragment: the whole description would grow the prompt with the
#: library, and what decides the choice fits in its first sentence.
LINE_LIMIT = 220


def _line(text: str | None, limit: int = LINE_LIMIT) -> str:
    flat = " ".join((text or "").split())
    return flat if len(flat) <= limit else flat[: limit - 1].rstrip() + "…"


def seats_text(seats: Sequence[Seat]) -> str:
    return "\n".join(
        f"- assento {s.ordinal} [{s.archetype or '—'}]: {_line(s.focus) or '—'}" for s in seats
    )


def candidates_text(candidates: Sequence[CastCandidate]) -> str:
    return "\n".join(
        f"- {c.slug} — {c.name} [{c.archetype or '—'}]: {_line(c.description) or '—'}"
        f" · tensões: {', '.join(c.tensions) if c.tensions else '—'}"
        for c in candidates
    )


def user_prompt(
    brief: CastBrief, seats: Sequence[Seat], candidates: Sequence[CastCandidate]
) -> str:
    fields = (
        ("Squad", brief.name),
        ("Decisão que o squad ajuda a tomar", brief.decision or "(não declarada)"),
        ("Objetivo maior", brief.goal),
        ("O que precisa ser verdade ao final", brief.truth),
        ("Contexto (domínio, situação, vocabulário)", brief.context),
        ("Descrição do squad", brief.description),
    )
    answered = "\n".join(f"{label}: {value.strip()}" for label, value in fields if value.strip())
    return (
        "## O que a pessoa respondeu no bloco 1 do plano\n"
        f"{answered}\n\n"
        "## Assentos vagos (assento N [arquétipo]: o que se espera dele)\n"
        f"{seats_text(seats)}\n\n"
        "## Acervo de agentes (slug — nome [arquétipo]: descrição · tensões)\n"
        f"{candidates_text(candidates)}\n\n"
        "## Responda com o JSON das escolhas, um item por assento"
    )


# ── The model's answer ───────────────────────────────────────────────────────

CHOICES_SCHEMA_NAME = "studio_cast"

#: Strict JSON Schema (every property required, ``additionalProperties: false``, optional
#: values as a union with ``null``) — the shape of ``EscolhasModel`` of the original.
CHOICES_SCHEMA: JsonObject = {
    "type": "object",
    "properties": {
        "escolhas": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "assento": {"type": "integer"},
                    "agente": {"type": ["string", "null"]},
                    "novo": {
                        "anyOf": [
                            {
                                "type": "object",
                                "properties": {
                                    "nome": {"type": "string"},
                                    "descricao": {"type": "string"},
                                },
                                "required": ["nome", "descricao"],
                                "additionalProperties": False,
                            },
                            {"type": "null"},
                        ]
                    },
                    "motivo": {"type": "string"},
                },
                "required": ["assento", "agente", "novo", "motivo"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["escolhas"],
    "additionalProperties": False,
}


@dataclass(frozen=True, slots=True)
class NewAgent:
    name: str = ""
    description: str = ""


@dataclass(frozen=True, slots=True)
class Choice:
    seat: int | None
    agent: str | None = None
    new: NewAgent | None = None
    reason: str = ""


def _text(value: JsonValue) -> str:
    return value if isinstance(value, str) else ""


def parse_choices(output: JsonObject | None) -> tuple[Choice, ...]:
    """The model's JSON, read tolerantly: a missing or mistyped field is its default, and an
    item that is not an object is skipped. What gets checked is the CONTENT, in
    :func:`validate_choices`."""
    items = (output or {}).get("escolhas")
    if not isinstance(items, list):
        return ()
    choices: list[Choice] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        agent = item.get("agente")
        new = item.get("novo")
        seat = item.get("assento")
        choices.append(
            Choice(
                seat=seat if isinstance(seat, int) and not isinstance(seat, bool) else None,
                agent=agent if isinstance(agent, str) else None,
                new=(
                    NewAgent(name=_text(new.get("nome")), description=_text(new.get("descricao")))
                    if isinstance(new, dict)
                    else None
                ),
                reason=_text(item.get("motivo")),
            )
        )
    return tuple(choices)


# ── The valid choice ─────────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class CastSuggestion:
    """A proposed seat; ``agent`` is the library's object, never the model's text."""

    seat: Seat
    agent: CastCandidate
    reason: str


@dataclass(frozen=True, slots=True)
class CastGap:
    """A seat no library agent covers, with the lens that is missing."""

    seat: Seat
    name: str
    description: str
    reason: str


def validate_choices(
    choices: Sequence[Choice],
    seats: Sequence[Seat],
    candidates: Sequence[CastCandidate],
    brief: CastBrief,
) -> tuple[tuple[CastSuggestion, ...], tuple[CastGap, ...]]:
    """The choices checked against the process and the library.

    - a seat that is not vacant, or already handled: dropped (the first one wins);
    - a library agent still free: sits — the LIBRARY's object goes on, so the answer's
      ``slug``/``name`` come from there;
    - a null, unknown or already seated agent: the seat becomes a GAP;
    - a seat the model did not mention: in neither list (no gap was declared, and the
      author already sees the empty seat).
    """
    by_slug = {c.slug: c for c in candidates}
    by_ordinal = {s.ordinal: s for s in seats}
    handled: set[int] = set()
    seated: set[str] = set()
    suggestions: list[CastSuggestion] = []
    gaps: list[CastGap] = []

    for choice in choices:
        seat = by_ordinal.get(choice.seat) if choice.seat is not None else None
        if seat is None or seat.ordinal in handled:
            continue
        handled.add(seat.ordinal)
        reason = choice.reason.strip()

        agent = by_slug.get((choice.agent or "").strip())
        if agent is not None and agent.slug not in seated:
            seated.add(agent.slug)
            suggestions.append(CastSuggestion(seat, agent, reason))
            continue

        new = choice.new or NewAgent()
        gaps.append(
            CastGap(
                seat=seat,
                name=new.name.strip() or seat.focus.strip() or f"Assento {seat.ordinal}",
                description=new.description.strip()
                or f"Proposto para: {brief.decision or f'assento {seat.ordinal}'}",
                reason=reason,
            )
        )
    return tuple(suggestions), tuple(gaps)
