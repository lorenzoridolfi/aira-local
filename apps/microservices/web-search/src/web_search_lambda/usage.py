"""Coleta em memória dos metadados de uso de cada papel."""

from datetime import UTC, datetime
from uuid import UUID, uuid4

import httpx

from pesquisa_web.llm import ResponseObserver


class Usage:
    """Retém os metadados de consumo com a identidade do pedido observado."""

    def __init__(self) -> None:
        """Inicializa os eventos exclusivos da invocação."""
        self.events: list[dict[str, object]] = []
        self.identity: dict[str, object] = {}

    def bind(self, request_id: UUID, tenant_id: str, user_id: str) -> None:
        """Vincula a identidade persistida antes de criar os observadores.

        Args:
            request_id: UUID real da pesquisa.
            tenant_id: Tenant persistido no pedido.
            user_id: Subject persistido no pedido.
        """
        user: str | None
        try:
            user = str(UUID(user_id))
        except ValueError:
            user = None
        self.identity = {
            "correlation_id": str(request_id),
            "tenant_id": tenant_id,
            "user_id": user,
        }

    def observer(self, operation: str, model: str) -> ResponseObserver:
        """Liga o papel, deployment e pedido à observação HTTP do motor.

        Args:
            operation: Nome da operação no ledger.
            model: Deployment observado.

        Returns:
            Observador HTTP da resposta.
        """
        identity = self.identity.copy()

        async def observe(response: httpx.Response) -> None:
            """Coleta contagens válidas sem armazenar a resposta privada."""
            try:
                await response.aread()
                payload = response.json()
            except ValueError:
                return
            if not isinstance(payload, dict):
                return
            usage = payload.get("usage")
            if not isinstance(usage, dict):
                return
            incoming = usage.get("prompt_tokens")
            outgoing = usage.get("completion_tokens")
            if (
                not isinstance(incoming, int) or not isinstance(outgoing, int)
                or type(incoming) is not int or type(outgoing) is not int
                or incoming < 0 or outgoing < 0
            ):
                return
            response_id = payload.get("id")
            if not isinstance(response_id, str) or not response_id.strip():
                response_id = None
            event = {
                **identity,
                "operation": operation,
                "provider": "azure",
                "model": model,
                "provider_response_id": response_id,
                "event_key": (
                    f"azure:{response_id}" if response_id else f"azure:call:{uuid4()}"
                ),
                "occurred_at": datetime.now(UTC).isoformat(),
                "input_tokens": incoming,
                "output_tokens": outgoing,
                "total_tokens": incoming + outgoing,
            }
            for section, key, target in (
                ("prompt_tokens_details", "cached_tokens", "cached_tokens"),
                ("prompt_tokens_details", "cache_write_tokens", "cache_write_tokens"),
                ("completion_tokens_details", "reasoning_tokens", "reasoning_tokens"),
            ):
                details = usage.get(section)
                count = details.get(key) if isinstance(details, dict) else None
                if type(count) is int and count >= 0:
                    event[target] = count
            self.events.append(event)
        return observe
