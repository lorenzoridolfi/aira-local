"""Escopo de custo no quality gate: o juiz, a releitura e o grounding.

⚠ POR QUE ESTE ARQUIVO EXISTE. A verificação é o bloco que a telemetria aponta como ~47%
do tempo da sessão, e é o que tem MAIS chamadas de LLM escondidas atrás de uma única
função: `samples` amostras do juiz, mais até uma releitura, mais uma conferência de
lastro cujo corpus são os artefatos INTEIROS da sessão (~24k tokens). São três custos de
ordem diferente saindo de `verify_deliverable`, e nenhum deles aparece no valor de
retorno.

Dois erros deste arquivo são silenciosos e caros:

· **A releitura somada à primeira tentativa.** O orçamento de releitura (um por
  verificação) existe porque essa chamada extra tem preço. Se o evento não a separa, o
  preço não aparece — e a decisão de manter o orçamento fica sem número que a sustente.
· **O grounding com a operação do juiz.** As duas chamadas custam ordens diferentes, e
  agregá-las na mesma `operation` faria o custo do gate parecer uniforme quando não é.

O terceiro grupo defende o contrato mais importante do arquivo original: `verify_deliverable`
**nunca levanta**. Publicar custo não pode ser a primeira coisa a violar isso.
"""

from __future__ import annotations

import json

import pytest

from llm import provider as provider_module
from llm.usage import OP_SPAWN, UsageIdentity
from v2.engine import verification as verification_module
from v2.engine.verification import ground_claims, verify_deliverable

_TENANT = "3f1b6c2a-0000-4000-8000-000000000001"
_SESSAO = "sess-gate"

_VEREDITO = {
    "veredito": "aprovado",
    "dimensoes": [{"nome": "clareza", "status": "atende", "comentario": "ok"}],
    "itens": [],
}
_LASTRO = {"claims": [{"claim": "a receita cresce", "suporte": "suportada",
                       "evidencia": "trecho"}]}


def _ident() -> UsageIdentity:
    # `OP_SPAWN` de propósito: é o que o runner monta. O que se verifica abaixo é que
    # cada passo DERIVA a sua operação — passar a certa esconderia um `com_operacao`
    # esquecido.
    return UsageIdentity(tenant_id=_TENANT, correlation_id=_SESSAO, operation=OP_SPAWN)


class _UsageFalso:
    prompt_tokens = 900   # o gate manda o entregável inteiro
    completion_tokens = 60


class _JuizDuble:
    """Juiz que publica consumo como um provider de verdade.

    `respostas` é a fila de textos devolvidos, na ordem das chamadas; a última se repete.
    Isso é o que permite roteirizar "a primeira amostra sai ilegível, a releitura salva".
    """

    provider_name = "dublê"
    model = "juiz-de-teste"

    def __init__(self, *respostas: str):
        self._respostas = list(respostas) or [json.dumps(_VEREDITO)]
        self.chamadas = 0

    def complete(self, _system, _user, **_kw) -> str:
        self.chamadas += 1
        provider_module._emit_usage(
            None, _UsageFalso(),
            provider=self.provider_name, model=self.model,
            response_id=f"resp-{self.chamadas}",
        )
        i = min(self.chamadas - 1, len(self._respostas) - 1)
        return self._respostas[i]

    def supports_json_schema(self) -> bool:
        """False: mantém o caminho de PROSA, que é o que o stub e o SDK da Anthropic
        usam. O caminho estruturado tem cobertura própria e não muda a contagem."""
        return False


class _SinkFalso:
    def __init__(self):
        self.eventos: list = []

    def enqueue(self, evento) -> None:
        self.eventos.append(evento)


@pytest.fixture
def sink(monkeypatch) -> _SinkFalso:
    falso = _SinkFalso()
    monkeypatch.setattr(provider_module, "get_usage_sink", lambda: falso)
    monkeypatch.setattr(provider_module.config, "LLM_USAGE_STRICT", False)
    return falso


@pytest.fixture(autouse=True)
def _sem_efeito_colateral(monkeypatch):
    """Silencia a gravação do prompt do juiz: este arquivo mede o evento REMOTO."""
    monkeypatch.setattr(
        verification_module, "_grava_prompt_do_juiz", lambda *_a, **_kw: None
    )


def _verifica(juiz, *, samples: int = 1, usage_id=None, **kw):
    return verify_deliverable(
        provider=juiz, challenge="desafio", deliverable_text="o entregável",
        rubric_text=None, samples=samples, sessao=_SESSAO, usage_id=usage_id, **kw
    )


def _ops(sink: _SinkFalso) -> list[str]:
    return [e.operation for e in sink.eventos]


# ── O juiz: um evento por amostra ─────────────────────────────────────────────


def test_uma_amostra_gera_um_evento_de_quality_gate(sink):
    _verifica(_JuizDuble(), usage_id=_ident())

    assert _ops(sink) == ["squad_quality_gate"]


def test_tres_amostras_geram_tres_eventos(sink):
    """`samples=N` são N chamadas independentes do juiz — a dispersão entre amostras é
    justamente o que se compra pagando N vezes. Um evento só faria o gate de 3 amostras
    parecer custar o mesmo que o de 1."""
    juiz = _JuizDuble()

    _verifica(juiz, samples=3, usage_id=_ident())

    assert juiz.chamadas == 3
    assert _ops(sink) == ["squad_quality_gate"] * 3


def test_amostras_carimbam_tenant_e_sessao(sink):
    _verifica(_JuizDuble(), samples=2, usage_id=_ident())

    assert {e.tenant_id for e in sink.eventos} == {_TENANT}
    assert {e.correlation_id for e in sink.eventos} == {_SESSAO}


# ── A releitura: evento próprio ───────────────────────────────────────────────


def test_releitura_gera_evento_PROPRIO(sink):
    """⚠ O orçamento de releitura (um por verificação) existe porque a chamada extra tem
    preço. Somá-la à primeira tentativa faria esse preço desaparecer — e a decisão de
    manter o orçamento ficaria sem número que a sustentasse."""
    juiz = _JuizDuble("isto não é json", json.dumps(_VEREDITO))

    verdict = _verifica(juiz, usage_id=_ident())

    assert juiz.chamadas == 2
    assert _ops(sink) == ["squad_quality_gate"] * 2
    assert verdict.amostras_relidas == 1


def test_amostra_perdida_publica_o_que_gastou(sink):
    """A amostra que falhou em todas as tentativas gastou tokens do mesmo jeito. Não
    publicar aqui perderia o custo que NÃO virou veredito — o mais fácil de perder,
    porque não deixa rastro no resultado."""
    juiz = _JuizDuble("isto não é json")

    verdict = _verifica(juiz, usage_id=_ident())

    assert verdict.ok is False
    assert verdict.amostras_perdidas == 1
    assert _ops(sink) == ["squad_quality_gate"] * juiz.chamadas


def test_provider_que_cai_nao_publica_e_nao_levanta(sink):
    """Sem resposta não há tokens a cobrar, e o contrato "nunca levanta" fica intacto."""
    class _Morto:
        provider_name = "dublê"
        model = "m"

        def complete(self, *_a, **_kw):
            raise RuntimeError("provider fora do ar")

    verdict = _verifica(_Morto(), usage_id=_ident())

    assert verdict.ok is False
    assert sink.eventos == []


# ── O grounding: operação própria ─────────────────────────────────────────────


def test_grounding_gera_evento_com_operacao_propria(sink):
    """⚠ `squad_grounding`, não `squad_quality_gate`. O corpus do grounding são os
    artefatos INTEIROS da sessão — é a chamada de contexto mais longo do bloco. Agregá-la
    na operação do juiz faria o custo do gate parecer uniforme quando ele não é."""
    juiz = _JuizDuble(json.dumps(_VEREDITO), json.dumps(_LASTRO))

    _verifica(juiz, usage_id=_ident(),
              claims=["a receita cresce"], artifacts_text="registros das fases")

    assert _ops(sink) == ["squad_quality_gate", "squad_grounding"]


def test_ground_claims_direto_publica_com_a_operacao_de_grounding(sink):
    """A função é pública e chamada de fora do `verify_deliverable` também."""
    ground_claims(
        provider=_JuizDuble(json.dumps(_LASTRO)), claims=["a receita cresce"],
        artifacts_text="registros", sessao=_SESSAO, usage_id=_ident(),
    )

    assert _ops(sink) == ["squad_grounding"]


def test_grounding_sem_claims_nao_chama_nem_publica(sink):
    """Sem afirmações não há contra o que conferir — e conferir contra nada produziria
    "não encontrei" para toda afirmação. A guarda é anterior à medição."""
    ground_claims(
        provider=_JuizDuble(), claims=[], artifacts_text="registros",
        sessao=_SESSAO, usage_id=_ident(),
    )

    assert sink.eventos == []


def test_grounding_que_falha_nao_derruba_a_entrega(sink):
    """Fail-soft: grounding indisponível devolve [] e a entrega segue."""
    juiz = _JuizDuble(json.dumps(_VEREDITO), "isto não é json")

    verdict = _verifica(juiz, usage_id=_ident(),
                        claims=["a receita cresce"], artifacts_text="registros")

    assert verdict.claims == []
    # As duas chamadas aconteceram e as duas foram cobradas.
    assert _ops(sink) == ["squad_quality_gate", "squad_grounding"]


# ── Sem identidade: o comportamento de hoje, intacto ──────────────────────────


def test_sem_usage_id_nao_publica_nada(sink):
    """RN-011 — o default. É o que mantém intactos os testes unitários de verificação e
    qualquer chamador que ainda não propague a identidade."""
    verdict = _verifica(
        _JuizDuble(json.dumps(_VEREDITO), json.dumps(_LASTRO)),
        samples=2, claims=["a receita cresce"], artifacts_text="registros",
    )

    assert verdict.ok is True
    assert sink.eventos == []


def test_publicar_nao_muda_o_veredito(sink):
    """A troca desta feature, do lado do gate: medir custo não pode alterar o julgamento.
    O mesmo juiz, com e sem coleta, produz o mesmo veredito derivado."""
    com = _verifica(_JuizDuble(), usage_id=_ident())
    sem = _verifica(_JuizDuble())

    assert com.veredito == sem.veredito
    assert com.ok == sem.ok is True
    assert len(sink.eventos) == 1  # só a execução com identidade cobrou


def test_contrato_nunca_levanta_sobrevive_a_um_sink_que_explode(sink, monkeypatch):
    """⚠ O contrato mais forte deste módulo. Um sink que levanta no `enqueue` — fila
    corrompida, bug de serialização — não pode transformar uma verificação bem-sucedida
    em exceção. A blindagem é do `_publica_usage`, e este caso a exercita pelo caminho
    real do gate."""
    def _explode(_evento):
        raise RuntimeError("fila corrompida")

    monkeypatch.setattr(sink, "enqueue", _explode)

    verdict = _verifica(_JuizDuble(), usage_id=_ident())

    assert verdict.ok is True
    assert verdict.veredito != ""
