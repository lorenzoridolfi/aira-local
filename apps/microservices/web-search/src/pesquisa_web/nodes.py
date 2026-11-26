"""Chamadas estruturadas da LLM para preparação, plano e avaliação."""

from __future__ import annotations

import json
import logging
from collections.abc import Mapping, Sequence
from typing import cast

from langchain.agents.structured_output import StructuredOutputValidationError
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage
from langchain_core.runnables import RunnableConfig
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .fixtures.schemas import (
    Claim,
    Discard,
    HypothesisVerdict,
    QuestionCoverage,
    Reference,
    RenderOptions,
)
from .services.catalog import Agent

LOGGER = logging.getLogger(__name__)


class PostprocessDraft(BaseModel):
    """Resposta estruturada integral da única chamada da etapa 4.

    Attributes:
        claims: Afirmações estruturadas produzidas pelo modelo.
        question_coverage: Cobertura de todas as perguntas na ordem original.
        hypothesis_verdicts: Veredito por hipótese declarada no request.
        discards: Evidências recebidas que não sustentaram nenhuma claim.
        references: Entradas bibliográficas selecionadas pelo modelo.
        render: Opções determinísticas persistidas com a saída.
    """

    model_config = ConfigDict(extra="forbid")

    claims: list[Claim]
    question_coverage: list[QuestionCoverage]
    hypothesis_verdicts: list[HypothesisVerdict] = Field(default_factory=list)
    discards: list[Discard] = Field(default_factory=list)
    references: list[Reference] = Field(default_factory=list)
    render: RenderOptions = Field(default_factory=RenderOptions)


async def invoke_structured[SchemaT: BaseModel](
    agent: Agent,
    *,
    model: BaseChatModel,
    payload: object,
    schema: type[SchemaT],
    max_structured_output_repairs: int,
    agent_handles_repairs: bool = False,
    config: RunnableConfig | None = None,
) -> SchemaT:
    """Invoca e valida uma resposta estruturada com reparos limitados.

    Args:
        agent: Agente previamente construído para o papel executado.
        model: Modelo do agente usado pela telemetria de tokens.
        payload: Estado serializável enviado ao modelo.
        schema: Contrato Pydantic esperado.
        max_structured_output_repairs: Novas tentativas após validação inválida.
        agent_handles_repairs: Se o agente preserva o histórico e executa o
            orçamento de reparos internamente.
        config: Configuração Runnable opcional, ex.: callbacks.

    Returns:
        Resposta validada no schema solicitado.

    Raises:
        StructuredOutputValidationError: Se a tool call final for inválida.
        ValidationError: Se a resposta extraída final não atender ao schema.
        RuntimeError: Se o laço terminar sem resultado.
    """
    serialized_content = json.dumps(payload, ensure_ascii=False, default=str)
    messages: list[BaseMessage] = [HumanMessage(content=serialized_content)]
    model_kwargs = getattr(model, "model_kwargs", {})
    if not isinstance(model_kwargs, Mapping):
        model_kwargs = {}
    max_tokens = getattr(model, "max_tokens", None)
    if max_tokens is None:
        max_tokens = model_kwargs.get("max_tokens")
    max_completion_tokens = getattr(model, "max_completion_tokens", None)
    if max_completion_tokens is None:
        max_completion_tokens = model_kwargs.get("max_completion_tokens")
    invocation_count = 1 if agent_handles_repairs else max_structured_output_repairs + 1
    for attempt in range(invocation_count):
        try:
            if LOGGER.isEnabledFor(logging.INFO):
                LOGGER.info(
                    "Estimated input tokens: %s",
                    model.get_num_tokens_from_messages(messages),
                )
                LOGGER.info("max_tokens: %s", max_tokens)
                LOGGER.info("max_completion_tokens: %s", max_completion_tokens)
            result = await agent.ainvoke(
                {"messages": messages},
                config=config,
            )
            if LOGGER.isEnabledFor(logging.INFO):
                response = next(
                    (
                        message
                        for message in reversed(
                            cast(Sequence[BaseMessage], result["messages"])
                        )
                        if isinstance(message, AIMessage)
                    ),
                    None,
                )
                LOGGER.info(
                    "Usage: %s",
                    response.usage_metadata if response is not None else None,
                )
            return schema.model_validate(result["structured_response"])
        except (StructuredOutputValidationError, ValidationError):
            if agent_handles_repairs or attempt == max_structured_output_repairs:
                raise
    raise RuntimeError("Reparos estruturados esgotados sem resultado.")
