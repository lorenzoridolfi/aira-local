"""
Testes de `redis_job_store` — operações atômicas de escrita no Redis usadas
pelas lambdas `aira-persona-orchestration`/`aira-persona-generate`.

Usa `fakeredis` (Redis fake em memória, mesma API do `redis-py`) para exercer
o comportamento real de `HSETNX`/`HINCRBY`/`HSET`/`EXPIRE` sem precisar de um
Redis de verdade.

Cobre os cenários exigidos por T5 (tasks.md):
  - criação idempotente do plano (2ª chamada com mesmo job_id é NO-OP)
  - decremento de `pendentes` até 0 e além (documentado: não clampa)
  - escrita concorrente simulada (2 personas do mesmo job não se afetam)
  - TTL de 24h aplicado nas chaves de meta e de persona
  - atualização parcial de progresso (só os campos informados são escritos)
  - serialização de `dados_completos` como JSON + marcação de `concluido`
"""
from __future__ import annotations

import json

import fakeredis
import pytest

from redis_job_store import (
    JOB_TTL_SECONDS,
    atualizar_progresso_persona,
    criar_plano,
    decrementar_pendentes,
    marcar_job_concluido,
    salvar_dados_persona,
)


@pytest.fixture
def redis_client():
    return fakeredis.FakeStrictRedis(decode_responses=True)


def test_criar_plano_cria_meta_e_personas_pendentes(redis_client):
    criado = criar_plano(
        "job-1",
        total_personas=3,
        grupo="Grupo A",
        grupo_id="grupo-uuid",
        user_id="user-1",
        contexto_produto="app de delivery",
        redis_client=redis_client,
    )

    assert criado is True

    meta = redis_client.hgetall("persona_job:job-1:meta")
    assert meta["status"] == "planejado"
    assert meta["total_personas"] == "3"
    assert meta["pendentes"] == "3"
    assert meta["grupo"] == "Grupo A"
    assert meta["grupo_id"] == "grupo-uuid"
    assert meta["user_id"] == "user-1"
    assert meta["contexto_produto"] == "app de delivery"
    assert "criado_em" in meta

    for indice in range(3):
        persona = redis_client.hgetall(f"persona_job:job-1:persona:{indice}")
        assert persona["status"] == "pendente"


def test_criar_plano_idempotente_segunda_chamada_nao_recria(redis_client):
    primeira = criar_plano(
        "job-2", 2, "Grupo A", "gid", "user-1", "ctx", redis_client=redis_client
    )
    segunda = criar_plano(
        "job-2",
        total_personas=99,
        grupo="Outro Grupo",
        grupo_id="outro-gid",
        user_id="outro-user",
        contexto_produto="outro contexto",
        redis_client=redis_client,
    )

    assert primeira is True
    assert segunda is False

    meta = redis_client.hgetall("persona_job:job-2:meta")
    assert meta["total_personas"] == "2"
    assert meta["grupo"] == "Grupo A"
    assert meta["user_id"] == "user-1"

    # não recriou/alterou as personas originais
    assert redis_client.exists("persona_job:job-2:persona:0")
    assert redis_client.exists("persona_job:job-2:persona:1")
    assert not redis_client.exists("persona_job:job-2:persona:2")


def test_criar_plano_aplica_ttl_de_24h(redis_client):
    criar_plano(
        "job-ttl", 1, "Grupo", "gid", "user", "ctx", redis_client=redis_client
    )

    ttl_meta = redis_client.ttl("persona_job:job-ttl:meta")
    ttl_persona = redis_client.ttl("persona_job:job-ttl:persona:0")

    assert 0 < ttl_meta <= JOB_TTL_SECONDS
    assert 0 < ttl_persona <= JOB_TTL_SECONDS


def test_decrementar_pendentes_ate_zero(redis_client):
    criar_plano(
        "job-3", 2, "Grupo", "gid", "user", "ctx", redis_client=redis_client
    )

    primeiro = decrementar_pendentes("job-3", redis_client=redis_client)
    segundo = decrementar_pendentes("job-3", redis_client=redis_client)

    assert primeiro == 1
    assert segundo == 0


def test_decrementar_pendentes_alem_de_zero_fica_negativo(redis_client):
    """Comportamento documentado: não há clamp em 0 — decrementar além do
    número de personas do job (uso fora do fluxo normal) deixa o contador
    negativo, sem lançar exceção."""
    criar_plano(
        "job-4", 1, "Grupo", "gid", "user", "ctx", redis_client=redis_client
    )

    decrementar_pendentes("job-4", redis_client=redis_client)
    alem = decrementar_pendentes("job-4", redis_client=redis_client)

    assert alem == -1


def test_marcar_job_concluido_atualiza_status_do_meta(redis_client):
    criar_plano(
        "job-concluido", 1, "Grupo", "gid", "user", "ctx", redis_client=redis_client
    )

    marcar_job_concluido("job-concluido", redis_client=redis_client)

    meta = redis_client.hgetall("persona_job:job-concluido:meta")
    assert meta["status"] == "concluido"
    assert redis_client.ttl("persona_job:job-concluido:meta") > 0


def test_atualizar_progresso_persona_isola_outras_personas_do_job(redis_client):
    criar_plano(
        "job-5", 2, "Grupo", "gid", "user", "ctx", redis_client=redis_client
    )

    atualizar_progresso_persona(
        "job-5",
        0,
        status="em_andamento",
        sub_etapa="narrativa",
        progresso_percentual=40,
        redis_client=redis_client,
    )

    persona_0 = redis_client.hgetall("persona_job:job-5:persona:0")
    persona_1 = redis_client.hgetall("persona_job:job-5:persona:1")

    assert persona_0["status"] == "em_andamento"
    assert persona_0["sub_etapa"] == "narrativa"
    # persona 1 permanece intocada (escrita concorrente simulada)
    assert persona_1["status"] == "pendente"
    assert persona_1["sub_etapa"] == ""


def test_atualizar_progresso_persona_so_escreve_campos_informados(redis_client):
    criar_plano(
        "job-6", 1, "Grupo", "gid", "user", "ctx", redis_client=redis_client
    )

    atualizar_progresso_persona(
        "job-6", 0, status="em_andamento", nome="Fulano", redis_client=redis_client
    )
    # segunda chamada não informa `nome` -> não deve apagar o valor já salvo
    atualizar_progresso_persona(
        "job-6",
        0,
        status="em_andamento",
        sub_etapa="conhecimento",
        redis_client=redis_client,
    )

    persona = redis_client.hgetall("persona_job:job-6:persona:0")
    assert persona["nome"] == "Fulano"
    assert persona["sub_etapa"] == "conhecimento"


def test_salvar_dados_persona_serializa_json_e_marca_concluido(redis_client):
    criar_plano(
        "job-7", 1, "Grupo", "gid", "user", "ctx", redis_client=redis_client
    )
    dados = {"nome": "Fulano", "idade": 30, "tracos": ["a", "b"]}

    salvar_dados_persona("job-7", 0, dados, redis_client=redis_client)

    persona = redis_client.hgetall("persona_job:job-7:persona:0")
    assert persona["status"] == "concluido"
    assert json.loads(persona["dados_completos"]) == dados
