"""Testes do handler de orquestração assíncrona de personas.

O contrato de entrada mudou de envelope SQS (`event["Records"]`, lote de
mensagens com `batchItemFailures`) para invocação DIRETA de
`aira-orchestration` (`event` já é o payload de orquestração) — ver
design.md::Tech Decisions #5 e tasks.md::T15. Os testes antigos do fluxo SQS
(lote vazio, JSON inválido por mensagem, falha parcial de lote) não se
aplicam mais a este contrato e foram substituídos pelos cenários abaixo:
plano novo (fan-out completo), plano duplicado (idempotência),
`PersonaCountError` (erro do job sem fan-out) e falha de submissão de 1
invoke no meio do fan-out (isolamento por persona).
"""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
import redis_job_store
from gerador_personas import PersonaCountError

from src import handler


def _payload(job_id: str = "job-1", quantidade: int = 2) -> dict:
    return {
        "job_id": job_id,
        "quantidade": quantidade,
        "instrucoes": "gerar personas de teste",
        "grupo": "grupo-x",
        "grupo_id": "gid-1",
        "atributos": {"tipo_publico": "B2C"},
        "contexto_produto": "produto de teste",
        "user_id": "user-1",
    }


def _perfis(n: int) -> list[dict]:
    return [{"nome_completo": f"Persona {i}"} for i in range(n)]


@pytest.fixture
def mock_redis_client():
    client = MagicMock(name="redis_client")
    with patch.object(handler, "_get_redis_client", return_value=client):
        yield client


@pytest.fixture(autouse=True)
def _env_persona_generate_function_name(monkeypatch):
    monkeypatch.setenv("PERSONA_GENERATE_FUNCTION_NAME", "aira-persona-generate-test")


@pytest.fixture(autouse=True)
def _mock_llm_setup():
    provider = SimpleNamespace(client=MagicMock(), model="gpt-4o")
    with patch.object(handler, "get_llm_provider", return_value=provider), patch.object(
        handler, "CamadaPsicografica", return_value=MagicMock()
    ):
        yield


def test_plano_novo_faz_fan_out_completo(mock_redis_client):
    with patch.object(redis_job_store, "criar_plano", return_value=True) as mock_criar, patch.object(
        handler, "gerar_perfis_basicos", return_value=_perfis(3)
    ) as mock_gerar, patch("boto3.client") as mock_boto_client:
        mock_lambda_client = MagicMock()
        mock_boto_client.return_value = mock_lambda_client

        result = handler.lambda_handler(_payload(quantidade=3), None)

    assert result == {"job_id": "job-1", "status": "fan_out_concluido", "total_personas": 3}
    mock_criar.assert_called_once()
    mock_gerar.assert_called_once()
    assert mock_lambda_client.invoke.call_count == 3


def test_plano_duplicado_nao_repete_fan_out(mock_redis_client):
    with patch.object(redis_job_store, "criar_plano", return_value=False), patch.object(
        handler, "gerar_perfis_basicos"
    ) as mock_gerar, patch("boto3.client") as mock_boto_client:
        result = handler.lambda_handler(_payload(), None)

    assert result == {"job_id": "job-1", "status": "ja_existia"}
    mock_gerar.assert_not_called()
    mock_boto_client.assert_not_called()


def test_persona_count_error_marca_job_erro_sem_fan_out(mock_redis_client):
    with patch.object(redis_job_store, "criar_plano", return_value=True), patch.object(
        handler, "gerar_perfis_basicos", side_effect=PersonaCountError("faltou gente")
    ), patch.object(redis_job_store, "marcar_job_erro") as mock_marcar_erro, patch(
        "boto3.client"
    ) as mock_boto_client:
        result = handler.lambda_handler(_payload(), None)

    assert result == {"job_id": "job-1", "status": "erro"}
    mock_marcar_erro.assert_called_once_with(
        "job-1", mensagem_erro="faltou gente", redis_client=mock_redis_client
    )
    mock_boto_client.assert_not_called()


def test_falha_de_1_invoke_marca_so_aquela_persona_e_segue(mock_redis_client):
    with patch.object(redis_job_store, "criar_plano", return_value=True), patch.object(
        handler, "gerar_perfis_basicos", return_value=_perfis(3)
    ), patch.object(redis_job_store, "atualizar_progresso_persona") as mock_atualizar, patch.object(
        redis_job_store, "decrementar_pendentes"
    ) as mock_decrementar, patch(
        "boto3.client"
    ) as mock_boto_client:
        mock_lambda_client = MagicMock()
        mock_lambda_client.invoke.side_effect = [None, RuntimeError("throttled"), None]
        mock_boto_client.return_value = mock_lambda_client

        result = handler.lambda_handler(_payload(quantidade=3), None)

    # o fan-out inteiro roda até o fim: a falha de 1 invoke não trava o job.
    assert result == {"job_id": "job-1", "status": "fan_out_concluido", "total_personas": 3}
    assert mock_lambda_client.invoke.call_count == 3

    mock_atualizar.assert_called_once()
    args, kwargs = mock_atualizar.call_args
    assert args[0] == "job-1"
    assert args[1] == 1  # índice da persona cujo invoke falhou
    assert kwargs["status"] == "erro"
    assert "throttled" in kwargs["mensagem_erro"]
    assert kwargs["redis_client"] is mock_redis_client

    mock_decrementar.assert_called_once_with("job-1", redis_client=mock_redis_client)


def test_criar_plano_recebe_os_campos_do_payload(mock_redis_client):
    with patch.object(redis_job_store, "criar_plano", return_value=True) as mock_criar, patch.object(
        handler, "gerar_perfis_basicos", return_value=_perfis(2)
    ), patch("boto3.client") as mock_boto_client:
        mock_boto_client.return_value = MagicMock()

        handler.lambda_handler(_payload(job_id="job-2", quantidade=2), None)

    mock_criar.assert_called_once_with(
        "job-2",
        2,
        "grupo-x",
        "gid-1",
        "user-1",
        "produto de teste",
        redis_client=mock_redis_client,
    )


def test_payload_de_cada_invoke_tem_indice_e_perfil_corretos(mock_redis_client):
    with patch.object(redis_job_store, "criar_plano", return_value=True), patch.object(
        handler, "gerar_perfis_basicos", return_value=_perfis(2)
    ), patch("boto3.client") as mock_boto_client:
        mock_lambda_client = MagicMock()
        mock_boto_client.return_value = mock_lambda_client

        handler.lambda_handler(_payload(job_id="job-3", quantidade=2), None)

    import json

    primeiro_payload = json.loads(mock_lambda_client.invoke.call_args_list[0].kwargs["Payload"])
    segundo_payload = json.loads(mock_lambda_client.invoke.call_args_list[1].kwargs["Payload"])

    assert primeiro_payload["job_id"] == "job-3"
    assert primeiro_payload["indice"] == 0
    assert primeiro_payload["perfil"] == {"nome_completo": "Persona 0"}
    assert segundo_payload["indice"] == 1
    assert segundo_payload["grupo"] == "grupo-x"
    assert segundo_payload["grupo_id"] == "gid-1"
    assert segundo_payload["user_id"] == "user-1"
    assert segundo_payload["contexto_produto"] == "produto de teste"


# ──────────────────────────────────────────────────────────────────────
# ROLL-13/14 — instruções no fan-out e nome de grupo derivado
# ──────────────────────────────────────────────────────────────────────
def _payload_sem_grupo(grupo=None, instrucoes="Pesquisa sobre crédito consignado digital"):
    payload = _payload()
    payload["grupo"] = grupo
    payload["instrucoes"] = instrucoes
    return payload


def test_fan_out_repassa_instrucoes(mock_redis_client):
    """Sem isto o campo morria aqui: o worker recebia só `contexto_produto` como
    tema do prompt de simulação, divergindo do caminho síncrono."""
    with patch.object(redis_job_store, "criar_plano", return_value=True), patch.object(
        handler, "gerar_perfis_basicos", return_value=_perfis(2)
    ), patch("boto3.client") as mock_boto_client:
        mock_lambda_client = MagicMock()
        mock_boto_client.return_value = mock_lambda_client

        handler.lambda_handler(_payload(quantidade=2), None)

    import json as _json

    enviados = [
        _json.loads(c.kwargs["Payload"].decode("utf-8"))
        for c in mock_lambda_client.invoke.call_args_list
    ]
    assert all(p["instrucoes"] == "gerar personas de teste" for p in enviados)


def test_grupo_vazio_deriva_nome_das_instrucoes(mock_redis_client):
    with patch.object(redis_job_store, "criar_plano", return_value=True) as mock_criar, patch.object(
        handler, "gerar_perfis_basicos", return_value=_perfis(1)
    ), patch("boto3.client") as mock_boto_client:
        mock_boto_client.return_value = MagicMock()

        handler.lambda_handler(_payload_sem_grupo(grupo=""), None)

    # mesma regra de persona_generation.py::_gerar_nome_grupo:
    # palavras com mais de 3 letras, no máximo 4
    assert mock_criar.call_args.args[2] == "Pesquisa sobre crédito consignado"


def test_nome_derivado_e_o_mesmo_no_plano_e_no_fan_out(mock_redis_client):
    """Plano e fan-out não podem divergir: o grupo do meta é o que a persistência
    usa, e o do payload é o que a persona carrega."""
    with patch.object(redis_job_store, "criar_plano", return_value=True) as mock_criar, patch.object(
        handler, "gerar_perfis_basicos", return_value=_perfis(2)
    ), patch("boto3.client") as mock_boto_client:
        mock_lambda_client = MagicMock()
        mock_boto_client.return_value = mock_lambda_client

        handler.lambda_handler(_payload_sem_grupo(grupo=None), None)

    import json as _json

    grupo_no_plano = mock_criar.call_args.args[2]
    grupos_no_fan_out = {
        _json.loads(c.kwargs["Payload"].decode("utf-8"))["grupo"]
        for c in mock_lambda_client.invoke.call_args_list
    }
    assert grupos_no_fan_out == {grupo_no_plano}


def test_grupo_informado_e_preservado(mock_redis_client):
    with patch.object(redis_job_store, "criar_plano", return_value=True) as mock_criar, patch.object(
        handler, "gerar_perfis_basicos", return_value=_perfis(1)
    ), patch("boto3.client") as mock_boto_client:
        mock_boto_client.return_value = MagicMock()

        handler.lambda_handler(_payload(), None)

    assert mock_criar.call_args.args[2] == "grupo-x"


def test_sem_grupo_e_sem_instrucoes_usa_fallback_com_data(mock_redis_client):
    with patch.object(redis_job_store, "criar_plano", return_value=True) as mock_criar, patch.object(
        handler, "gerar_perfis_basicos", return_value=_perfis(1)
    ), patch("boto3.client") as mock_boto_client:
        mock_boto_client.return_value = MagicMock()

        handler.lambda_handler(_payload_sem_grupo(grupo=None, instrucoes=""), None)

    assert mock_criar.call_args.args[2].startswith("Grupo ")


def test_repassa_briefing_resumo_e_contexto_a_fase_2(mock_redis_client):
    """BG-02: `instrucoes` vira o briefing; o contexto digitado vence o resumo."""
    payload = {**_payload(), "resumo_grupo": "resumo", "nome_grupo": "nome",
               "resumo_contexto_produto": "resumo do contexto"}
    with patch.object(redis_job_store, "criar_plano", return_value=True), patch.object(
        handler, "gerar_perfis_basicos", return_value=_perfis(2)
    ) as mock_gerar, patch("boto3.client"):
        handler.lambda_handler(payload, None)

    args, kwargs = mock_gerar.call_args
    assert args[2] == "produto de teste"
    assert kwargs["perfil_grupo"] == "gerar personas de teste"
    assert kwargs["resumo_grupo"] == "resumo"
    assert kwargs["nome_grupo"] == "nome"


def test_sem_contexto_digitado_usa_o_resumo_e_job_antigo_segue_valido(mock_redis_client):
    payload = {**_payload(), "contexto_produto": None,
               "resumo_contexto_produto": "resumo do contexto"}
    with patch.object(redis_job_store, "criar_plano", return_value=True), patch.object(
        handler, "gerar_perfis_basicos", return_value=_perfis(2)
    ) as mock_gerar, patch("boto3.client"):
        handler.lambda_handler(payload, None)
        handler.lambda_handler(_payload(), None)  # job sem os campos novos

    primeiro, segundo = mock_gerar.call_args_list
    assert primeiro.args[2] == "resumo do contexto"
    assert segundo.kwargs["resumo_grupo"] is None
    # Sem `nome_grupo`, vale o grupo do job.
    assert segundo.kwargs["nome_grupo"] == "grupo-x"
