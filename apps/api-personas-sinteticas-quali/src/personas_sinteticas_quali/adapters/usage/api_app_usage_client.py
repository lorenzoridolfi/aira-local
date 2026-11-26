"""Publicacao fail-open de consumo LLM no endpoint interno do api-app.

Fail-open significa que uma falha aqui NAO derruba a geracao — e foi exatamente
por isso que o ledger ficou onze dias sem receber evento enquanto a geracao rodava
normal: nenhum sintoma, so um `logger.error` dentro de um container. Por isso todo
descarte passa por `_perder`, que alem de logar CONTA, e os contadores sao legiveis
de fora por `GET /personas/interno/llm-usage/stats`.

Tres defesas, nesta ordem, para que medir custo nunca custe a geracao:

1. **Retry com backoff** — timeout, erro de conexao e 5xx sao transitorios. Com 12
   operacoes medidas e uma pesquisa de 20 personas passando de 20 publicacoes, a
   perda por blip de rede deixa de ser desprezivel (D-03).
2. **Circuit breaker** — o retry sozinho transformaria "api-app fora do ar" em ~3 s
   de latencia POR chamada LLM. Depois de 5 falhas seguidas o circuito abre e as
   publicacoes seguintes viram no-op por 30 s.
3. **Conexao compartilhada** — um `AsyncClient` por evento pagava handshake TCP/TLS
   em cada publicacao. O cliente e criado sob demanda e fechado no shutdown.

`publish` nunca levanta.
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Awaitable, Callable, Optional

import httpx

from personas_sinteticas_quali.ports import LLMCallContext, LLMUsage
from personas_sinteticas_quali.ports.llm import (
    MOTIVO_CIRCUITO_ABERTO,
    MOTIVO_ERRO_5XX,
    MOTIVO_ERRO_DE_REDE,
    MOTIVO_EXCECAO,
    MOTIVO_REJEITADO_4XX,
)

logger = logging.getLogger(__name__)

# Tentativas totais e espera ANTES da 2a e da 3a. Somam 1 s de backoff no pior
# caso — abaixo do que o usuario percebe numa geracao que ja leva dezenas de
# segundos, e o breaker impede que esse pior caso se repita.
TENTATIVAS_MAX = 3
BACKOFF_SEGUNDOS = (0.25, 0.75)

# Depois de 5 falhas consecutivas o api-app e tratado como indisponivel por 30 s.
FALHAS_PARA_ABRIR = 5
JANELA_ABERTO_SEGUNDOS = 30.0

_STATUS_OK = frozenset({200, 201})



class ApiAppUsageClient:
    """Envia eventos idempotentes de consumo ao api-app.

    O endpoint e idempotente por `event_key`, entao reenviar um evento que na
    verdade chegou e seguro: o api-app deduplica.
    """

    def __init__(
        self,
        base_url: str,
        *,
        timeout: float = 2.0,
        sleep: Optional[Callable[[float], Awaitable[None]]] = None,
        monotonic: Optional[Callable[[], float]] = None,
    ) -> None:
        """Inicializa o cliente interno.

        Args:
            base_url: URL base do api-app.
            timeout: Timeout de CADA tentativa, em segundos.
            sleep: Injecao do backoff (os testes passam um no-op).
            monotonic: Injecao do relogio do breaker (os testes controlam o tempo).
        """
        self._url = f"{base_url.rstrip('/')}/internal/llm-usage"
        self._timeout = timeout
        self._sleep = sleep or asyncio.sleep
        self._monotonic = monotonic or time.monotonic
        self._client: Optional[httpx.AsyncClient] = None
        self._falhas_consecutivas = 0
        self._aberto_ate: float = 0.0
        # Contadores do processo. Zeram no restart de proposito: servem para
        # detectar perda EM CURSO; auditoria historica e a propria tabela.
        self._publicados = 0
        self._deduplicados = 0
        self._perdidos: dict[str, int] = {}

    # --- ciclo de vida -------------------------------------------------------

    def _get_client(self) -> httpx.AsyncClient:
        """Devolve o cliente compartilhado, criando-o na primeira publicacao."""
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(timeout=self._timeout)
        return self._client

    async def aclose(self) -> None:
        """Fecha a conexao compartilhada. Chamado no shutdown do app."""
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()
        self._client = None

    # --- contabilizacao ------------------------------------------------------

    def _perder(
        self,
        motivo: str,
        *,
        event_key: str = "",
        correlation_id: str = "",
        operation: str = "",
        detalhe: object = "",
    ) -> None:
        """Contabiliza e loga UM evento descartado.

        Ponto unico de saida de todo descarte: um `return` novo que nao passe por
        aqui volta a perder evento em silencio, que e o defeito que esta classe
        existe para nao repetir.

        Args:
            motivo: Uma das constantes `MOTIVO_*`.
            event_key: Chave do evento, quando ja foi montado.
            correlation_id: Correlacao da geracao, quando ha contexto.
            operation: Etapa de negocio, quando ha contexto.
            detalhe: Complemento livre (status HTTP, excecao, modelo).
        """
        self._perdidos[motivo] = self._perdidos.get(motivo, 0) + 1
        logger.error(
            "usage_event_lost motivo=%s event_key=%s correlation_id=%s operation=%s detalhe=%s",
            motivo,
            event_key,
            correlation_id,
            operation,
            detalhe,
        )

    def registrar_descarte(
        self,
        motivo: str,
        *,
        correlation_id: str = "",
        operation: str = "",
        detalhe: object = "",
    ) -> None:
        """Contabiliza um descarte ocorrido ANTES do sink (no adapter do LLM).

        Sem isto, um evento perdido por falta de contexto ou por resposta sem
        `usage` nao apareceria em contador nenhum — a perda mais silenciosa das
        nove, porque nem chega a virar requisicao.
        """
        self._perder(
            motivo,
            correlation_id=correlation_id,
            operation=operation,
            detalhe=detalhe,
        )

    def estatisticas(self) -> dict[str, object]:
        """Snapshot legivel dos contadores, para a rota interna de diagnostico."""
        return {
            "destino": self._url,
            "circuito_aberto": self._circuito_aberto(),
            "falhas_consecutivas": self._falhas_consecutivas,
            "publicados": self._publicados,
            "deduplicados": self._deduplicados,
            "perdidos": dict(self._perdidos),
            "perdidos_total": sum(self._perdidos.values()),
        }

    # --- circuit breaker -----------------------------------------------------

    def _circuito_aberto(self) -> bool:
        """True enquanto a janela de indisponibilidade nao expirou."""
        return self._monotonic() < self._aberto_ate

    def _registrar_sucesso(self) -> None:
        """Sucesso zera o contador e fecha o circuito (half-open que deu certo)."""
        self._falhas_consecutivas = 0
        self._aberto_ate = 0.0

    def _registrar_falha(self, event_key: str) -> None:
        """Contabiliza a falha e abre o circuito ao atingir o limite."""
        self._falhas_consecutivas += 1
        if self._falhas_consecutivas >= FALHAS_PARA_ABRIR:
            self._aberto_ate = self._monotonic() + JANELA_ABERTO_SEGUNDOS
            logger.error(
                "usage_circuit_open falhas=%d janela_s=%.0f event_key=%s",
                self._falhas_consecutivas,
                JANELA_ABERTO_SEGUNDOS,
                event_key,
            )

    # --- publicacao ----------------------------------------------------------

    async def publish(self, context: LLMCallContext, usage: LLMUsage) -> None:
        """Publica um evento sem interromper a geracao em caso de falha.

        Args:
            context: Identidade da geracao e operacao.
            usage: Tokens informados pelo provedor.
        """
        if self._circuito_aberto():
            self._perder(
                MOTIVO_CIRCUITO_ABERTO,
                event_key=usage.event_key,
                correlation_id=context.correlation_id,
                operation=context.operation,
                detalhe=f"falhas={self._falhas_consecutivas}",
            )
            return

        payload = {
            "event_key": usage.event_key,
            "provider_response_id": usage.provider_response_id,
            "tenant_id": context.tenant_id,
            "user_id": context.user_id,
            "correlation_id": context.correlation_id,
            "operation": context.operation,
            "provider": usage.provider,
            "model": usage.model,
            "input_tokens": usage.input_tokens,
            "output_tokens": usage.output_tokens,
            "cached_tokens": usage.cached_tokens,
            "cache_write_tokens": usage.cache_write_tokens,
            "reasoning_tokens": usage.reasoning_tokens,
            "total_tokens": usage.total_tokens,
            "occurred_at": usage.occurred_at.isoformat(),
        }

        for tentativa in range(TENTATIVAS_MAX):
            try:
                response = await self._get_client().post(self._url, json=payload)
            except httpx.HTTPError as exc:
                if await self._esperar_ou_desistir(tentativa):
                    continue
                self._perder(
                    MOTIVO_ERRO_DE_REDE,
                    event_key=usage.event_key,
                    correlation_id=context.correlation_id,
                    operation=context.operation,
                    detalhe=f"tentativas={TENTATIVAS_MAX} error={exc}",
                )
                self._registrar_falha(usage.event_key)
                return
            except Exception as exc:  # nunca deixa a medicao derrubar a geracao
                self._perder(
                    MOTIVO_EXCECAO,
                    event_key=usage.event_key,
                    correlation_id=context.correlation_id,
                    operation=context.operation,
                    detalhe=exc,
                )
                self._registrar_falha(usage.event_key)
                return

            if response.status_code in _STATUS_OK:
                self._registrar_sucesso()
                self._contabilizar_aceite(response)
                return

            # 4xx e o api-app dizendo que o PAYLOAD esta errado (tenant inexistente,
            # total inconsistente) — reenviar o mesmo payload daria a mesma resposta.
            # Desiste na hora, conta e NAO mexe no breaker: um 4xx prova que o
            # api-app esta de pe. Contar como falha de transporte abriria o circuito
            # por causa de um tenant ruim e derrubaria a medicao dos OUTROS tenants
            # por 30 s — trocar um evento perdido por dezenas.
            if response.status_code < 500:
                self._perder(
                    MOTIVO_REJEITADO_4XX,
                    event_key=usage.event_key,
                    correlation_id=context.correlation_id,
                    operation=context.operation,
                    detalhe=f"status={response.status_code} corpo={_corpo_curto(response)}",
                )
                return

            if await self._esperar_ou_desistir(tentativa):
                continue

            self._perder(
                MOTIVO_ERRO_5XX,
                event_key=usage.event_key,
                correlation_id=context.correlation_id,
                operation=context.operation,
                detalhe=f"status={response.status_code} tentativas={TENTATIVAS_MAX}",
            )
            self._registrar_falha(usage.event_key)
            return

    def _contabilizar_aceite(self, response: httpx.Response) -> None:
        """Separa evento NOVO de evento deduplicado, pelo CORPO da resposta.

        Nao pelo status: o contrato documentado e 201=criado / 200=duplicado, mas o
        api-app em execucao respondeu 200 tambem numa criacao (medido em 15/09/2026,
        contra um `dist` do dia). O corpo `{"created": bool}` e a fonte confiavel, e
        independe de o Nest sobrescrever o status do handler. Corpo ilegivel conta
        como publicado — o evento foi aceito, que e o que importa.
        """
        try:
            criado = bool(response.json().get("created", True))
        except Exception:
            criado = True
        if criado:
            self._publicados += 1
        else:
            self._deduplicados += 1

    async def _esperar_ou_desistir(self, tentativa: int) -> bool:
        """Dorme o backoff da próxima tentativa; False quando não há mais.

        Args:
            tentativa: Índice 0-based da tentativa que acabou de falhar.

        Returns:
            True se ainda cabe outra tentativa (já esperou o backoff).
        """
        if tentativa >= TENTATIVAS_MAX - 1:
            return False
        await self._sleep(BACKOFF_SEGUNDOS[tentativa])
        return True


def _corpo_curto(response: httpx.Response, limite: int = 200) -> str:
    """Primeiros bytes do corpo da rejeicao, para o log dizer POR QUE foi rejeitado.

    Sem isto, `status=404` nao distingue "tenant inexistente" de "rota errada" — e
    foi um 404 desses que a versao anterior engoliu por onze dias. Truncado, porque
    o log nao e lugar de corpo inteiro.
    """
    try:
        return response.text[:limite].replace("\n", " ")
    except Exception:
        return "<corpo ilegivel>"


# --- singleton do processo ----------------------------------------------------
# O breaker so protege se o estado for compartilhado: um cliente por requisicao
# reiniciaria o contador de falhas a cada geracao e o circuito nunca abriria. A
# conexao HTTP viaja junto, pelo mesmo motivo.

_cliente_singleton: Optional[ApiAppUsageClient] = None


def get_usage_client(base_url: str) -> ApiAppUsageClient:
    """Devolve o cliente do processo, recriando-o se a URL base mudar.

    Args:
        base_url: URL base do api-app vinda das settings.

    Returns:
        Instancia unica por processo.
    """
    global _cliente_singleton
    url = f"{base_url.rstrip('/')}/internal/llm-usage"
    if _cliente_singleton is None or _cliente_singleton._url != url:
        _cliente_singleton = ApiAppUsageClient(base_url)
    return _cliente_singleton


async def close_usage_client() -> None:
    """Fecha o cliente do processo. Idempotente; chamado no shutdown."""
    global _cliente_singleton
    if _cliente_singleton is not None:
        await _cliente_singleton.aclose()
        _cliente_singleton = None
