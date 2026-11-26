"""Operações atômicas de escrita no Redis usadas pelas lambdas de persona.

Este módulo é o "lado das lambdas" do schema de chaves descrito em
`design.md::Data Models` (a api-personas tem sua própria cópia, só leitura,
em `services/persona_job_store.py`). Duas chaves por job:

- ``persona_job:{job_id}:meta`` (Hash): estado agregado do job.
- ``persona_job:{job_id}:persona:{indice}`` (Hash, 1 por persona): estado
  individual de cada persona do lote.

Decisão de TTL: o TTL de 24h (``JOB_TTL_SECONDS``) é **renovado a cada
escrita** (``EXPIRE`` chamado em toda operação que grava em uma chave), em
vez de ser aplicado uma única vez na criação. Isso evita que a chave de uma
persona expire antes da chave `meta` (ou vice-versa) quando o processamento
de um job demora mais do que o esperado, mantendo o comportamento
consistente com "24h desde a última atividade do job".

Decisão de idempotência (``criar_plano``): a chave `meta` é um Hash (não uma
string simples), então o equivalente atômico a ``SET ... NX`` é
``HSETNX`` no campo ``status``. Como ``HSETNX`` só escreve se o campo ainda
não existir, apenas uma invocação concorrente "ganha" a criação do plano;
as demais recebem ``False`` e não tocam em mais nada (nem sobrescrevem o
meta, nem recriam as personas).
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

JOB_TTL_SECONDS = 24 * 60 * 60


def _meta_key(job_id: str) -> str:
    return f"persona_job:{job_id}:meta"


def _persona_key(job_id: str, indice: int) -> str:
    return f"persona_job:{job_id}:persona:{indice}"


def criar_plano(
    job_id: str,
    total_personas: int,
    grupo: str | None,
    grupo_id: str | None,
    user_id: str | None,
    contexto_produto: str | None,
    *,
    redis_client: Any,
) -> bool:
    """Cria o plano do job (meta + 1 hash `pendente` por persona).

    Idempotente: se o job já existir (mesmo `job_id`), é NO-OP e retorna
    `False` — nem o meta nem as personas são recriados/sobrescritos. Retorna
    `True` quando este é de fato quem criou o plano (o chamador usa isso
    para decidir se deve fazer o fan-out ou pular por já ter sido feito).
    """
    meta_key = _meta_key(job_id)

    ganhou_criacao = bool(redis_client.hsetnx(meta_key, "status", "planejado"))
    if not ganhou_criacao:
        return False

    criado_em = datetime.now(timezone.utc).isoformat()
    redis_client.hset(
        meta_key,
        mapping={
            "total_personas": total_personas,
            "pendentes": total_personas,
            "progresso_percentual": 0,
            "grupo": grupo or "",
            "grupo_id": grupo_id or "",
            "user_id": user_id or "",
            "contexto_produto": contexto_produto or "",
            "criado_em": criado_em,
        },
    )
    redis_client.expire(meta_key, JOB_TTL_SECONDS)

    for indice in range(total_personas):
        persona_key = _persona_key(job_id, indice)
        redis_client.hset(
            persona_key,
            mapping={
                "status": "pendente",
                "sub_etapa": "",
                "progresso_percentual": 0,
                "nome": "",
                "mensagem_erro": "",
            },
        )
        redis_client.expire(persona_key, JOB_TTL_SECONDS)

    return True


def marcar_job_erro(job_id: str, mensagem_erro: str | None = None, *, redis_client: Any) -> None:
    """Marca o job INTEIRO como `erro` no `meta`, sem tocar nas personas.

    Usado quando a falha ocorre antes do fan-out (ex.: `PersonaCountError` na
    geração dos perfis básicos em `aira-persona-orchestration`) — nesse
    ponto nenhuma chave `:persona:{i}` foi lida por um worker, então não há
    persona individual para marcar; só o `status` agregado do job precisa
    refletir que ele não vai progredir.
    """
    meta_key = _meta_key(job_id)
    mapping: dict[str, Any] = {"status": "erro"}
    if mensagem_erro is not None:
        mapping["mensagem_erro"] = mensagem_erro
    redis_client.hset(meta_key, mapping=mapping)
    redis_client.expire(meta_key, JOB_TTL_SECONDS)


def marcar_job_concluido(job_id: str, *, redis_client: Any) -> None:
    """Marca o `status` agregado do job como `concluido` no `meta`.

    Chamado por `aira-persona-generate` quando `decrementar_pendentes` retorna
    `0` (última persona do job atingiu status terminal — sucesso ou erro,
    tanto faz: `concluido` aqui descreve o *processamento* do job, não que
    todas as personas tenham tido sucesso individualmente). Sem isso,
    `GET /personas/orquestracao/{job_id}/status` reportaria `planejado` para
    sempre, mesmo com o job todo processado (ORCH-11).
    """
    meta_key = _meta_key(job_id)
    redis_client.hset(meta_key, "status", "concluido")
    redis_client.expire(meta_key, JOB_TTL_SECONDS)


def decrementar_pendentes(job_id: str, *, redis_client: Any) -> int:
    """Decrementa atomicamente o contador `pendentes` do job e retorna o valor.

    Usa `HINCRBY` com `-1`, atômico no Redis. Em uso normal (esta função é
    chamada exatamente uma vez por persona terminal, no máximo
    `total_personas` vezes por job), o valor nunca fica negativo. Não há
    clamp em 0: se for chamada além do esperado, o contador fica negativo —
    isso é intencional (mantém a função simples/sem estado extra) e sinaliza
    um bug de chamada duplicada caso ocorra.
    """
    meta_key = _meta_key(job_id)
    valor = redis_client.hincrby(meta_key, "pendentes", -1)
    redis_client.expire(meta_key, JOB_TTL_SECONDS)
    return valor


def atualizar_progresso_persona(
    job_id: str,
    indice: int,
    status: str,
    sub_etapa: str | None = None,
    progresso_percentual: float | None = None,
    nome: str | None = None,
    mensagem_erro: str | None = None,
    *,
    redis_client: Any,
) -> None:
    """Atualiza a hash de UMA persona do job, sem tocar nas demais.

    Só os campos informados (não-`None`) são escritos, além de `status`
    (sempre obrigatório).
    """
    persona_key = _persona_key(job_id, indice)
    mapping: dict[str, Any] = {"status": status}
    if sub_etapa is not None:
        mapping["sub_etapa"] = sub_etapa
    if progresso_percentual is not None:
        mapping["progresso_percentual"] = progresso_percentual
    if nome is not None:
        mapping["nome"] = nome
    if mensagem_erro is not None:
        mapping["mensagem_erro"] = mensagem_erro

    redis_client.hset(persona_key, mapping=mapping)
    redis_client.expire(persona_key, JOB_TTL_SECONDS)


def salvar_dados_persona(
    job_id: str,
    indice: int,
    dados_completos: dict,
    *,
    redis_client: Any,
) -> None:
    """Serializa `dados_completos` como JSON e marca a persona como concluída."""
    persona_key = _persona_key(job_id, indice)
    redis_client.hset(
        persona_key,
        mapping={
            "status": "concluido",
            "dados_completos": json.dumps(dados_completos),
        },
    )
    redis_client.expire(persona_key, JOB_TTL_SECONDS)
