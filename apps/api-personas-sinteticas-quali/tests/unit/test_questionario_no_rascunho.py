"""A geração grava o roteiro no rascunho da pesquisa, sobrescrevendo o anterior.

Só com `pesquisa_id` UUID; sem ele (front antigo) o banco não é tocado. Falha
na gravação nunca vira erro: o roteiro já foi pago e tem de chegar à tela.
"""

import json

from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from personas_sinteticas_quali.adapters.http import auth
from personas_sinteticas_quali.adapters.http.routes import questionarios
from personas_sinteticas_quali.application.questionario_service import QuestionarioService
from personas_sinteticas_quali.dependencies import (
    get_entrevista_service_factory,
    get_llm,
    get_questionario_service,
)
from tests.unit.test_questionario import HEADERS, _DirectoryVazio, _FakeLLM

TENANT = HEADERS["x-tenant-id"]
PESQUISA = "44444444-4444-4444-4444-444444444444"
ESPERADO = [{"titulo_bloco": "Aquecimento", "perguntas": ["Como é seu dia?"]}]


class _Rascunhos:
    def __init__(self, *, falha: bool = False) -> None:
        self.falha = falha
        self.gravados: list[tuple] = []
        self.roteiros_gerados: list = []

    async def salvar_questionario_rascunho(
        self, pesquisa_id, tenant_id, blocos, *, roteiro_gerado=None
    ):
        if self.falha:
            raise RuntimeError("banco fora")
        self.gravados.append((pesquisa_id, tenant_id, blocos))
        self.roteiros_gerados.append(roteiro_gerado)
        return True


def _app(rascunhos: _Rascunhos) -> FastAPI:
    app = FastAPI()
    app.include_router(questionarios.router, prefix="/personas")
    app.dependency_overrides[auth.get_user_directory] = _DirectoryVazio
    app.dependency_overrides[get_llm] = _FakeLLM
    app.dependency_overrides[get_questionario_service] = QuestionarioService
    app.dependency_overrides[get_entrevista_service_factory] = lambda: lambda: rascunhos
    return app


async def _post(app: FastAPI, path: str, body: dict):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        return await c.post(f"/personas/questionarios/{path}", json=body, headers=HEADERS)


async def test_gerar_grava_o_roteiro_no_rascunho():
    rascunhos = _Rascunhos()
    r = await _post(_app(rascunhos), "gerar", {"objetivo": "obj", "pesquisa_id": PESQUISA})

    assert r.status_code == 200
    assert rascunhos.gravados == [(PESQUISA, TENANT, ESPERADO)]


async def test_cada_geracao_grava_de_novo():
    rascunhos = _Rascunhos()
    app = _app(rascunhos)
    for _ in range(2):
        await _post(app, "gerar", {"objetivo": "obj", "pesquisa_id": PESQUISA})

    assert len(rascunhos.gravados) == 2


async def test_sem_pesquisa_id_ou_malformado_nao_grava():
    rascunhos = _Rascunhos()
    app = _app(rascunhos)
    await _post(app, "gerar", {"objetivo": "obj"})
    await _post(app, "gerar", {"objetivo": "obj", "pesquisa_id": "nao-e-uuid"})

    assert rascunhos.gravados == []


async def test_falha_ao_gravar_nao_derruba_a_geracao():
    r = await _post(
        _app(_Rascunhos(falha=True)), "gerar", {"objetivo": "obj", "pesquisa_id": PESQUISA}
    )

    assert r.status_code == 200
    assert r.json()["blocos"] == ESPERADO


async def test_stream_grava_e_termina_em_concluido():
    rascunhos = _Rascunhos()
    r = await _post(
        _app(rascunhos), "gerar/stream", {"objetivo": "obj", "pesquisa_id": PESQUISA}
    )

    eventos = [
        json.loads(linha[len("data: "):])
        for linha in r.text.splitlines() if linha.startswith("data: ")
    ]
    assert eventos[-1]["tipo"] == "concluido"
    assert rascunhos.gravados == [(PESQUISA, TENANT, ESPERADO)]


async def test_stream_com_falha_ao_gravar_ainda_conclui():
    r = await _post(
        _app(_Rascunhos(falha=True)), "gerar/stream",
        {"objetivo": "obj", "pesquisa_id": PESQUISA},
    )

    assert '"tipo": "concluido"' in r.text


async def test_gerar_grava_foco_introducao_e_guia_no_rascunho():
    """PC-04: o `/v2/gerar` adota o rascunho e usa o que a geração gravou nele."""
    rascunhos = _Rascunhos()
    await _post(
        _app(rascunhos), "gerar",
        {"objetivo": "obj", "pesquisa_id": PESQUISA, "foco": "Texto livre do card"},
    )

    # Sem foco reconhecido o roteiro não traz introdução nem guia; o foco é o do payload.
    assert rascunhos.roteiros_gerados == [
        {"foco": "Texto livre do card", "introducao": None, "guia": None}
    ]
