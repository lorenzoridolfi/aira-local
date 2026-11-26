"""Deterministic ``LlmGateway`` for ``LLM_PROVIDER=fake`` (local runs without cost, FONTE §14).

It reads only what the real model would read — the request messages and the response
schema — and answers so that any workflow reaches ``COMPLETED``:

- orchestrator: in each step, DELEGATE once to the first allowed method, then ADVANCE_STEP;
  a step without methods advances straight away; a phase convocation (``graph`` engine,
  ``phase_convocation`` schema) convenes every listed seat (seats only, no method);
- participant: a minimal instance of the method's output schema, never calling tools;
- gate question (``pergunta_do_gate``, a phase that pauses): a two-option question, go on or
  adjust;
- authoring (the Studio's cast suggestion, AD-22): the n-th agent of the library sits in the
  n-th role; a role left without an agent is declared a gap;
- triage (the squad suggestion, TSG-01): the first ``limit`` squads of the listed catalog, in
  its order;
- any free-text call (no ``response_format``, the ``graph`` engine's markdown phases): a short
  markdown that starts with ``## Resumo`` and names the call role, never calling tools;
- synthesis (the deliverable's fragments, wave 2): the JSON of the ``<schema>`` block the
  prompt carries (the example itself, so the deliverable renders), or ``{}`` without one;
- judge: a passing verdict, every dimension ``ok`` (the enum of the strict schema, or the
  ``- <dimension>`` lines of the text prompt); for the grounding check, every claim
  ``suportada``;
- chat: a short answer;
- chat intent (``chat_intent``, the destination of a message while the session runs): a message
  that ends with ``?`` is a ``pergunta``; any other is ``contexto_novo`` with no phase named and
  the message itself as the summary.

It is stateless (decides from the rendered history), so it also survives worker recovery.
This is not the scripted ``FakeLlmGateway`` of the tests: that one replays per-test answers.
"""

import json
import re
from collections.abc import Callable
from decimal import Decimal

from app.modules.orchestration.application.engine.chat.intent import CHAT_INTENT_SCHEMA_NAME
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmRequest,
    LlmResult,
    MessageRole,
)
from app.modules.orchestration.domain.convocation import CONVENE_SCHEMA_NAME
from app.modules.orchestration.domain.gate_question import GATE_QUESTION_SCHEMA_NAME
from app.modules.orchestration.domain.json_types import JsonObject, JsonValue
from app.modules.orchestration.domain.run import Usage
from app.modules.orchestration.domain.triage_suggestion import CANDIDATES_HEADER

FAKE_DEPLOYMENT = "fake"

# The header is "## Etapa atual: <name> [<key>] (n de m)"; the history refers to the key.
_STEP_RE = re.compile(r"^## Etapa atual: .*?\[([^\]]+)\]", re.MULTILINE)
_CATALOG_RE = re.compile(
    r"^## Catálogo de métodos permitidos nesta etapa\n(.*?)(?:\n\n|\Z)", re.MULTILINE | re.DOTALL
)
_METHOD_REF_RE = re.compile(r"^- ([^\s:]+)\.([^\s:.]+):", re.MULTILINE)
_REMAINING_RE = re.compile(r"Delegações restantes nesta etapa: (\d+)")
_CHUNK_ID_RE = re.compile(r'<trecho id="([^"]+)"')
# The cast request lists "- <role_id> [<archetype>]: …" under "## Papéis" and
# "- <slug> — <name> […]" under "## Acervo".
_SEATS_RE = re.compile(r"^## Assentos vagos.*?\n(.*?)\n\n", re.MULTILINE | re.DOTALL)
_LIBRARY_RE = re.compile(r"^## Acervo de agentes.*?\n(.*?)\n\n", re.MULTILINE | re.DOTALL)
_SEAT_LINE_RE = re.compile(r"^- assento (\d+) \[", re.MULTILINE)
_AGENT_LINE_RE = re.compile(r"^- (\S+) — ", re.MULTILINE)
# The triage request lists "<slug> | <name> | <mission>" under the candidates header and ends
# with "Devolva no máximo <n> times.".
_TRIAGE_RE = re.compile(
    rf"^{re.escape(CANDIDATES_HEADER)}\n(.*?)(?:\n\n|\Z)", re.MULTILINE | re.DOTALL
)
_TRIAGE_LIMIT_RE = re.compile(r"no máximo (\d+) times")
# Deliverable (wave 2): the fragment's example in the section prompt, the judge's dimension list
# (text path) and the grounding claims ("1. <claim>").
_SCHEMA_BLOCK_RE = re.compile(r"<schema>\n(.*)\n</schema>", re.DOTALL)
_DIMENSIONS_RE = re.compile(r"se faltar base\):\n(.*?)\n\n", re.DOTALL)
_DIMENSION_LINE_RE = re.compile(r"^- (.+)$", re.MULTILINE)
_CLAIMS_RE = re.compile(r"^Afirmações-chave do entregável:\n(.*?)\n\n", re.MULTILINE | re.DOTALL)
_CLAIM_LINE_RE = re.compile(r"^\d+\. (.+)$", re.MULTILINE)
# The convocation request lists "### assento: <key> · …" then the seat's "- `<slug>`" lines.
_SEAT_RE = re.compile(r"^### assento: (\S+) ·", re.MULTILINE)
# The chat intent request ends with the message between ``<<<`` and ``>>>`` lines.
_CHAT_MESSAGE_RE = re.compile(r"^<<<\n(.*)\n>>>$", re.MULTILINE | re.DOTALL)
_FAKE_NOTE = "Resposta simulada (LLM_PROVIDER=fake)."
_GATE_QUESTION: JsonObject = {
    "prompt": "Seguimos com o que esta fase produziu?",
    "multi": False,
    "options": [
        {"id": "seguir", "label": "Seguir como está", "description": "O time continua daqui."},
        {
            "id": "ajustar",
            "label": "Ajustar antes",
            "description": "O ajuste entra na próxima fase.",
        },
    ],
}


class DeterministicFakeLlmGateway:
    async def complete(self, request: LlmRequest) -> LlmResult:
        if request.response_format is None:
            return _result(request, text=self._text(request))
        if request.call_role is LlmCallRole.JUDGE:
            output = _verdict(_enum_dimensions(request.response_format.schema))
        elif request.response_format.name == CONVENE_SCHEMA_NAME:
            output = self._convene(request)
        elif request.response_format.name == GATE_QUESTION_SCHEMA_NAME:
            output = _GATE_QUESTION
        elif request.response_format.name == CHAT_INTENT_SCHEMA_NAME:
            output = self._chat_intent(request)
        elif request.call_role is LlmCallRole.ORCHESTRATOR:
            output = self._decide(request)
        elif request.call_role is LlmCallRole.AUTHORING:
            output = self._cast(request)
        elif request.call_role is LlmCallRole.TRIAGE:
            output = self._triage(request)
        else:
            output = self._answer(request)
        return _result(request, output=output)

    @classmethod
    def _text(cls, request: LlmRequest) -> str:
        user = "\n\n".join(m.content for m in request.messages if m.role is MessageRole.USER)
        match request.call_role:
            case LlmCallRole.SYNTHESIS:
                return _fragment_example(user)
            case LlmCallRole.JUDGE:
                claims = _CLAIMS_RE.search(user)
                if claims is not None:
                    return _grounding(_CLAIM_LINE_RE.findall(claims.group(1)))
                dimensions = _DIMENSIONS_RE.search(user)
                found = _DIMENSION_LINE_RE.findall(dimensions.group(1)) if dimensions else []
                return json.dumps(_verdict(found), ensure_ascii=False)
            case LlmCallRole.CHAT:
                return f"{_FAKE_NOTE} A sessão não cobre esta pergunta em detalhe."
            case _:
                return cls._markdown(request)

    @staticmethod
    def _markdown(request: LlmRequest) -> str:
        role = request.call_role.value
        return (
            "## Resumo\n\n"
            f"Resposta simulada do papel {role} (LLM_PROVIDER=fake).\n\n"
            "## Pontos principais\n\n"
            f"- Ponto simulado 1 ({role}).\n"
            f"- Ponto simulado 2 ({role}).\n"
        )

    @staticmethod
    def _convene(request: LlmRequest) -> JsonObject:
        """Every listed seat convened (the lens picks its own methods, MET-01)."""
        user = "\n\n".join(m.content for m in request.messages if m.role is MessageRole.USER)
        convened: list[JsonValue] = [
            {"assento": match.group(1)} for match in _SEAT_RE.finditer(user)
        ]
        return {"convocados": convened, "dispensados": [], "justificativa": _FAKE_NOTE}

    @staticmethod
    def _chat_intent(request: LlmRequest) -> JsonObject:
        """``?`` at the end is a question; anything else is new context for no named phase."""
        user = "\n\n".join(m.content for m in request.messages if m.role is MessageRole.USER)
        found = _CHAT_MESSAGE_RE.search(user)
        message = (found.group(1) if found else user).strip()
        question = message.endswith("?")
        return {
            "destino": "pergunta" if question else "contexto_novo",
            "fase": "",
            "resumo": message[:200],
            "motivo": "",
        }

    @staticmethod
    def _decide(request: LlmRequest) -> JsonObject:
        text = "\n\n".join(m.content for m in request.messages if m.role is MessageRole.USER)
        step_match = _STEP_RE.search(text)
        step_key = step_match.group(1) if step_match else ""
        catalog = _CATALOG_RE.search(text)
        first_ref = _METHOD_REF_RE.search(catalog.group(1)) if catalog else None
        remaining = _REMAINING_RE.search(text)
        can_delegate = remaining is None or int(remaining.group(1)) > 0
        already_delegated = bool(
            step_key and re.search(rf"etapa {re.escape(step_key)}\] \S+ DELEGATE", text)
        )
        if first_ref and can_delegate and not already_delegated:
            participant, method = first_ref.group(1), first_ref.group(2)
            return {
                "action": "DELEGATE",
                "participant_key": participant,
                "method_key": method,
                "instructions": f"Execute {method} para a etapa {step_key}.",
                "dossier_ids": [],
                "rationale": "Resposta simulada (LLM_PROVIDER=fake).",
            }
        return {
            "action": "ADVANCE_STEP",
            "participant_key": None,
            "method_key": None,
            "instructions": None,
            "dossier_ids": [],
            "rationale": "Resposta simulada (LLM_PROVIDER=fake).",
        }

    @staticmethod
    def _cast(request: LlmRequest) -> JsonObject:
        text = "\n".join(m.content for m in request.messages if m.role is MessageRole.USER)
        seats_block = _SEATS_RE.search(text)
        library_block = _LIBRARY_RE.search(text)
        seats = _SEAT_LINE_RE.findall(seats_block.group(1)) if seats_block else []
        agents = _AGENT_LINE_RE.findall(library_block.group(1)) if library_block else []
        choices: list[JsonValue] = []
        for index, seat in enumerate(seats):
            agent = agents[index] if index < len(agents) else None
            choices.append(
                {
                    "assento": int(seat),
                    "agente": agent,
                    "novo": None
                    if agent is not None
                    else {
                        "nome": f"Assento {seat}",
                        "descricao": "Lacuna simulada (LLM_PROVIDER=fake).",
                    },
                    "motivo": "Escolha simulada (LLM_PROVIDER=fake).",
                }
            )
        return {"escolhas": choices}

    @staticmethod
    def _triage(request: LlmRequest) -> JsonObject:
        text = "\n".join(m.content for m in request.messages if m.role is MessageRole.USER)
        block = _TRIAGE_RE.search(text)
        limit = _TRIAGE_LIMIT_RE.search(text)
        slugs = [
            line.split(" | ", 1)[0].strip()
            for line in (block.group(1).splitlines() if block else [])
            if line.strip()
        ]
        if limit:
            slugs = slugs[: int(limit.group(1))]
        return {
            "choices": [
                {"squad_id": slug, "rationale": "Escolha simulada (LLM_PROVIDER=fake)."}
                for slug in slugs
            ]
        }

    @staticmethod
    def _answer(request: LlmRequest) -> JsonObject:
        schema = request.response_format.schema if request.response_format else {}
        properties = schema.get("properties")
        result_schema: JsonValue = None
        if isinstance(properties, dict):
            result_schema = properties.get("result")
        result = minimal_instance(result_schema)
        text = "\n".join(m.content for m in request.messages)
        citations: list[JsonValue] = [match for match in _CHUNK_ID_RE.findall(text)[:1]]
        return {
            "result": result if isinstance(result, dict) else {},
            "summary": "Resultado simulado (LLM_PROVIDER=fake).",
            "citations": citations,
        }


def _fragment_example(prompt: str) -> str:
    """The example the section prompt carries in ``<schema>``, as the model's JSON answer."""
    match = _SCHEMA_BLOCK_RE.search(prompt)
    if match is None:
        return "{}"
    try:
        example = json.loads(match.group(1))
    except json.JSONDecodeError:
        return "{}"
    return json.dumps(example if isinstance(example, dict) else {}, ensure_ascii=False)


def _enum_dimensions(schema: JsonObject) -> list[str]:
    """The ``dimensao`` enum of the judge's strict schema (``[]`` when absent)."""
    node: JsonValue = schema
    for key in ("properties", "dimensoes", "items", "properties", "dimensao", "enum"):
        if not isinstance(node, dict):
            return []
        node = node.get(key)
    return [d for d in node if isinstance(d, str)] if isinstance(node, list) else []


def _verdict(dimensions: list[str]) -> JsonObject:
    """A passing verdict: every dimension ``ok``, nothing to fix."""
    return {
        "veredito": "pass",
        "dimensoes": [
            {"dimensao": name, "status": "ok", "observacao": _FAKE_NOTE} for name in dimensions
        ],
        "itens": [],
    }


def _grounding(claims: list[str]) -> str:
    graded: list[JsonValue] = [
        {"claim": claim, "suporte": "suportada", "fonte": ""} for claim in claims
    ]
    return json.dumps({"claims": graded}, ensure_ascii=False)


def _result(
    request: LlmRequest, *, output: JsonObject | None = None, text: str | None = None
) -> LlmResult:
    size = sum(len(message.content) for message in request.messages)
    return LlmResult(
        deployment=FAKE_DEPLOYMENT,
        usage=Usage(
            input_tokens=max(1, size // 4),
            output_tokens=10,
            cost_usd=Decimal(0),
            llm_calls=1,
        ),
        latency_ms=0,
        output=output,
        text=text,
    )


def minimal_instance(schema: JsonValue) -> JsonValue:
    """The smallest value valid against a (strict) JSON Schema subset."""
    if not isinstance(schema, dict):
        return None
    enum = schema.get("enum")
    if isinstance(enum, list) and enum:
        return enum[0]
    if "const" in schema:
        return schema["const"]
    raw_type = schema.get("type")
    types = raw_type if isinstance(raw_type, list) else [raw_type]
    kinds = [t for t in types if isinstance(t, str) and t != "null"]
    builder = _BUILDERS.get(kinds[0]) if kinds else None
    return builder(schema) if builder else None


def _minimal_object(schema: JsonObject) -> JsonValue:
    props = schema.get("properties")
    required = schema.get("required")
    result: JsonObject = {}
    if isinstance(props, dict):
        names = required if isinstance(required, list) else list(props)
        for name in names:
            if isinstance(name, str):
                result[name] = minimal_instance(props.get(name))
    return result


def _minimal_array(schema: JsonObject) -> JsonValue:
    min_items = schema.get("minItems")
    count = min_items if isinstance(min_items, int) else 0
    return [minimal_instance(schema.get("items")) for _ in range(count)]


def _minimal_string(schema: JsonObject) -> JsonValue:
    min_length = schema.get("minLength")
    base = "simulado"
    if isinstance(min_length, int) and min_length > len(base):
        base = base.ljust(min_length, "x")
    return base


def _minimal_number(schema: JsonObject) -> JsonValue:
    minimum = schema.get("minimum")
    return minimum if isinstance(minimum, (int, float)) else 0


_BUILDERS: dict[str, Callable[[JsonObject], JsonValue]] = {
    "object": _minimal_object,
    "array": _minimal_array,
    "string": _minimal_string,
    "integer": _minimal_number,
    "number": _minimal_number,
    "boolean": lambda _schema: False,
}
