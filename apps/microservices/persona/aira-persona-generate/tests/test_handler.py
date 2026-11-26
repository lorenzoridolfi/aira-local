"""Testes do handler do aira-persona-generate.

Mudança de contrato (T17): o handler deixou de consumir lotes SQS
(`event["Records"]` + `ReportBatchItemFailures`) e passou a receber, via
invocação direta (`lambda.invoke(InvocationType="Event")`) de
`aira-persona-orchestration`, o payload de UMA persona:

    {"job_id", "indice", "perfil", "grupo", "grupo_id", "user_id",
     "contexto_produto", "instrucoes"}

Os testes antigos de lote/`ReportBatchItemFailures` foram substituídos pelos
abaixo, que cobrem: construção bem-sucedida (com/sem ser a última persona do
job), falha de etapa obrigatória (com/sem ser a última) e falha do callback
HTTP (não deve derrubar a lambda).

`persona_worker.construir_persona`, `redis_job_store.*`, `src.handler._get_redis_client`
e `src.handler._montar_camada` são sempre mockados — nenhum teste toca Redis,
LLM ou rede reais.
"""

from __future__ import annotations

import json
from unittest.mock import MagicMock, patch

import pytest

from src import handler


def _payload(**overrides) -> dict:
    base = {
        "job_id": "job-1",
        "indice": 0,
        "perfil": {"nome_completo": "Ana Silva"},
        "grupo": "Grupo Teste",
        "grupo_id": "grupo-1",
        "user_id": "user-1",
        "contexto_produto": "App de finanças",
    }
    base.update(overrides)
    return base


@pytest.fixture(autouse=True)
def _mocks():
    """Isola todas as dependências externas do handler (Redis, LLM, HTTP)."""
    with patch.object(handler, "_get_redis_client") as get_client, \
         patch.object(handler, "_montar_camada") as montar_camada, \
         patch.object(handler, "construir_persona") as construir, \
         patch.object(handler.redis_job_store, "atualizar_progresso_persona") as atualizar, \
         patch.object(handler.redis_job_store, "salvar_dados_persona") as salvar, \
         patch.object(handler.redis_job_store, "decrementar_pendentes") as decrementar, \
         patch.object(handler.redis_job_store, "marcar_job_concluido") as marcar_concluido, \
         patch("urllib.request.urlopen") as urlopen:
        redis_client_sentinel = MagicMock(name="redis_client")
        get_client.return_value = redis_client_sentinel
        montar_camada.return_value = MagicMock(name="camada")
        construir.return_value = {"narrativa": {"status_atual": "ok"}}
        decrementar.return_value = 3  # default: não é a última
        urlopen.return_value.__enter__.return_value = MagicMock(status=204)

        yield {
            "get_client": get_client,
            "redis_client": redis_client_sentinel,
            "montar_camada": montar_camada,
            "construir": construir,
            "atualizar": atualizar,
            "salvar": salvar,
            "decrementar": decrementar,
            "marcar_concluido": marcar_concluido,
            "urlopen": urlopen,
        }


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv("REDIS_HOST", "localhost")
    monkeypatch.setenv("REDIS_PORT", "6379")
    monkeypatch.setenv("API_INTERNAL_BASE_URL", "http://api-personas.internal")
    monkeypatch.setenv("INTERNAL_ORCHESTRATION_TOKEN", "segredo-123")


# ──────────────────────────────────────────────────────────────────────
# Sucesso
# ──────────────────────────────────────────────────────────────────────
def test_sucesso_marca_em_andamento_antes_de_construir(_mocks):
    handler.lambda_handler(_payload(), None)

    primeira_chamada = _mocks["atualizar"].call_args_list[0]
    assert primeira_chamada.kwargs["status"] == "em_andamento"
    assert primeira_chamada.args[:2] == ("job-1", 0)


def test_sucesso_salva_dados_completos_e_decrementa(_mocks):
    handler.lambda_handler(_payload(), None)

    _mocks["construir"].assert_called_once()
    args, kwargs = _mocks["construir"].call_args
    assert args == (
        {"nome_completo": "Ana Silva"}, "Grupo Teste", "grupo-1", "user-1", "App de finanças",
    )
    assert kwargs["camada"] is _mocks["montar_camada"].return_value
    assert kwargs["instrucoes"] is None
    assert callable(kwargs["on_etapa"])
    _mocks["salvar"].assert_called_once_with(
        "job-1", 0, {"narrativa": {"status_atual": "ok"}}, redis_client=_mocks["redis_client"],
    )
    _mocks["decrementar"].assert_called_once_with("job-1", redis_client=_mocks["redis_client"])


def test_sucesso_nao_sendo_a_ultima_nao_dispara_callback(_mocks):
    _mocks["decrementar"].return_value = 2

    handler.lambda_handler(_payload(), None)

    _mocks["urlopen"].assert_not_called()
    _mocks["marcar_concluido"].assert_not_called()


def test_sucesso_sendo_a_ultima_dispara_callback_com_url_e_header_corretos(_mocks):
    _mocks["decrementar"].return_value = 0

    handler.lambda_handler(_payload(job_id="job-final"), None)

    _mocks["urlopen"].assert_called_once()
    request = _mocks["urlopen"].call_args[0][0]
    assert request.full_url == "http://api-personas.internal/personas/interno/orquestracao/job-final/concluido"
    assert request.get_header("X-internal-token") == "segredo-123"
    assert request.get_method() == "POST"


def test_sucesso_sendo_a_ultima_marca_job_concluido_no_redis(_mocks):
    _mocks["decrementar"].return_value = 0

    handler.lambda_handler(_payload(job_id="job-final"), None)

    _mocks["marcar_concluido"].assert_called_once_with(
        "job-final", redis_client=_mocks["redis_client"],
    )


# ──────────────────────────────────────────────────────────────────────
# Falha de etapa obrigatória (propagada por construir_persona)
# ──────────────────────────────────────────────────────────────────────
def test_falha_obrigatoria_marca_erro_e_decrementa_mesmo_assim(_mocks):
    _mocks["construir"].side_effect = RuntimeError("narrativa falhou")

    handler.lambda_handler(_payload(), None)  # não deve propagar

    _mocks["salvar"].assert_not_called()
    erro_chamada = _mocks["atualizar"].call_args_list[-1]
    assert erro_chamada.kwargs["status"] == "erro"
    # ROLL-17: o TIPO da exceção vai junto — é ele que distingue throttling
    # do provider de erro de parse quando o job é analisado depois.
    assert erro_chamada.kwargs["mensagem_erro"] == "RuntimeError: narrativa falhou"
    _mocks["decrementar"].assert_called_once_with("job-1", redis_client=_mocks["redis_client"])


def test_falha_obrigatoria_sendo_a_ultima_ainda_dispara_callback(_mocks):
    _mocks["construir"].side_effect = RuntimeError("conhecimento falhou")
    _mocks["decrementar"].return_value = 0

    handler.lambda_handler(_payload(), None)

    _mocks["urlopen"].assert_called_once()
    # job "concluido" descreve o processamento ter terminado, não que a
    # persona teve sucesso — marca mesmo quando a última falha.
    _mocks["marcar_concluido"].assert_called_once()


# ──────────────────────────────────────────────────────────────────────
# Falha do callback HTTP — não deve derrubar a lambda
# ──────────────────────────────────────────────────────────────────────
def test_falha_do_callback_http_nao_propaga_excecao_da_lambda(_mocks):
    _mocks["decrementar"].return_value = 0
    _mocks["urlopen"].side_effect = TimeoutError("conexão expirou")

    handler.lambda_handler(_payload(), None)  # não deve levantar exceção

    _mocks["urlopen"].assert_called_once()


# ──────────────────────────────────────────────────────────────────────
# ROLL-13/16/17 — instruções, progresso fino e tipo do erro
# ──────────────────────────────────────────────────────────────────────
def test_instrucoes_do_payload_chegam_ao_worker(_mocks):
    handler.lambda_handler(_payload(instrucoes="Pesquisa sobre consignado"), None)

    assert _mocks["construir"].call_args.kwargs["instrucoes"] == "Pesquisa sobre consignado"


def test_sub_etapa_gravada_a_cada_etapa(_mocks):
    """O callback do worker é o ÚNICO produtor de `sub_etapa` — sem ele o SSE do
    job só consegue contar personas inteiras."""
    def _construir_chamando_etapas(*_args, **kwargs):
        for chave in ("voz", "narrativa", "prompt"):
            kwargs["on_etapa"](chave)
        return {"narrativa": {"status_atual": "ok"}}

    _mocks["construir"].side_effect = _construir_chamando_etapas

    handler.lambda_handler(_payload(), None)

    gravadas = [
        c.kwargs.get("sub_etapa")
        for c in _mocks["atualizar"].call_args_list
        if c.kwargs.get("sub_etapa")
    ]
    assert gravadas == ["voz", "narrativa", "prompt"]
    etapa = next(c for c in _mocks["atualizar"].call_args_list if c.kwargs.get("sub_etapa"))
    assert etapa.args[:2] == ("job-1", 0)
    assert etapa.kwargs["status"] == "em_andamento"
    assert etapa.kwargs["nome"] == "Ana Silva"


def test_mensagem_erro_preserva_tipo_da_excecao(_mocks):
    class RateLimitError(RuntimeError):
        pass

    _mocks["construir"].side_effect = RateLimitError("429 too many requests")

    handler.lambda_handler(_payload(), None)

    erro = next(
        c for c in _mocks["atualizar"].call_args_list if c.kwargs.get("status") == "erro"
    )
    assert erro.kwargs["mensagem_erro"] == "RateLimitError: 429 too many requests"


def test_falha_ao_gravar_progresso_nao_impede_persona(_mocks):
    """A gravação da sub-etapa é best-effort: o worker engole o erro do callback.

    Aqui o `atualizar_progresso_persona` explode NAS CHAMADAS DE SUB-ETAPA, mas o
    fluxo precisa seguir até `salvar_dados_persona` e o DECR.
    """
    def _construir_chamando_etapas(*_args, **kwargs):
        try:
            kwargs["on_etapa"]("voz")
        except Exception:  # o worker real engole; aqui o mock não passa pelo worker
            pass
        return {"narrativa": {"status_atual": "ok"}}

    _mocks["construir"].side_effect = _construir_chamando_etapas
    _mocks["atualizar"].side_effect = [None, RuntimeError("Redis fora do ar")]

    handler.lambda_handler(_payload(), None)

    _mocks["salvar"].assert_called_once()
    _mocks["decrementar"].assert_called_once_with("job-1", redis_client=_mocks["redis_client"])
