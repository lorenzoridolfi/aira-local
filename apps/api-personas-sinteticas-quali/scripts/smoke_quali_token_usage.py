"""Roda uma pesquisa qualitativa real e confere seu consumo no PostgreSQL local.

Irmao de `smoke_persona_token_usage.py`, para o outro lado do servico: enquanto
aquele cobre as sete etapas de geracao de persona, este cobre as cinco etapas
qualitativas e a pergunta que a feature existe para responder — **quanto custou
esta pesquisa**:

    SELECT SUM(total_tokens) FROM llm_usage_events WHERE correlation_id = <entrevista_id>

O que se confere aqui e que essa query basta: as CINCO etapas — roteiro
incluido — caem num `correlation_id` so, sem join e sem coluna de ponte. O id
nasce em `POST /personas/pesquisas/setup`, agrega as regeracoes do roteiro e e
adotado como `entrevista_id` quando a pesquisa comeca.

Confere tambem o fim de vida da chave: no fim da sintese geral,
`pesquisa_setup:{id}` ja nao existe no Redis — o TTL de 7 dias e rede de
seguranca, nao o mecanismo de limpeza.

Pre-requisitos: api-personas-sinteticas-quali, api-app e os dois Postgres locais
no ar, e ao menos uma persona salva para o usuario do header.

Uso:
    python scripts/smoke_quali_token_usage.py
"""

from __future__ import annotations

import asyncio
import json
from collections import defaultdict

import httpx
import psycopg2
from psycopg2.extras import RealDictCursor


API_URL = "http://127.0.0.1:5802"
# Banco do api-app — e onde vive o ledger `llm_usage_events`.
LEDGER_DATABASE_URL = "postgresql://aira:aira@localhost:5432/aira_app_test"
# Banco deste servico — e onde vive `personas.entrevistas`.
PERSONAS_DATABASE_URL = "postgresql://aira:aira@localhost:5432/aira_personas"
REDIS_HOST = "localhost"
REDIS_PORT = 6379
HEADERS = {
    "x-user-sub": "local-diogo",
    "x-user-email": "diogo.miranda@mjv.com.br",
    "x-app-roles": "mjv-admin",
    "x-customer-id": "00000000-0000-0000-0000-000000000001",
}

OBJETIVO = "Entender como pessoas escolhem cafe especial para consumo em casa."
MAX_PERSONAS = 2

# As CINCO etapas, sob um id so. `quali_questionnaire` entrou nesta lista com a
# feature `quali-correlation-id-unico`: antes dela o roteiro caia num
# `correlation_id` proprio e a conferencia exigia duas consultas.
EXPECTED_OPERATIONS = {
    "quali_questionnaire",
    "quali_interview_persona",
    "quali_synthesis_block",
    "quali_synthesis_question",
    "quali_synthesis_overall",
}


def load_usage(database_url: str, correlation_id: str) -> list[dict]:
    """Consulta os eventos de consumo de uma correlacao."""
    with psycopg2.connect(database_url) as connection:
        with connection.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                """
                SELECT operation, input_tokens, output_tokens, total_tokens
                FROM llm_usage_events
                WHERE correlation_id = %s
                ORDER BY occurred_at
                """,
                (correlation_id,),
            )
            return [dict(row) for row in cursor.fetchall()]


def entrevista_existe(entrevista_id: str) -> bool:
    """Confirma que o id adotado virou mesmo a PK da entrevista."""
    with psycopg2.connect(PERSONAS_DATABASE_URL) as connection:
        with connection.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                "SELECT id FROM personas.entrevistas WHERE id = %s", (entrevista_id,)
            )
            return cursor.fetchone() is not None


def chave_de_setup_viva(pesquisa_id: str) -> bool | None:
    """A chave `pesquisa_setup:{id}` sobreviveu ao fim da pesquisa?

    Deve ser `False`: o `finally` do stream a apaga quando a sintese geral
    fecha. `True` aqui significa que o encerramento nao rodou, e a chave so vai
    sumir pelo TTL de 7 dias. `None` = Redis inalcancavel, nada a concluir.
    """
    try:
        import redis

        cliente = redis.Redis(host=REDIS_HOST, port=REDIS_PORT, socket_timeout=2)
        return bool(cliente.exists(f"pesquisa_setup:{pesquisa_id}"))
    except Exception:
        return None


def agregar(rows: list[dict]) -> dict:
    """Agrupa os eventos por operacao e soma os tokens."""
    por_operacao: dict[str, dict[str, int]] = {}
    totais: dict[str, int] = defaultdict(int)
    for row in rows:
        alvo = por_operacao.setdefault(
            row["operation"],
            {"calls": 0, "input_tokens": 0, "output_tokens": 0, "total_tokens": 0},
        )
        alvo["calls"] += 1
        totais["calls"] += 1
        for campo in ("input_tokens", "output_tokens", "total_tokens"):
            valor = row[campo] or 0
            alvo[campo] += valor
            totais[campo] += valor
    return {"por_operacao": por_operacao, "totais": dict(totais)}


def validar(pesquisa_id: str, entrevista_id: str | None, rows: list[dict]) -> None:
    """Falha alto quando a pesquisa nao terminou, faltou etapa ou o id se partiu."""
    if not entrevista_id:
        raise RuntimeError("O stream nao emitiu o evento `iniciada` com entrevista_id.")
    if entrevista_id != pesquisa_id:
        raise RuntimeError(
            f"O `pesquisa_id` {pesquisa_id} nao foi adotado — a entrevista nasceu "
            f"como {entrevista_id}. O custo do roteiro ficou num id separado. "
            "Cheque o Redis e o log `pesquisa_id_rejeitado` do servico."
        )
    if not rows:
        raise RuntimeError(
            f"Nenhum evento de consumo para correlation_id={entrevista_id}. "
            "A pesquisa rodou fora do escopo de medicao."
        )
    ausentes = EXPECTED_OPERATIONS - {row["operation"] for row in rows}
    if ausentes:
        raise RuntimeError(f"Operacoes ausentes: {", ".join(sorted(ausentes))}")


async def main() -> None:
    """Roda roteiro + pesquisa real e imprime o relatorio de consumo."""
    timeout = httpx.Timeout(1800)

    async with httpx.AsyncClient(timeout=timeout) as client:
        personas = (
            await client.get(f"{API_URL}/personas", headers=HEADERS)
        ).raise_for_status().json()
        persona_ids = [p["id"] for p in personas][:MAX_PERSONAS]
        if not persona_ids:
            raise RuntimeError("Nenhuma persona salva para o usuario do header.")

        # O id nasce aqui, no servidor, ANTES do roteiro — e essa inversao que
        # permite Q1 compartilhar o `correlation_id` das outras quatro etapas.
        pesquisa_id = (
            await client.post(
                f"{API_URL}/personas/pesquisas/setup",
                headers=HEADERS,
                json={"grupo_id": "smoke"},
            )
        ).raise_for_status().json()["pesquisa_id"]

        roteiro = (
            await client.post(
                f"{API_URL}/personas/questionarios/gerar",
                headers=HEADERS,
                json={"objetivo": OBJETIVO, "pesquisa_id": pesquisa_id},
            )
        ).raise_for_status().json()

        entrevista_id = None
        eventos = []
        async with client.stream(
            "POST",
            f"{API_URL}/personas/entrevistas/v2/gerar",
            headers=HEADERS,
            json={
                "nome": "Smoke quali",
                "objetivo": OBJETIVO,
                "questionario": roteiro,
                "persona_ids": persona_ids,
                "pesquisa_id": pesquisa_id,
            },
        ) as response:
            response.raise_for_status()
            async for line in response.aiter_lines():
                if not line.startswith("data: "):
                    continue
                evento = json.loads(line[6:])
                eventos.append(evento)
                if evento.get("type") == "iniciada":
                    entrevista_id = evento.get("entrevista_id")
                if evento.get("type") in {"resultado", "error"}:
                    break

    # UMA consulta, um id: e a pergunta que a feature existe para responder.
    rows_pesquisa = load_usage(LEDGER_DATABASE_URL, entrevista_id or "")
    validar(pesquisa_id, entrevista_id, rows_pesquisa)

    relatorio = {
        "pesquisa_id": pesquisa_id,
        "entrevista_id": entrevista_id,
        "id_unico": entrevista_id == pesquisa_id,
        "entrevista_persistida": entrevista_existe(pesquisa_id),
        # Esperado: False. A chave morre no fim da pesquisa, nao pelo TTL.
        "chave_de_setup_viva": chave_de_setup_viva(pesquisa_id),
        "pesquisa": agregar(rows_pesquisa),
        "personas_entrevistadas": len(persona_ids),
        "ultimo_evento": eventos[-1].get("type") if eventos else None,
    }
    print(json.dumps(relatorio, ensure_ascii=False, indent=2, sort_keys=True))


if __name__ == "__main__":
    asyncio.run(main())
