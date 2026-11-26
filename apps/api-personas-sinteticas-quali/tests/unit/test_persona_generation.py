"""Unit da orquestração SSE de geração (PersonaGenerationService).

Faz fake da geração de perfis (LLM) e do _worker_persona para validar a lógica
NOVA: paralelismo, progresso agregado monotônico ≤99.9 e coleta de resultados —
sem tocar LLM real nem banco.
"""

import json
from types import SimpleNamespace

import pytest

from personas_sinteticas_quali.application.persona_generation import (
    PersonaGenerationService,
    _SUBETAPAS_PERSONA,
)


def _parse(chunk: str) -> dict:
    assert chunk.startswith("data: ") and chunk.endswith("\n\n")
    return json.loads(chunk[len("data: "):].strip())


def _fake_lista(n):
    demo = {"nome_completo": "P", "genero": "M", "idade": 30, "cidade": "SP", "estado": "SP",
            "escolaridade": "Superior completo", "classe_social": "B2", "estado_civil": "Solteiro",
            "profissao": "Dev", "cargo": "", "renda_familiar": "R$ 5.000"}

    def persona(i):
        d = dict(demo, nome_completo=f"P{i}")
        return SimpleNamespace(
            demografia=SimpleNamespace(model_dump=lambda d=d: dict(d)),
            narrativa=SimpleNamespace(frase_axioma="a", descricao="d", ganhos=[], dores=[], necessidades=[]),
            atributos_comportamentais=[], b2b=SimpleNamespace(model_dump=lambda: {}),
        )
    return SimpleNamespace(personas=[persona(i) for i in range(n)])


class _FakeLLM:
    model = "gpt-4o"

    def __init__(self, n):
        self._n = n

    def is_reasoning(self):
        return False

    async def chat(self, messages, **kw):
        return "{}"

    async def structured(self, messages, response_model, **kw):
        return _fake_lista(self._n)


class _RecordingFakeLLM(_FakeLLM):
    """Registra o modelo usado nas chamadas structured."""

    def __init__(self, n):
        """Inicializa o fake e a lista de modelos observados."""
        super().__init__(n)
        self.used_models = []

    async def structured(self, messages, response_model, **kw):
        """Registra o modelo corrente antes de gerar os perfis fake."""
        self.used_models.append(self.model)
        return await super().structured(messages, response_model, **kw)


class _FakeWorkerService(PersonaGenerationService):
    """Substitui _worker_persona por um dublê que emite o padrão de eventos."""

    async def _worker_persona(self, i, perfil, total, instrucoes, llm, grupo_final,
                              user_id, queue, *, skip_perfis=False, grupo_id=None,
                              tenant_id=None):
        for key in sorted(_SUBETAPAS_PERSONA):
            await queue.put({"tipo": "progresso", "sub_etapa": key,
                             "persona_nome": f"P{i}", "progresso_percentual": 0})
        await queue.put({"_interno": True, "tipo": "resultado", "id": f"id{i}", "nome": f"P{i}"})
        await queue.put(None)


async def _collect(agen):
    return [c async for c in agen]


async def test_gerar_direto_agrega_progresso_monotonico():
    svc = _FakeWorkerService(lambda: None, concurrency=3)
    chunks = await _collect(
        svc.gerar_direto_sse(6, "instr", llm=_FakeLLM(6), atributos={"tipo_publico": "B2C"})
    )
    eventos = [_parse(c) for c in chunks]

    progressos = [e["progresso_percentual"] for e in eventos if e.get("tipo") == "progresso"]
    assert progressos == sorted(progressos)  # monotônico não-decrescente
    assert max(progressos) <= 99.9  # teto

    concluido = eventos[-1]
    assert concluido["tipo"] == "concluido"
    assert concluido["quantidade"] == 6
    assert len(concluido["personas"]) == 6


async def test_gerar_direto_usa_gpt_54_nos_perfis():
    """A geracao direta nao tenta usar um deployment mini inexistente."""
    svc = _FakeWorkerService(lambda: None, concurrency=1)
    llm = _RecordingFakeLLM(1)

    await _collect(svc.gerar_direto_sse(1, "instr", llm=llm))

    assert llm.used_models == ["gpt-5.4"]


async def test_gerar_direto_no_gateway_mantem_o_alias():
    """No LiteLLM `gpt-5.4` não existe: o alias configurado segue intacto."""
    svc = _FakeWorkerService(lambda: None, concurrency=1)
    llm = _RecordingFakeLLM(1)
    llm.model = "aira-gpt-5.4"
    llm.via_gateway = True

    await _collect(svc.gerar_direto_sse(1, "instr", llm=llm))

    assert llm.used_models == ["aira-gpt-5.4"]


async def test_gerar_direto_concurrency_1_equivale():
    svc = _FakeWorkerService(lambda: None, concurrency=1)
    eventos = [_parse(c) for c in await _collect(
        svc.gerar_direto_sse(3, "instr", llm=_FakeLLM(3), atributos={"tipo_publico": "B2C"}))]
    assert eventos[-1]["quantidade"] == 3
    progressos = [e["progresso_percentual"] for e in eventos if e.get("tipo") == "progresso"]
    assert progressos == sorted(progressos)


async def test_gerar_direto_persona_count_error():
    svc = _FakeWorkerService(lambda: None, concurrency=3)
    eventos = [_parse(c) for c in await _collect(
        svc.gerar_direto_sse(3, "instr", llm=_FakeLLM(0), atributos={"tipo_publico": "B2C"}))]
    # perfis nunca atingem 3 → PersonaCountError → evento de erro, sem concluido
    assert eventos[-1]["tipo"] == "erro"
    assert not any(e.get("tipo") == "concluido" for e in eventos)


async def test_gerar_personas_sse_sequencial():
    svc = _FakeWorkerService(lambda: None, concurrency=3)
    eventos = [_parse(c) for c in await _collect(
        svc.gerar_personas_sse(2, "instr", llm=_FakeLLM(2)))]
    assert eventos[-1]["tipo"] == "concluido"
    assert eventos[-1]["quantidade"] == 2


# --- log de chamadas da LLM: persona_id do worker (PRL-10) -------------------


class _CamadaQueEspia:
    """Camada fake que registra o escopo do log visto em cada chamada LLM."""

    model = "fake"

    def __init__(self):
        self.escopos = []

    def _espiar(self):
        from personas_sinteticas_quali.application.llm_usage_context import (
            current_llm_call_scope,
        )

        self.escopos.append(current_llm_call_scope())

    def perfil_voz(self, **kw):
        return {}

    async def criar_narrativa(self, perfil):
        self._espiar()
        return {"descricao": "d", "arco_na_categoria": []}

    async def gerar_personalidade_e_axiomas(self, perfil, big_five):
        self._espiar()
        return {"personalidade": {}, "axiomas": {}}

    async def gerar_conhecimento_e_ignorancia(self, perfil):
        self._espiar()
        return {"conhecimento": {}, "mapa_ignorancia": {}}

    async def gerar_ancoras_e_hierarquia_midia(self, perfil):
        self._espiar()
        return {"ancoras": {}, "hierarquia_midia": {}}

    async def gerar_resumo_persona(self, perfil, identity_core, enriquecimento):
        self._espiar()
        return {"resumo": "r"}

    def gerar_prompt_simulacao(self, perfil, enriquecimento, **kw):
        return "prompt"


class _RepoPersonas:
    def __init__(self):
        self.inseridas = []

    async def inserir(self, persona):
        self.inseridas.append(persona)


class _UowFake:
    def __init__(self, repo):
        self.personas = repo

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def commit(self):
        pass


async def test_worker_grava_persona_id_igual_ao_id_salvo(monkeypatch):
    import asyncio

    from personas_sinteticas_quali.application.llm_usage_context import (
        current_llm_call_scope,
        llm_call_scope,
    )

    camada = _CamadaQueEspia()
    monkeypatch.setattr(
        "personas_sinteticas_quali.application.persona_generation.make_camada",
        lambda llm: camada,
    )
    repo = _RepoPersonas()
    svc = PersonaGenerationService(lambda: _UowFake(repo), concurrency=1)

    with llm_call_scope(user_name="Ana", grupo_id="g1"):
        await svc._worker_persona(
            1, {"nome_completo": "Bia Lima", "idade": 30}, 3, "instr",
            SimpleNamespace(model="fake"), "Grupo", "u1", asyncio.Queue(), grupo_id="g1",
        )
        # o escopo da persona é desfeito ao sair do worker
        assert current_llm_call_scope().persona_id is None

    (salva,) = repo.inseridas
    assert len(camada.escopos) == 5
    assert {e.persona_id for e in camada.escopos} == {salva.id}
    assert {e.detail for e in camada.escopos} == {"persona 2/3 · Bia Lima"}
    assert {(e.user_name, e.grupo_id) for e in camada.escopos} == {("Ana", "g1")}
