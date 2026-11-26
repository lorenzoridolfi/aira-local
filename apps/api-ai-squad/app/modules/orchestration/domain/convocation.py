"""The phase convocation of the ``graph`` engine: WHO of the phase's seats works on it (spec
``api-ai-squad-v4-convocacao-da-fase``, CONV-01..05; methods left to the lens by
``api-ai-squad-v4-metodos-escolha-da-lente``, MET-01..07).

The vault's "Convocar" step of the orchestrator cycle: the orchestrator chooses among
legitimate moves, the code guarantees them. Three parts, in the order the service uses them:

1. :class:`Candidate` — a seat the phase may convene (``PhaseSpec.members``) with its
   repertoire (``expert_method``), as the orchestrator sees it: a profile to choose by. The
   lens, not the orchestrator, picks the method it opens.
2. :data:`CONVENE_SCHEMA` — the strict JSON the model returns.
3. :func:`validate_convocation` — the answer checked against the candidates: only candidate
   seats are convened; what is dropped is recorded in ``discards``. No valid seat at all is a
   :class:`ConvocationError` (the service retries, then falls back to
   :meth:`Convocation.everyone`).

⚠ ``rationale`` and the dismissal reasons may echo the strategic context the orchestrator
sees: they stay in the step artifact and never reach a lens nor the event stream
(:meth:`Convocation.public_json`).
"""

from collections.abc import Sequence
from dataclasses import dataclass

from app.modules.orchestration.domain.json_types import JsonObject, JsonValue
from app.shared.domain.errors import ValidationError

#: Version of the artifact content written by :meth:`Convocation.to_json`. Format 1 also
#: stored ``methods`` per seat; :meth:`Convocation.from_json` reads it and drops them (MET-05).
CONVOCATION_FORMAT_VERSION = 2
CONVOCATION_KIND = "convocation"

# ``Convocation.reason`` values.
REASON_DISABLED = "disabled"
REASON_LEGACY_RUN = "legacy_run"
REASON_ATTEMPTS_EXHAUSTED = "attempts_exhausted"
REASON_INVALID_OUTPUT = "invalid_output"
REASON_LLM_ERROR = "llm_error"


class ConvocationError(ValidationError):
    """The model's answer convenes no valid seat."""


# ── The candidates ───────────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class CandidateMethod:
    """A method of the seat's repertoire (``expert_method`` + ``method_version``)."""

    slug: str
    purpose: str = ""
    modes: tuple[str, ...] = ()
    description: str = ""


@dataclass(frozen=True, slots=True)
class Candidate:
    """A seat of the phase, as the orchestrator sees it when convening.

    :attr:`key` is the key of the choice: the seat key ``'<role_id>/<expert_key>'`` of the
    engine (``seat_key``). A role may seat several agents (``squad_role.max_count``), so the
    ``role_id`` alone is not unique; the agent is (``squad_expert`` PK). ``methods`` keeps the
    agent's ``ordinal`` order. ``role_task`` is the seat's authored task in the phase
    (``PhaseSpec.task_for``), when there is one.
    """

    role_id: str
    expert_key: str
    name: str
    archetype: str = ""
    description: str = ""
    role_task: str = ""
    methods: tuple[CandidateMethod, ...] = ()

    def __post_init__(self) -> None:
        if not self.role_id.strip() or not self.expert_key.strip():
            raise ValidationError("candidate role_id and expert_key must not be blank")

    @property
    def key(self) -> str:
        return f"{self.role_id}/{self.expert_key}"


# ── The answer ───────────────────────────────────────────────────────────────

CONVENE_SCHEMA_NAME = "phase_convocation"

#: Strict JSON Schema (every property required, ``additionalProperties: false``).
CONVENE_SCHEMA: JsonObject = {
    "type": "object",
    "properties": {
        "convocados": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"assento": {"type": "string"}},
                "required": ["assento"],
                "additionalProperties": False,
            },
        },
        "dispensados": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "assento": {"type": "string"},
                    "motivo": {"type": "string"},
                },
                "required": ["assento", "motivo"],
                "additionalProperties": False,
            },
        },
        "justificativa": {"type": "string"},
    },
    "required": ["convocados", "dispensados", "justificativa"],
    "additionalProperties": False,
}


@dataclass(frozen=True, slots=True)
class ConvenedSeat:
    key: str


@dataclass(frozen=True, slots=True)
class DismissedSeat:
    key: str
    reason: str = ""


@dataclass(frozen=True, slots=True)
class Convocation:
    """The convened seats of a phase, in the plan's seat order.

    ``degraded`` marks the fallback (every candidate): the lenses then run exactly as without
    the feature, and ``reason`` says why.
    """

    convened: tuple[ConvenedSeat, ...]
    dismissed: tuple[DismissedSeat, ...] = ()
    rationale: str = ""
    degraded: bool = False
    reason: str | None = None
    discards: tuple[str, ...] = ()

    def convened_keys(self) -> frozenset[str]:
        return frozenset(seat.key for seat in self.convened)

    @classmethod
    def everyone(
        cls, candidates: Sequence[Candidate], reason: str, *, discards: Sequence[str] = ()
    ) -> "Convocation":
        """The fallback: every candidate convened (CONV-13)."""
        return cls(
            convened=tuple(ConvenedSeat(c.key) for c in candidates),
            degraded=True,
            reason=reason,
            discards=tuple(discards),
        )

    def summary(self) -> str:
        seats = ", ".join(seat.key for seat in self.convened) or "-"
        return f"convocados: {seats}" + (f" (degradada: {self.reason})" if self.degraded else "")

    def to_json(self) -> JsonObject:
        return {
            "kind": CONVOCATION_KIND,
            "version": CONVOCATION_FORMAT_VERSION,
            "convened": [{"key": seat.key} for seat in self.convened],
            "dismissed": [{"key": d.key, "reason": d.reason} for d in self.dismissed],
            "rationale": self.rationale,
            "degraded": self.degraded,
            "reason": self.reason,
            "discards": list(self.discards),
        }

    def public_json(self) -> JsonObject:
        """What may leave the step artifact (the ``decision.made`` event, the session detail):
        no ``rationale`` and no dismissal reason, which may echo the strategic context."""
        return {
            "convened": [{"key": seat.key} for seat in self.convened],
            "dismissed": [d.key for d in self.dismissed],
            "degraded": self.degraded,
            "reason": self.reason,
        }

    @classmethod
    def from_json(cls, data: JsonObject) -> "Convocation":
        """Formats 1 and 2; the ``methods`` per seat of format 1 are dropped (MET-05)."""
        if data.get("kind") != CONVOCATION_KIND:
            raise ValidationError("artifact is not a convocation")
        convened = []
        for item in _objects(data.get("convened")):
            key = _text(item.get("key"))
            if not key:
                raise ValidationError("convened seat without key")
            convened.append(ConvenedSeat(key))
        reason = data.get("reason")
        return cls(
            convened=tuple(convened),
            dismissed=tuple(
                DismissedSeat(_text(d.get("key")), _text(d.get("reason")))
                for d in _objects(data.get("dismissed"))
            ),
            rationale=_text(data.get("rationale")),
            degraded=data.get("degraded") is True,
            reason=reason if isinstance(reason, str) else None,
            discards=tuple(d for d in _list(data.get("discards")) if isinstance(d, str)),
        )


# ── The validation ───────────────────────────────────────────────────────────


def validate_convocation(
    output: JsonObject | None,
    candidates: Sequence[Candidate],
    *,
    always: frozenset[str] = frozenset(),
) -> Convocation:
    """The model's JSON, read tolerantly and checked against ``candidates``.

    - an unknown seat key or a repeated one: dropped (the first one wins), recorded;
    - any other key of a convened item (a ``metodos`` the model still sends): ignored, not
      recorded (MET-02);
    - a seat both convened and dismissed: convened;
    - a candidate the model did not mention: dismissed, without reason;
    - convened seats follow the candidates' order (plan seat order), never the answer's;
    - a seat key in ``always`` is convened even when the answer leaves it out (CONV-04: the only
      candidate of a phase is not the model's choice).

    Raises :class:`ConvocationError` when no candidate is convened.
    """
    if not candidates:
        raise ValidationError("a convocation needs at least one candidate")
    by_key = {c.key: c for c in candidates}
    discards: list[str] = []
    chosen: set[str] = set()
    for item in _objects((output or {}).get("convocados")):
        key = _text(item.get("assento"))
        if key not in by_key:
            discards.append(f"assento desconhecido: {key or '(vazio)'}")
        elif key in chosen:
            discards.append(f"assento repetido: {key}")
        else:
            chosen.add(key)
    chosen.update(key for key in always if key in by_key)
    if not chosen:
        raise ConvocationError("nenhum assento válido foi convocado")

    reasons: dict[str, str] = {}
    for item in _objects((output or {}).get("dispensados")):
        key = _text(item.get("assento"))
        if key in by_key and key not in chosen and key not in reasons:
            reasons[key] = _text(item.get("motivo"))

    convened = tuple(ConvenedSeat(c.key) for c in candidates if c.key in chosen)
    dismissed = tuple(
        DismissedSeat(c.key, reasons.get(c.key, "")) for c in candidates if c.key not in chosen
    )
    return Convocation(
        convened=convened,
        dismissed=dismissed,
        rationale=_text((output or {}).get("justificativa")),
        discards=tuple(discards),
    )


def _text(value: JsonValue | None) -> str:
    return value.strip() if isinstance(value, str) else ""


def _list(value: JsonValue | None) -> list[JsonValue]:
    return value if isinstance(value, list) else []


def _objects(value: JsonValue | None) -> list[dict[str, JsonValue]]:
    return [item for item in _list(value) if isinstance(item, dict)]
