"""Publicação do consumo observado, limitada ao encerramento da Lambda."""

import asyncio
import json
import logging
import traceback

import httpx
from omegaconf import DictConfig

LOGGER = logging.getLogger(__name__)


class Publisher:
    """Publica eventos e mantém somente o circuito entre invocações quentes."""

    def __init__(self) -> None:
        """Inicializa o circuito fechado."""
        self.failures = 0
        self.open_until = 0.0

    async def publish(
        self, events: list[dict[str, object]], url: str, policy: DictConfig,
        budget: float, owner: str, request_ids: list[str],
    ) -> None:
        """Envia os eventos e registra o destino de cada um, dentro do prazo.

        Args:
            events: Metadados observados nesta invocação.
            url: URL completa do ledger.
            policy: Política Hydra de publicação.
            budget: Saldo total em segundos.
            owner: Identidade AWS da invocação.
            request_ids: Identidades reais dos pedidos da invocação.
        """
        loop = asyncio.get_running_loop()
        deadline = loop.time() + budget
        completed = delivered = attempts = 0

        def record(
            event: dict[str, object], reason: str, status: int | str | None,
        ) -> None:
            """Registra a decisão terminal de envio sem conteúdo privado."""
            nonlocal completed, delivered
            completed += 1
            delivered += int(reason == "delivered")
            print(json.dumps({
                "event": "llm_usage_publication", "aws_request_id": owner,
                "event_key": event["event_key"],
                "correlation_id": event["correlation_id"],
                "operation": event["operation"], "status": status,
                "attempts": attempts, "reason": reason,
            }), flush=True)

        def failed() -> None:
            """Conta uma falha terminal, nunca uma tentativa individual."""
            self.failures += 1
            if self.failures >= policy.failures_to_open:
                self.open_until = loop.time() + policy.open_seconds

        reason = "budget"
        status: int | str | None = None
        try:
            if budget > 0 and events:
                async with asyncio.timeout_at(deadline), httpx.AsyncClient(
                    follow_redirects=False, trust_env=False,
                ) as client:
                    for event in events:
                        attempts = 0
                        status = None
                        if loop.time() >= deadline:
                            break
                        if loop.time() < self.open_until:
                            record(event, "circuit_open", None)
                            continue
                        reason = "attempts_exhausted"
                        for attempt in range(policy.max_attempts):
                            remaining = deadline - loop.time()
                            if remaining <= 0:
                                reason = "budget"
                                break
                            attempts += 1
                            timeout = min(policy.attempt_timeout_seconds, remaining)
                            try:
                                async with asyncio.timeout(timeout):
                                    response = await client.post(url, json=event, timeout=timeout)
                                status = response.status_code
                            except (httpx.TransportError, TimeoutError) as error:
                                status = type(error).__name__
                            else:
                                if status in (200, 201):
                                    reason = "delivered"
                                    break
                                if not 500 <= status < 600:
                                    reason = "rejected"
                                    break
                            if attempt + 1 < policy.max_attempts:
                                delay = policy.backoff_seconds[attempt]
                                if delay >= deadline - loop.time():
                                    reason = "budget"
                                    break
                                await asyncio.sleep(delay)
                        if reason == "delivered":
                            self.failures = 0
                            self.open_until = 0.0
                        elif attempts:
                            failed()
                        record(event, reason, status)
                        attempts = 0
                reason = "budget"
        except TimeoutError:
            reason = "budget"
            status = "TimeoutError"
            if attempts:
                failed()
        except Exception as error:
            reason = "publisher_error"
            status = type(error).__name__
            if attempts:
                failed()
            # Do not include destination response bodies, URL or local variables.
            LOGGER.error("Usage publication failed: %s\n%s", status, "\n".join(
                f'  File "{frame.f_code.co_filename}", line {line}, in {frame.f_code.co_name}'
                for frame, line in traceback.walk_tb(error.__traceback__)
            ))
        finally:
            for event in events[completed:]:
                record(event, reason, status)
                attempts = 0
                status = None
            print(json.dumps({
                "event": "llm_usage_publication_summary", "aws_request_id": owner,
                "request_ids": request_ids, "delivered": delivered,
                "discarded": len(events) - delivered,
            }), flush=True)


PUBLISHER = Publisher()
