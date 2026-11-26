"""Gera uma persona real e confere seu consumo no PostgreSQL local de teste."""

from __future__ import annotations

import asyncio
import base64
import json
from collections import defaultdict

import httpx
import psycopg2
from psycopg2.extras import RealDictCursor


API_URL = "http://127.0.0.1:5802"
DATABASE_URL = "postgresql://aira:aira@localhost:5432/aira_app_test"
HEADERS = {
    "x-user-sub": "local-diogo",
    "x-user-email": "diogo.miranda@mjv.com.br",
    "x-app-roles": "mjv-admin",
    "x-customer-id": "00000000-0000-0000-0000-000000000001",
}
PAYLOAD = {
    "quantidade": 1,
    "instrucoes": "Crie uma pessoa brasileira adulta que compra cafe especial para consumo em casa.",
    "contexto_produto": "Servico de assinatura mensal de cafe especial.",
}
EXPECTED_OPERATIONS = {
    "persona_profiles",
    "persona_narrative",
    "persona_personality_axioms",
    "persona_knowledge_ignorance",
    "persona_anchors_media",
    "persona_summary",
}


def ticket_jti(ticket: str) -> str:
    """Extrai do ticket o correlation ID usado no ledger."""
    payload = ticket.split(".")[1]
    payload += "=" * (-len(payload) % 4)
    return json.loads(base64.urlsafe_b64decode(payload))["jti"]


def load_usage(correlation_id: str) -> list[dict]:
    """Consulta os eventos de consumo da geracao."""
    with psycopg2.connect(DATABASE_URL) as connection:
        with connection.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(
                """
                SELECT
                    operation,
                    input_tokens,
                    output_tokens,
                    cached_tokens,
                    cache_write_tokens,
                    reasoning_tokens,
                    total_tokens
                FROM llm_usage_events
                WHERE correlation_id = %s
                ORDER BY occurred_at
                """,
                (correlation_id,),
            )
            return [dict(row) for row in cursor.fetchall()]


def validate(events: list[dict], rows: list[dict]) -> dict:
    """Valida conclusao, etapas e aritmetica do ledger."""
    if not events or events[-1].get("tipo") != "concluido":
        raise RuntimeError("A geracao nao terminou como concluida.")
    if events[-1].get("quantidade") != 1:
        raise RuntimeError("A geracao nao persistiu exatamente uma persona.")
    if any(event.get("sub_etapa") == "erro" for event in events):
        raise RuntimeError("Uma etapa da persona falhou.")

    operations = {row["operation"] for row in rows}
    missing = EXPECTED_OPERATIONS - operations
    if missing:
        raise RuntimeError(f"Operacoes ausentes: {', '.join(sorted(missing))}")

    totals = defaultdict(int)
    by_operation: dict[str, dict[str, int]] = {}
    for row in rows:
        operation = by_operation.setdefault(
            row["operation"],
            {
                "calls": 0,
                "input_tokens": 0,
                "output_tokens": 0,
                "cached_tokens": 0,
                "cache_write_tokens": 0,
                "reasoning_tokens": 0,
                "total_tokens": 0,
            },
        )
        operation["calls"] += 1
        totals["calls"] += 1
        for field in (
            "input_tokens",
            "output_tokens",
            "cached_tokens",
            "cache_write_tokens",
            "reasoning_tokens",
            "total_tokens",
        ):
            value = row[field] or 0
            operation[field] += value
            totals[field] += value

    return {
        "correlation_id": events[-1].get("correlation_id"),
        "persona": events[-1]["personas"][0],
        "operations": by_operation,
        "totals": dict(totals),
    }


async def main() -> None:
    """Executa uma unica geracao real e imprime o relatorio."""
    timeout = httpx.Timeout(900)
    async with httpx.AsyncClient(timeout=timeout) as client:
        ticket_response = await client.post(
            f"{API_URL}/personas/gerar-direto/ticket",
            headers=HEADERS,
            json=PAYLOAD,
        )
        ticket_response.raise_for_status()
        ticket = ticket_response.json()["ticket"]
        correlation_id = ticket_jti(ticket)

        events = []
        async with client.stream(
            "GET",
            f"{API_URL}/personas/gerar-direto/stream",
            params={"ticket": ticket},
        ) as response:
            response.raise_for_status()
            async for line in response.aiter_lines():
                if not line.startswith("data: "):
                    continue
                event = json.loads(line[6:])
                events.append(event)
                if event.get("tipo") in {"concluido", "erro"}:
                    break

    report = validate(events, load_usage(correlation_id))
    report["correlation_id"] = correlation_id
    print(json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True))


if __name__ == "__main__":
    asyncio.run(main())
