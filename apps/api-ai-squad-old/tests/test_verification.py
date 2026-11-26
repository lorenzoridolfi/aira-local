"""Testes da verificação independente do entregável (quality-gate), offline.

O verificador chega com contexto fresco, aplica a rubrica dimensão a dimensão e
devolve um veredito estruturado (pass | pass-com-ressalvas | fail). Tudo parseado
de JSON tolerante; falha de provider/parse é fail-soft (ok=False), nunca quebra.
"""

import json

from engine.models import Verdict
from engine.verification import CANONICAL_DIMENSIONS, verify_deliverable
from llm.provider import LLMProvider


class _Fixed(LLMProvider):
    def __init__(self, payload: str):
        self.payload = payload

    def complete(self, system, user, *, temperature=None, max_tokens=None, on_delta=None,
            on_usage=None):
        return self.payload


_PASS = json.dumps(
    {
        "veredito": "pass-com-ressalvas",
        "dimensoes": [
            {"dimensao": "Completude vs. contrato", "status": "ok", "observacao": "fases presentes"},
            {"dimensao": "Acionabilidade", "status": "ressalva", "observacao": "plano sem prazo"},
        ],
        "itens": [{"severidade": "media", "item": "definir prazo do piloto"}],
    },
    ensure_ascii=False,
)


def test_parses_structured_verdict():
    v = verify_deliverable(provider=_Fixed(_PASS), challenge="Q?", deliverable_text="readout")
    assert isinstance(v, Verdict)
    assert v.ok is True
    assert v.veredito == "pass-com-ressalvas"
    assert len(v.dimensoes) == 2
    assert v.dimensoes[0].dimensao == "Completude vs. contrato"
    assert v.dimensoes[0].status == "ok"
    assert v.itens[0].severidade == "media"
    assert v.itens[0].item == "definir prazo do piloto"


def test_tolerates_json_in_code_fence_and_prose():
    payload = "Claro, segue o veredito:\n```json\n" + _PASS + "\n```\n"
    v = verify_deliverable(provider=_Fixed(payload), challenge="Q", deliverable_text="x")
    assert v.veredito == "pass-com-ressalvas"
    assert v.ok is True


def test_fail_soft_on_unparseable_output():
    v = verify_deliverable(provider=_Fixed("isto não é json"), challenge="Q", deliverable_text="x")
    assert v.ok is False
    assert v.dimensoes == []


def test_fail_soft_on_provider_error():
    class _Boom(LLMProvider):
        def complete(self, system, user, *, temperature=None, max_tokens=None, on_delta=None,
                on_usage=None):
            raise RuntimeError("provider offline")

    v = verify_deliverable(provider=_Boom(), challenge="Q", deliverable_text="x")
    assert v.ok is False


def test_prompt_carries_deliverable_and_canonical_dimensions():
    captured: dict[str, str] = {}

    class _Cap(LLMProvider):
        def complete(self, system, user, *, temperature=None, max_tokens=None, on_delta=None,
                on_usage=None):
            captured["system"] = system
            captured["user"] = user
            return _PASS

    verify_deliverable(provider=_Cap(), challenge="Reduzir desperdício", deliverable_text="READOUT-XYZ")
    assert "READOUT-XYZ" in captured["user"]
    for d in CANONICAL_DIMENSIONS:
        assert d in captured["user"]
    # identidade de verificador independente (contexto fresco, cético)
    assert "fresco" in captured["system"].lower() or "não participou" in captured["system"].lower()


def test_rubric_text_appended_when_provided():
    captured: dict[str, str] = {}

    class _Cap(LLMProvider):
        def complete(self, system, user, *, temperature=None, max_tokens=None, on_delta=None,
                on_usage=None):
            captured["user"] = user
            return _PASS

    verify_deliverable(
        provider=_Cap(), challenge="Q", deliverable_text="x", rubric_text="RUBRICA-DOMINIO-123"
    )
    assert "RUBRICA-DOMINIO-123" in captured["user"]
