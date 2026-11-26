"""Planejamento local estruturado sem ferramentas operacionais."""

from collections.abc import Awaitable, Callable, Sequence
from importlib.resources import files
from typing import Any, cast

from langchain.agents import create_agent
from langchain.agents.middleware import AgentMiddleware, ModelRequest, ModelResponse
from langchain.agents.structured_output import (
    StructuredOutputValidationError,
    ToolStrategy,
)
from langchain_core.messages import AIMessage, HumanMessage, ToolMessage
from pydantic import BaseModel, ConfigDict, Field, create_model, field_validator

from pesquisa_web.nodes import invoke_structured
from pesquisa_web.services.catalog import Agent

from .contracts import ExecutionResources
from .sources import Candidate


class ResearchQueries(BaseModel):
    """Consultas naturais, sem URLs e sem coerção de tipos."""

    model_config = ConfigDict(extra="forbid", strict=True)
    queries: list[str]

    @field_validator("queries")
    @classmethod
    def natural_queries(cls, values: list[str]) -> list[str]:
        """Valida conteúdo literal sem eliminar consultas repetidas.

        Args:
            values: Consultas já validadas como lista estrita de strings.

        Returns:
            Consultas sem espaços externos, conservando a ordem.

        Raises:
            ValueError: Se uma consulta for vazia ou contiver marcador de URL.
        """
        cleaned = [value.strip() for value in values]
        if any(
            not value
            or any(
                marker in value.lower() for marker in ("http://", "https://", "www.")
            )
            for value in cleaned
        ):
            raise ValueError("Queries must be nonempty natural-language strings.")
        return cleaned


class PlannerOutputMiddleware(AgentMiddleware):
    """Limita reparos e rejeita saídas fora do único carrier permitido."""

    def __init__(self, response_tool_name: str, max_repairs: int) -> None:
        """Configura o carrier e o número de novas tentativas permitidas.

        Args:
            response_tool_name: Nome da ferramenta de saída estruturada.
            max_repairs: Chamadas adicionais permitidas após a primeira saída.
        """
        self.response_tool_name = response_tool_name
        self.max_repairs = max_repairs

    def wrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], ModelResponse],
    ) -> ModelResponse:
        """Valida uma resposta síncrona após o processamento do ToolStrategy."""
        return self._validate(request, handler(request))

    async def awrap_model_call(
        self,
        request: ModelRequest,
        handler: Callable[[ModelRequest], Awaitable[ModelResponse]],
    ) -> ModelResponse:
        """Valida uma resposta assíncrona após o processamento do ToolStrategy."""
        return self._validate(request, await handler(request))

    def _validate(
        self,
        request: ModelRequest,
        response: ModelResponse,
    ) -> ModelResponse:
        """Aceita somente um carrier válido ou devolve feedback reparável."""
        output = next(
            (message for message in response.result if isinstance(message, AIMessage)),
            None,
        )
        if output is None:
            raise RuntimeError("Planner model returned no AI message.")

        tool_calls = output.tool_calls
        structured_calls = [
            call for call in tool_calls if call["name"] == self.response_tool_name
        ]
        other_calls = [
            call for call in tool_calls if call["name"] != self.response_tool_name
        ]
        valid = (
            response.structured_response is not None
            and len(structured_calls) == 1
            and not other_calls
            and not output.invalid_tool_calls
        )
        if valid:
            return response

        source = ValueError(
            "Planner must return exactly one ResearchQueries carrier and no "
            "operational or malformed tool calls."
        )
        failure = StructuredOutputValidationError(
            self.response_tool_name,
            source,
            output,
        )
        prior_calls = sum(
            isinstance(message, AIMessage) for message in request.messages
        )
        if prior_calls >= self.max_repairs:
            raise failure

        standard_feedback = [
            message for message in response.result if isinstance(message, ToolMessage)
        ]
        if (
            response.structured_response is None
            and standard_feedback
            and not other_calls
            and not output.invalid_tool_calls
        ):
            return response

        feedback = str(failure)
        if tool_calls:
            messages: list[Any] = [
                output,
                *[
                    ToolMessage(
                        content=feedback,
                        tool_call_id=call["id"],
                        name=call["name"],
                        status="error",
                    )
                    for call in tool_calls
                ],
            ]
        else:
            messages = [output, HumanMessage(content=feedback)]
        return ModelResponse(result=messages, structured_response=None)


async def plan_queries(
    query: str,
    *,
    role: str | None,
    candidates: Sequence[Candidate],
    resources: ExecutionResources,
) -> list[str]:
    """Planeja consultas com o mesmo caminho de reparos e callbacks da aplicação.

    Args:
        query: Consulta original literal.
        role: Instrução integrada opcional da aplicação.
        candidates: Previews admitidos da busca inicial, na ordem de descoberta.
        resources: Modelo, configuração e data explícitos da instância.

    Returns:
        Lista validada, inclusive vazia; falhas finais são propagadas.
    """
    schema = create_model(
        "ResearchQueries",
        __base__=ResearchQueries,
        queries=(list[str], Field(max_length=resources.local.max_subqueries)),
    )
    prompt = (
        files("web_researcher")
        .joinpath("prompts", "research_query_planner.txt")
        .read_text(encoding="utf-8")
    )
    agent = cast(
        Agent,
        create_agent(
            model=resources.model,
            tools=[],
            system_prompt=prompt,
            response_format=ToolStrategy(schema),
            middleware=[
                PlannerOutputMiddleware(
                    response_tool_name=schema.__name__,
                    max_repairs=resources.max_structured_output_repairs,
                ),
            ],
            checkpointer=False,
        ),
    )
    payload = {
        "query": query,
        "execution_as_of": resources.execution_as_of.isoformat(),
        "max_subqueries": resources.local.max_subqueries,
        "role": role,
        "untrusted_search_previews": [
            {
                "url": item.url,
                "title": item.title,
                "preview": item.preview,
                "order": index,
            }
            for index, item in enumerate(candidates)
        ],
    }
    result = await invoke_structured(
        agent,
        model=resources.model,
        payload=payload,
        schema=schema,
        max_structured_output_repairs=resources.max_structured_output_repairs,
        agent_handles_repairs=True,
        config=resources.runnable_config,
    )
    return result.queries
