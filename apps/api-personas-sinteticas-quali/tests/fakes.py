"""Dublês compartilhados de teste (LLMClient, e mais adiante UnitOfWork)."""

from __future__ import annotations

from collections import Counter
from typing import Any, Callable, Optional

from personas_sinteticas_quali.application.llm_usage_context import get_llm_call_context
from personas_sinteticas_quali.ports.llm import LLMCallContext


class FakeLLMClient:
    """LLMClient determinístico para testes do motor/serviços (T12–T14).

    - `on_chat(messages)` define a resposta de `chat`;
    - `on_structured(messages, response_model)` devolve a instância validada de
      `structured`. Sem callbacks, `chat` devolve "" e `structured` tenta
      construir o modelo sem argumentos.
    """

    def __init__(
        self,
        *,
        model: str = "gpt-4o",
        reasoning: bool = False,
        on_chat: Optional[Callable[[list], str]] = None,
        on_structured: Optional[Callable[[list, type], Any]] = None,
    ) -> None:
        self.model = model
        self._reasoning = reasoning
        self._on_chat = on_chat
        self._on_structured = on_structured
        self.chat_calls: list[list] = []
        self.structured_calls: list[tuple[list, type]] = []

    def is_reasoning(self) -> bool:
        return self._reasoning

    async def chat(self, messages, **_kw) -> str:
        self.chat_calls.append(messages)
        return self._on_chat(messages) if self._on_chat else ""

    async def structured(self, messages, response_model, **_kw):
        self.structured_calls.append((messages, response_model))
        if self._on_structured:
            return self._on_structured(messages, response_model)
        return response_model()


class SpyUsageLLMClient(FakeLLMClient):
    """FakeLLMClient que grava o contexto de medicao visto em cada chamada.

    Substitui o `OpenAILLMClient` nos testes de cobertura: em vez de publicar o
    evento, guarda o snapshot que `_publish_usage` teria lido. Uma entrada `None`
    em `contextos` significa chamada LLM que em producao seria descartada.
    """

    def __init__(self, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self.contextos: list[Optional[LLMCallContext]] = []

    @property
    def operations(self) -> list[Optional[str]]:
        """Operacao de cada chamada, na ordem; `None` quando fora de escopo."""
        return [c.operation if c else None for c in self.contextos]

    @property
    def correlation_ids(self) -> list[Optional[str]]:
        """Correlation id de cada chamada, na ordem."""
        return [c.correlation_id if c else None for c in self.contextos]

    async def chat(self, messages, **kw) -> str:
        self.contextos.append(get_llm_call_context())
        return await super().chat(messages, **kw)

    async def structured(self, messages, response_model, **kw):
        self.contextos.append(get_llm_call_context())
        return await super().structured(messages, response_model, **kw)


def assert_cobertura(spy: SpyUsageLLMClient, esperado: dict[str, int]) -> None:
    """Falha quando a contagem de eventos por `operation` diverge do esperado.

    Trata chamada sem contexto como falha explicita — e o modo de falha que a
    feature existe para impedir, e um `Counter` mudo sobre `None` esconderia.

    Args:
        spy: Cliente espiao usado no fluxo sob teste.
        esperado: Mapa `operation` -> quantidade de chamadas.

    Raises:
        AssertionError: Quando ha chamada fora de escopo ou a contagem diverge.
    """
    sem_escopo = spy.operations.count(None)
    assert sem_escopo == 0, (
        f"{sem_escopo} de {len(spy.contextos)} chamadas LLM rodaram fora de escopo "
        f"de medicao (contexto None). Operacoes vistas: {spy.operations}"
    )
    obtido = dict(Counter(spy.operations))
    assert obtido == esperado, f"cobertura divergente: esperado={esperado} obtido={obtido}"


class FakeRedisSetup:
    """Redis async mínimo para exercitar o `PesquisaSetupStore` sem servidor.

    Implementa só o que o store usa — `set`, `get`, `delete` e `eval` dos DOIS scripts
    Lua — reproduzindo a semântica deles em Python. O `eval` casa o script pela
    constante do módulo em vez de aceitar qualquer string: um script novo (ou
    um CAS trocado por GET+SET) quebra o dublê em vez de passar silencioso.

    `falha=True` faz toda operação levantar, cobrindo o Redis fora do ar.
    """

    def __init__(self, *, falha: bool = False) -> None:
        self.store: dict[str, str] = {}
        self.ttls: dict[str, int] = {}
        self.falha = falha

    def _guarda(self) -> None:
        if self.falha:
            raise ConnectionError("redis fora do ar")

    async def set(self, key, value, ex=None):
        self._guarda()
        self.store[key] = value
        if ex is not None:
            self.ttls[key] = int(ex)
        return True

    async def get(self, key):
        # Bytes, como o cliente real (sem `decode_responses`).
        self._guarda()
        valor = self.store.get(key)
        return valor.encode() if isinstance(valor, str) else valor

    async def delete(self, key):
        self._guarda()
        self.ttls.pop(key, None)
        return 1 if self.store.pop(key, None) is not None else 0

    async def eval(self, script, numkeys, *args):
        from personas_sinteticas_quali.adapters.messaging.pesquisa_setup_store import (
            _LUA_ADOTAR,
            _LUA_DESCARTAR,
        )

        self._guarda()
        assert numkeys == 1, "os dois scripts operam sobre uma chave só"
        key, *argv = args

        if script == _LUA_ADOTAR:
            esperado, marcado, ttl = argv
            if self.store.get(key) != esperado:
                return 0
            self.store[key] = marcado
            self.ttls[key] = int(ttl)
            return 1

        if script == _LUA_DESCARTAR:
            (esperado,) = argv
            if self.store.get(key) != esperado:
                return 0
            del self.store[key]
            self.ttls.pop(key, None)
            return 1

        raise AssertionError(f"script Lua desconhecido no dublê: {script!r}")
