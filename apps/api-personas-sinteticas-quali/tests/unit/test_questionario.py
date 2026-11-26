"""Unit do QuestionarioService + montagem do prompt."""

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from personas_sinteticas_quali.adapters.http import auth
from personas_sinteticas_quali.adapters.http.routes import questionarios
from personas_sinteticas_quali.adapters.http.schemas import BlocoRoteiroInput, RoteiroEstruturadoInput
from personas_sinteticas_quali.application.questionario_service import (
    QuestionarioService,
    _montar_user_prompt,
)
from personas_sinteticas_quali.dependencies import get_llm, get_questionario_service


def test_montar_user_prompt_omite_hints_ausentes():
    p = _montar_user_prompt("meu objetivo", None, None)
    assert "OBJETIVO DA PESQUISA" in p and "meu objetivo" in p
    assert "PÚBLICO/GRUPO" not in p and "MATERIAIS DE CONTEXTO" not in p


def test_montar_user_prompt_inclui_hints():
    p = _montar_user_prompt("obj", "Jovens", ["arquivo.pdf"])
    assert "Jovens" in p and "arquivo.pdf" in p


def test_montar_user_prompt_inclui_o_foco():
    p = _montar_user_prompt("obj", None, None, "Percepção de marca")
    assert "FOCO DA PESQUISA: Percepção de marca" in p


@pytest.mark.parametrize("foco", [None, "", "   "])
def test_montar_user_prompt_sem_foco_nao_rende_o_bloco(foco):
    assert "FOCO DA PESQUISA" not in _montar_user_prompt("obj", None, None, foco)


class _FakeLLM:
    model = "gpt-4o"

    def __init__(self):
        self.calls = []

    def is_reasoning(self):
        return False

    async def chat(self, messages, **kw):
        return ""

    async def structured(self, messages, schema, **kw):
        self.calls.append((messages, schema))
        return RoteiroEstruturadoInput(
            blocos=[BlocoRoteiroInput(titulo_bloco="Aquecimento", perguntas=["Como é seu dia?"])]
        )


async def test_gerar_retorna_roteiro():
    llm = _FakeLLM()
    out = await QuestionarioService().gerar(
        "entender hábitos", "Jovens", None, llm=llm, schema=RoteiroEstruturadoInput
    )
    assert isinstance(out, RoteiroEstruturadoInput)
    assert out.blocos[0].titulo_bloco == "Aquecimento"
    assert llm.calls[0][1] is RoteiroEstruturadoInput


async def test_gerar_leva_o_foco_ao_prompt_do_usuario():
    llm = _FakeLLM()
    await QuestionarioService().gerar(
        "entender hábitos", None, None,
        foco="Comportamento de consumo", llm=llm, schema=RoteiroEstruturadoInput,
    )
    user = next(m["content"] for m in llm.calls[0][0] if m["role"] == "user")
    assert "FOCO DA PESQUISA: Comportamento de consumo" in user


# --- borda HTTP: o `foco` do body chega ao prompt --------------------------------

class _DirectoryVazio:
    async def mjv_atribuido(self, *_a):
        return False

    async def customer_default_mjv(self, *_a):
        return None


HEADERS = {
    "x-user-sub": "22222222-2222-2222-2222-222222222222",
    "x-tenant-id": "11111111-1111-1111-1111-111111111111",
}


async def _post_gerar(body: dict) -> tuple[int, _FakeLLM]:
    llm = _FakeLLM()
    app = FastAPI()
    app.include_router(questionarios.router, prefix="/personas")
    app.dependency_overrides[auth.get_user_directory] = _DirectoryVazio
    app.dependency_overrides[get_llm] = lambda: llm
    app.dependency_overrides[get_questionario_service] = QuestionarioService
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        r = await c.post("/personas/questionarios/gerar", json=body, headers=HEADERS)
    return r.status_code, llm


async def test_rota_repassa_o_foco_do_body_ao_prompt():
    status, llm = await _post_gerar({"objetivo": "obj", "foco": "Exploração livre"})
    assert status == 200
    user = next(m["content"] for m in llm.calls[0][0] if m["role"] == "user")
    assert "FOCO DA PESQUISA: Exploração livre" in user


async def test_rota_sem_foco_continua_gerando():
    """Front antigo, que não manda o campo: o roteiro sai, só sem o bloco."""
    status, llm = await _post_gerar({"objetivo": "obj"})
    assert status == 200
    user = next(m["content"] for m in llm.calls[0][0] if m["role"] == "user")
    assert "FOCO DA PESQUISA" not in user
