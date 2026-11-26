"""Triage suggestion: the squads of the catalog that best fit a challenge (spec TSG-01..07).

Port of ``apps/api-ai-squad/src/routes/triage.py`` (copied, never imported). The model CHOOSES
among the squads it received; it never invents one. Three parts, in the order the use case
uses them:

1. :data:`SYSTEM_PROMPT` + :func:`user_prompt` — the request, with the original's rules. The
   catalog lines are ``id | nome | missão``: ``ai_crew`` has no keywords, and members, skills
   and dossiers would only grow the context without changing the fit.
2. :data:`CHOICES_SCHEMA` + :func:`parse_choices` — the JSON the model returns (strict schema
   for the provider; tolerant reading here).
3. :func:`validate_choices` — the choices checked against the candidates: an unknown or
   repeated id is dropped, the list is cut at ``limit``, and ``name``/``engine_slug`` come from
   the CATALOG. Only ``rationale`` is the model's text.
"""

from collections.abc import Sequence
from dataclasses import dataclass

from app.modules.orchestration.domain.json_types import JsonObject, JsonValue

#: Bounds of ``limit``: they govern the SIZE of the list, never WHICH squad runs.
MIN_LIMIT = 1
MAX_LIMIT = 5
DEFAULT_LIMIT = 3

EMPTY_CHALLENGE = "challenge vazio"
LIMIT_OUT_OF_RANGE = f"limit deve estar entre {MIN_LIMIT} e {MAX_LIMIT}"


@dataclass(frozen=True, slots=True)
class TriageCandidate:
    """A runnable squad as the triage sees it: its slug and its published version's texts."""

    slug: str
    name: str
    mission: str = ""


@dataclass(frozen=True, slots=True)
class SquadSuggestion:
    """A suggested squad. ``squad_id``/``engine_slug``/``name`` come from the catalog (in the
    v4 a squad runs by its slug, so both ids are the slug); ``rationale`` is the model's."""

    squad_id: str
    engine_slug: str
    name: str
    rationale: str


# ── The request ──────────────────────────────────────────────────────────────

SYSTEM_PROMPT = (
    "Você é o orquestrador de triagem do Aira Squad. Recebe um desafio de negócio e "
    "escolhe, entre os times disponíveis, os mais aderentes.\n"
    "Regras:\n"
    "- Escolha APENAS entre os ids listados na mensagem do usuário. Nunca invente um id.\n"
    "- Ordene do mais aderente para o menos aderente.\n"
    "- Não repita o mesmo id.\n"
    "- Se poucos times servirem, devolva poucos. Não complete a lista para atingir o "
    "limite pedido.\n"
    "- Escreva a justificativa em português do Brasil, uma frase, sem CAPSLOCK, "
    "explicando o que naquele time atende ao desafio."
)

#: Header of the catalog block; the deterministic fake gateway reads the lines below it.
CANDIDATES_HEADER = "Times disponíveis (id | nome | missão):"


def _flat(text: str) -> str:
    """One line: a mission with line breaks would split a catalog entry in two."""
    return " ".join(text.split())


def user_prompt(challenge: str, candidates: Sequence[TriageCandidate], limit: int) -> str:
    lines = "\n".join(f"{c.slug} | {_flat(c.name)} | {_flat(c.mission)}" for c in candidates)
    return (
        f"Desafio:\n{challenge}\n\n{CANDIDATES_HEADER}\n{lines}\n\nDevolva no máximo {limit} times."
    )


# ── The model's answer ───────────────────────────────────────────────────────

CHOICES_SCHEMA_NAME = "triage_suggestion"

#: Strict JSON Schema (every property required, ``additionalProperties: false``) — the shape
#: of ``_LlmChoices`` of the original.
CHOICES_SCHEMA: JsonObject = {
    "type": "object",
    "properties": {
        "choices": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "squad_id": {"type": "string"},
                    "rationale": {"type": "string"},
                },
                "required": ["squad_id", "rationale"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["choices"],
    "additionalProperties": False,
}


@dataclass(frozen=True, slots=True)
class Choice:
    squad_id: str
    rationale: str = ""


def _text(value: JsonValue) -> str:
    return value if isinstance(value, str) else ""


def parse_choices(output: JsonObject | None) -> tuple[Choice, ...]:
    """The model's JSON, read tolerantly: a missing or mistyped field is its default, and an
    item that is not an object is skipped. The CONTENT is checked in :func:`validate_choices`."""
    items = (output or {}).get("choices")
    if not isinstance(items, list):
        return ()
    return tuple(
        Choice(squad_id=_text(item.get("squad_id")), rationale=_text(item.get("rationale")))
        for item in items
        if isinstance(item, dict)
    )


# ── The valid choice ─────────────────────────────────────────────────────────


def validate_choices(
    choices: Sequence[Choice], candidates: Sequence[TriageCandidate], limit: int
) -> tuple[tuple[SquadSuggestion, ...], tuple[str, ...]]:
    """The choices checked against the candidates, in the model's order (the order IS the
    ranking): unknown ids are dropped (and returned, for the log), a repeated id keeps its
    first position, and the list stops at ``limit``."""
    by_slug = {c.slug: c for c in candidates}
    seen: set[str] = set()
    unknown: list[str] = []
    suggestions: list[SquadSuggestion] = []
    for choice in choices:
        slug = choice.squad_id.strip()
        candidate = by_slug.get(slug)
        if candidate is None:
            unknown.append(slug)
            continue
        if slug in seen:
            continue
        seen.add(slug)
        suggestions.append(
            SquadSuggestion(
                squad_id=candidate.slug,
                engine_slug=candidate.slug,
                name=candidate.name,
                rationale=choice.rationale.strip(),
            )
        )
        if len(suggestions) == limit:
            break
    return tuple(suggestions), tuple(unknown)
