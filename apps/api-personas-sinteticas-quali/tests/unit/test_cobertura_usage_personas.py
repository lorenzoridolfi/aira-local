"""Cobertura de medicao LLM nos fluxos de geracao de personas (RN-004, RN-010).

Estrategia: os metodos da `CamadaPsicografica` e do `GeradorPersonas` sao trocados
por dubles que fazem UMA chamada ao `llm` e devolvem uma forma minima. O que fica
sob teste e onde os escopos de medicao estao — nao o conteudo dos prompts. O
`SpyUsageLLMClient` grava o contexto visto em cada chamada; `assert_cobertura`
falha se alguma rodou fora de escopo.

Os fluxos SSE sao consumidos atraves de `sse._wrap`, que roda cada `__anext__` em
uma task nova — e onde o escopo de medicao morre se for aplicado no lugar errado.
"""

from types import SimpleNamespace

import pytest

from personas_sinteticas_quali.adapters.http import sse
from personas_sinteticas_quali.application.geracao import (
    CamadaPsicografica,
    GeradorPersonas,
)
from personas_sinteticas_quali.application.llm_usage_context import (
    OP_PERSONA_ANCHORS_MEDIA,
    OP_PERSONA_ATTRIBUTES,
    OP_PERSONA_KNOWLEDGE_IGNORANCE,
    OP_PERSONA_NARRATIVE,
    OP_PERSONA_PERSONALITY_AXIOMS,
    OP_PERSONA_PROFILES,
    OP_PERSONA_SUMMARY,
    generation_usage_scope,
    stream_com_escopo_de_uso,
)
from personas_sinteticas_quali.application.persona_generation import PersonaGenerationService
from personas_sinteticas_quali.application.persona_service import PersonaService
from personas_sinteticas_quali.application.preview_service import PreviewService
from tests.fakes import SpyUsageLLMClient, assert_cobertura

TENANT = "11111111-1111-1111-1111-111111111111"
USER = "22222222-2222-2222-2222-222222222222"
RUN = "33333333-3333-3333-3333-333333333333"


def _perfil(i: int) -> dict:
    """Perfil demografico minimo aceito pelo worker."""
    return {
        "nome_completo": f"Persona {i}",
        "idade": 30,
        "genero": "F",
        "escolaridade": "Superior completo",
        "classe_social": "B2",
    }


class _FakePreviews:
    """Repositorio de preview em memoria."""

    def __init__(self, itens: list) -> None:
        self.itens = itens
        self.salvos: list = []
        self.limpo = False

    async def listar(self, _user_id):
        return self.itens

    async def salvar(self, perfis, **_kw):
        self.salvos.extend(perfis)

    async def limpar(self, _user_id):
        self.limpo = True


class _FakePersonas:
    """Repositorio de personas em memoria."""

    def __init__(self) -> None:
        self.inseridas: list = []

    async def inserir(self, persona):
        self.inseridas.append(persona)


class _FakeUoW:
    """UnitOfWork em memoria — o worker abre uma sessao por persona."""

    def __init__(self, previews: _FakePreviews | None = None) -> None:
        self.personas = _FakePersonas()
        self.previews = previews or _FakePreviews([])

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_exc):
        return False

    async def commit(self):
        return None


@pytest.fixture
def spy() -> SpyUsageLLMClient:
    """Cliente espiao que responde JSON vazio a tudo."""
    return SpyUsageLLMClient(on_chat=lambda _m: "{}")


@pytest.fixture(autouse=True)
def camada_de_uma_chamada(monkeypatch):
    """Reduz cada etapa LLM a exatamente uma chamada ao cliente.

    Sem isso o teste dependeria do formato dos prompts e do parse de cada etapa —
    ruido para a pergunta que importa, que e "esta chamada roda dentro de escopo?".
    """

    def _duble(retorno):
        async def _metodo(self, *_args, **_kw):
            await self._llm.chat([{"role": "user", "content": "x"}])
            return dict(retorno)

        return _metodo

    monkeypatch.setattr(CamadaPsicografica, "criar_narrativa", _duble({}))
    monkeypatch.setattr(
        CamadaPsicografica,
        "gerar_personalidade_e_axiomas",
        _duble({"personalidade": {}, "axiomas": {}}),
    )
    monkeypatch.setattr(
        CamadaPsicografica,
        "gerar_conhecimento_e_ignorancia",
        _duble({"conhecimento": {}, "mapa_ignorancia": {}}),
    )
    monkeypatch.setattr(
        CamadaPsicografica,
        "gerar_ancoras_e_hierarquia_midia",
        _duble({"ancoras": {}, "hierarquia_midia": {}}),
    )
    monkeypatch.setattr(CamadaPsicografica, "gerar_resumo_persona", _duble({}))


@pytest.fixture
def gerador_de_perfis(monkeypatch):
    """Faz `_gerar_perfis_basicos` gastar uma chamada LLM e devolver N perfis."""

    async def _perfis(self, quantidade, **_kw):
        await self.camada._llm.chat([{"role": "user", "content": "perfis"}])
        return [_perfil(i) for i in range(quantidade)]

    monkeypatch.setattr(GeradorPersonas, "_gerar_perfis_basicos", _perfis)


ETAPAS_POR_PERSONA = {
    OP_PERSONA_NARRATIVE: 1,
    OP_PERSONA_PERSONALITY_AXIOMS: 1,
    OP_PERSONA_KNOWLEDGE_IGNORANCE: 1,
    OP_PERSONA_ANCHORS_MEDIA: 1,
    OP_PERSONA_SUMMARY: 1,
}


def _esperado(personas: int, *, com_perfis: bool) -> dict[str, int]:
    """Cobertura esperada de um fluxo com N personas."""
    esperado = {op: n * personas for op, n in ETAPAS_POR_PERSONA.items()}
    if com_perfis:
        esperado[OP_PERSONA_PROFILES] = 1
    return esperado


async def _drenar_sse(agen) -> list[str]:
    """Consome o stream pelo mesmo wrapper que a rota usa em producao."""
    return [chunk async for chunk in sse._wrap(agen, None, None)]


# --- T5: /gerar-atributos ----------------------------------------------------

async def test_gerar_atributos_registra_persona_attributes(spy, monkeypatch):
    """A etapa 1 do briefing passa a ter dono no ledger."""

    async def _atributos(self, *_args, **_kw):
        await self.camada._llm.chat([{"role": "user", "content": "atributos"}])
        return {"atributos": []}

    monkeypatch.setattr(GeradorPersonas, "_gerar_atributos", _atributos)
    svc = PersonaService(_FakeUoW())

    with generation_usage_scope(TENANT, USER, RUN):
        await svc.gerar_atributos(3, "briefing", llm=spy)

    assert_cobertura(spy, {OP_PERSONA_ATTRIBUTES: 1})
    assert spy.correlation_ids == [RUN]


# --- T6: /gerar-preview ------------------------------------------------------

async def test_gerar_preview_registra_persona_profiles(spy, gerador_de_perfis):
    """O preview de perfis passa a ter dono no ledger."""
    uow = _FakeUoW()
    svc = PreviewService(uow)

    with generation_usage_scope(TENANT, USER, RUN):
        perfis = await svc.gerar_preview(2, "briefing", llm=spy, user_id=USER)

    assert len(perfis) == 2
    assert_cobertura(spy, {OP_PERSONA_PROFILES: 1})


async def test_retry_de_lote_carrega_contexto_em_toda_tentativa(spy, monkeypatch):
    """O escopo cobre o retry inteiro, nao so a primeira tentativa.

    `_gerar_perfis_basicos` reconcilia lote incompleto com chamadas extras. Uma
    delas fora de escopo seria custo perdido e silencioso.
    """
    tentativas = {"n": 0}

    async def _perfis_com_retry(self, quantidade, **_kw):
        for _ in range(3):
            tentativas["n"] += 1
            await self.camada._llm.chat([{"role": "user", "content": "lote"}])
        return [_perfil(i) for i in range(quantidade)]

    monkeypatch.setattr(GeradorPersonas, "_gerar_perfis_basicos", _perfis_com_retry)
    svc = PreviewService(_FakeUoW())

    with generation_usage_scope(TENANT, USER, RUN):
        await svc.gerar_preview(2, "briefing", llm=spy, user_id=USER)

    assert tentativas["n"] == 3
    assert_cobertura(spy, {OP_PERSONA_PROFILES: 3})


# --- T7: rotas SSE -----------------------------------------------------------

async def test_gerar_direto_cobre_perfis_e_as_cinco_etapas(spy, gerador_de_perfis):
    """`/gerar-direto` com 2 personas: 1 perfil + 5 etapas x 2, tudo correlacionado."""
    gen = PersonaGenerationService(lambda: _FakeUoW(), concurrency=2)
    agen = gen.gerar_direto_sse(2, "briefing", llm=spy, user_id=USER)

    await _drenar_sse(
        stream_com_escopo_de_uso(
            agen, tenant_id=TENANT, user_id=USER, correlation_id=RUN
        )
    )

    assert_cobertura(spy, _esperado(2, com_perfis=True))
    assert set(spy.correlation_ids) == {RUN}
    assert {c.tenant_id for c in spy.contextos} == {TENANT}


async def test_gerar_personas_sse_cobre_o_persona_profiles_orfao(spy, gerador_de_perfis):
    """`/gerar` era o unico fluxo com `_gerar_perfis_basicos` fora de escopo."""
    gen = PersonaGenerationService(lambda: _FakeUoW(), concurrency=2)
    agen = gen.gerar_personas_sse(2, "briefing", llm=spy, user_id=USER)

    await _drenar_sse(
        stream_com_escopo_de_uso(
            agen, tenant_id=TENANT, user_id=USER, correlation_id=RUN
        )
    )

    assert_cobertura(spy, _esperado(2, com_perfis=True))


async def test_confirmar_preview_cobre_as_cinco_etapas_sem_perfis(spy):
    """Perfis vem do preview — nao ha chamada `persona_profiles` aqui."""
    previews = _FakePreviews(
        [
            SimpleNamespace(perfil=_perfil(0), instrucoes="briefing", grupo="G"),
            SimpleNamespace(perfil=_perfil(1), instrucoes="briefing", grupo="G"),
        ]
    )
    uow = _FakeUoW(previews)
    gen = PersonaGenerationService(lambda: uow, concurrency=2)

    await _drenar_sse(
        stream_com_escopo_de_uso(
            gen.confirmar_preview_sse(USER, llm=spy),
            tenant_id=TENANT,
            user_id=USER,
            correlation_id=RUN,
        )
    )

    assert_cobertura(spy, _esperado(2, com_perfis=False))
    assert previews.limpo is True


async def test_sem_o_escopo_da_rota_nada_e_medido(spy, gerador_de_perfis):
    """Guarda negativa: o stream cru produz eventos, mas custo nenhum medido."""
    gen = PersonaGenerationService(lambda: _FakeUoW(), concurrency=2)

    await _drenar_sse(gen.gerar_direto_sse(1, "briefing", llm=spy, user_id=USER))

    assert spy.contextos and all(c is None for c in spy.contextos)
