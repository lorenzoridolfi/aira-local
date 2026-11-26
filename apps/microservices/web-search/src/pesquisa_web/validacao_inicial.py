"""Validação semântica inicial do fluxo GPT Researcher pelo LLM configurado."""

from __future__ import annotations

from collections.abc import Sequence

from langchain.agents.structured_output import StructuredOutputValidationError
from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.language_models import BaseChatModel
from pydantic import ValidationError

from .fixtures.schemas import (
    AchadoValidacao,
    AvaliacaoValidacao,
    DecisaoValidacao,
)
from .nodes import invoke_structured
from .services.catalog import Agent


class FalhaValidacao(Exception):
    """Indica rejeição explícita ou ausência de uma decisão estruturada utilizável.

    Attributes:
        detalhes: Diagnóstico persistível sem reinterpretação pelo código.
    """

    def __init__(self, mensagem: str, *, detalhes: dict[str, object]) -> None:
        """Inicializa a falha pública da validação inicial.

        Args:
            mensagem: Mensagem legível da rejeição ou falha estrutural.
            detalhes: Resposta do LLM ou descrição da falha estrutural.
        """
        super().__init__(mensagem)
        self.detalhes = detalhes


class ValidadorInicial:
    """Obtém do LLM a decisão sem interpretar deterministicamente a entrada."""

    def __init__(
        self,
        agente: Agent,
        *,
        modelo: BaseChatModel,
        max_structured_output_repairs: int,
        callbacks_modelo: Sequence[BaseCallbackHandler] = (),
    ) -> None:
        """Inicializa o validador sobre o modelo configurado da cadeia.

        Args:
            agente: Agente de validação compilado pelo catálogo Crew.
            modelo: Modelo de chat configurado para a cadeia GPT Researcher.
            max_structured_output_repairs: Limite de reparos da validação inicial.
            callbacks_modelo: Callbacks dedicados às tentativas da validação.
        """
        self._modelo = modelo
        self._callbacks_modelo = tuple(callbacks_modelo)
        self._agente = agente
        self._max_structured_output_repairs = max_structured_output_repairs

    @property
    def nome_modelo(self) -> str:
        """Retorna o nome do tipo do modelo configurado."""
        return type(self._modelo).__name__

    async def validar(self, caso: object) -> DecisaoValidacao:
        """Solicita e obedece à decisão sem inspecionar o conteúdo da entrada.

        Args:
            caso: Valor JSON integral já aceito pela fronteira externa.

        Returns:
            Decisão estruturada quando o LLM aprovar explicitamente.

        Raises:
            FalhaValidacao: Se o LLM rejeitar ou esgotar o reparo estrutural.
            OSError: Se o provedor falhar no transporte.
            RuntimeError: Se o provedor falhar operacionalmente.
        """
        try:
            decisao = await invoke_structured(
                self._agente,
                model=self._modelo,
                payload={"caso": caso},
                schema=DecisaoValidacao,
                max_structured_output_repairs=self._max_structured_output_repairs,
                config=(
                    {"callbacks": list(self._callbacks_modelo)}
                    if self._callbacks_modelo
                    else None
                ),
            )
        except (StructuredOutputValidationError, ValidationError) as erro:
            raise FalhaValidacao(
                "O LLM não produziu uma decisão estruturada válida para a "
                "validação inicial.",
                detalhes={
                    "tipo_falha": "saida_estruturada",
                    "tipo_erro": type(erro).__name__,
                    "mensagem": str(erro),
                },
            ) from erro
        if decisao.veredito == "REJEITAR":
            raise FalhaValidacao(
                decisao.diagnostico,
                detalhes={"decisao": decisao.model_dump(mode="json")},
            )
        return decisao


__all__ = [
    "AchadoValidacao",
    "AvaliacaoValidacao",
    "DecisaoValidacao",
    "FalhaValidacao",
    "ValidadorInicial",
]
