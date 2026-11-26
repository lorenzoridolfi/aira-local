"""Unit dos contadores de perda do `ApiAppUsageClient`.

Por que existe: a publicação de consumo é fail-open por desenho — medir custo não
pode derrubar uma geração já paga. O preço disso é que TODA falha é invisível ao
usuário. Estes testes garantem que ela não seja invisível ao operador: cada uma das
saídas que descarta evento incrementa um contador com motivo próprio.

Sem rede: o `httpx.AsyncClient` é substituído por um dublê que devolve a resposta (ou
levanta a exceção) combinada em cada caso.
"""

from datetime import datetime, timezone

import httpx
import pytest

from personas_sinteticas_quali.adapters.usage.api_app_usage_client import (
    FALHAS_PARA_ABRIR,
    ApiAppUsageClient,
)
from personas_sinteticas_quali.ports import LLMCallContext, LLMUsage
from personas_sinteticas_quali.ports.llm import (
    MOTIVO_CIRCUITO_ABERTO,
    MOTIVO_CONTEXTO_AUSENTE,
    MOTIVO_ERRO_5XX,
    MOTIVO_ERRO_DE_REDE,
    MOTIVO_EXCECAO,
    MOTIVO_REJEITADO_4XX,
)

_CONTEXT = LLMCallContext(
    tenant_id="dcd8469b-e150-4c2b-bce7-8e7553eefbd0",
    user_id="11111111-0000-0000-0000-000000000001",
    correlation_id="corr-1",
    operation="persona_attributes",
)


def _usage(event_key: str = "azure:resp_1") -> LLMUsage:
    return LLMUsage(
        event_key=event_key,
        provider_response_id="resp_1",
        provider="azure",
        model="gpt-5.4",
        input_tokens=10,
        output_tokens=5,
        cached_tokens=None,
        cache_write_tokens=None,
        reasoning_tokens=None,
        total_tokens=15,
        occurred_at=datetime.now(timezone.utc),
    )


class _ClienteFake:
    """Dublê do `httpx.AsyncClient`: devolve respostas em fila ou levanta."""

    def __init__(self, *, respostas=None, levanta=None):
        self.respostas = list(respostas or [])
        self.levanta = levanta
        self.posts = 0
        self.is_closed = False

    async def post(self, url, json=None):  # noqa: A002 - assinatura do httpx
        self.posts += 1
        if self.levanta is not None:
            raise self.levanta
        return self.respostas.pop(0)

    async def aclose(self):
        self.is_closed = True


def _resposta(status: int, corpo: object = None) -> httpx.Response:
    if corpo is None:
        corpo = {"created": True} if status in (200, 201) else {"message": "erro"}
    return httpx.Response(status_code=status, json=corpo)


def _cliente(fake: _ClienteFake) -> ApiAppUsageClient:
    async def _sem_espera(_segundos):
        return None

    c = ApiAppUsageClient("http://api-app.test:3001", sleep=_sem_espera)
    c._client = fake  # type: ignore[assignment]
    return c


# --- aceite ------------------------------------------------------------------

@pytest.mark.asyncio
async def test_criado_conta_como_publicado():
    fake = _ClienteFake(respostas=[_resposta(201, {"created": True})])
    c = _cliente(fake)
    await c.publish(_CONTEXT, _usage())
    assert c.estatisticas()["publicados"] == 1
    assert c.estatisticas()["deduplicados"] == 0
    assert c.estatisticas()["perdidos"] == {}


@pytest.mark.asyncio
async def test_duplicado_conta_separado_pelo_corpo():
    """Pelo CORPO, não pelo status.

    O contrato documentado é 201=criado / 200=duplicado, mas o api-app em execução
    respondeu 200 também numa criação (medido em 15/09/2026). Quem discrimina é o
    `{"created": bool}`.
    """
    fake = _ClienteFake(respostas=[_resposta(200, {"created": False})])
    c = _cliente(fake)
    await c.publish(_CONTEXT, _usage())
    assert c.estatisticas()["deduplicados"] == 1
    assert c.estatisticas()["publicados"] == 0


@pytest.mark.asyncio
async def test_criacao_respondida_com_200_ainda_conta_como_publicado():
    fake = _ClienteFake(respostas=[_resposta(200, {"created": True})])
    c = _cliente(fake)
    await c.publish(_CONTEXT, _usage())
    assert c.estatisticas()["publicados"] == 1


# --- perdas ------------------------------------------------------------------

@pytest.mark.asyncio
async def test_rejeitado_4xx_conta_e_nao_abre_o_circuito():
    """404 "Tenant não encontrado" é o caso real que sumia.

    E não mexe no breaker: um 4xx PROVA que o api-app está de pé. Contar como falha
    de transporte abriria o circuito por causa de um tenant ruim e derrubaria a
    medição dos outros tenants por 30 s — trocaria um evento perdido por dezenas.
    """
    fake = _ClienteFake(respostas=[_resposta(404, {"message": "Tenant não encontrado"})])
    c = _cliente(fake)
    await c.publish(_CONTEXT, _usage())
    stats = c.estatisticas()
    assert stats["perdidos"] == {MOTIVO_REJEITADO_4XX: 1}
    assert stats["falhas_consecutivas"] == 0
    assert stats["circuito_aberto"] is False
    assert fake.posts == 1  # não reenvia: o mesmo payload daria a mesma resposta


@pytest.mark.asyncio
async def test_erro_de_rede_conta_apos_esgotar_tentativas():
    fake = _ClienteFake(levanta=httpx.ConnectError("connection refused"))
    c = _cliente(fake)
    await c.publish(_CONTEXT, _usage())
    assert c.estatisticas()["perdidos"] == {MOTIVO_ERRO_DE_REDE: 1}
    assert fake.posts == 3


@pytest.mark.asyncio
async def test_erro_5xx_conta_apos_esgotar_tentativas():
    fake = _ClienteFake(respostas=[_resposta(503), _resposta(503), _resposta(503)])
    c = _cliente(fake)
    await c.publish(_CONTEXT, _usage())
    assert c.estatisticas()["perdidos"] == {MOTIVO_ERRO_5XX: 1}
    assert fake.posts == 3


@pytest.mark.asyncio
async def test_excecao_inesperada_conta():
    fake = _ClienteFake(levanta=RuntimeError("boom"))
    c = _cliente(fake)
    await c.publish(_CONTEXT, _usage())
    assert c.estatisticas()["perdidos"] == {MOTIVO_EXCECAO: 1}


@pytest.mark.asyncio
async def test_circuito_aberto_conta_cada_evento_engolido():
    """O breaker protege a latência da geração — mas cada evento que ele engole
    é um consumo faturado que não vira linha. Tem que aparecer."""
    relogio = {"t": 0.0}

    async def _sem_espera(_s):
        return None

    fake = _ClienteFake(levanta=httpx.ConnectError("down"))
    c = ApiAppUsageClient(
        "http://api-app.test:3001",
        sleep=_sem_espera,
        monotonic=lambda: relogio["t"],
    )
    c._client = fake  # type: ignore[assignment]

    for i in range(FALHAS_PARA_ABRIR):
        await c.publish(_CONTEXT, _usage(f"azure:resp_{i}"))
    assert c.estatisticas()["circuito_aberto"] is True

    posts_antes = fake.posts
    await c.publish(_CONTEXT, _usage("azure:resp_engolido"))
    stats = c.estatisticas()
    assert stats["perdidos"][MOTIVO_CIRCUITO_ABERTO] == 1
    assert stats["perdidos"][MOTIVO_ERRO_DE_REDE] == FALHAS_PARA_ABRIR
    assert stats["perdidos_total"] == FALHAS_PARA_ABRIR + 1
    assert fake.posts == posts_antes  # não chegou a sair da máquina


# --- descarte anterior ao sink ------------------------------------------------

def test_descarte_por_contexto():
    """Perda contada pelo EVENTO, não pela camada.

    `_publish_usage` descarta antes de montar requisição quando falta contexto de
    medição. Sem `registrar_descarte`, essa é a perda mais silenciosa das nove:
    nem chega a virar POST.
    """
    c = ApiAppUsageClient("http://api-app.test:3001")
    c.registrar_descarte(
        MOTIVO_CONTEXTO_AUSENTE, correlation_id="", operation="", detalhe="model=gpt-5.4"
    )
    assert c.estatisticas()["perdidos"] == {MOTIVO_CONTEXTO_AUSENTE: 1}
