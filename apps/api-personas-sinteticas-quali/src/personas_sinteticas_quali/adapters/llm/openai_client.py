"""Adapter do port LLMClient — OpenAI/Azure async.

Porta a lógica de chamada LLM de `camada_psicografica.py` (`_llm_chat`,
`_llm_structured`, `_strict_response_format`, `_is_responses_api_model`,
`_parse_json_response`) e a fábrica de `infra/llm_client.py` (`get_llm_provider`)
para async. A classe é agnóstica de provider (AsyncOpenAI e AsyncAzureOpenAI
expõem a mesma árvore .chat/.beta/.responses); só a construção difere.

Roteamento do structured output (preservado do original, version-tolerant):
  - gpt-5+ E cliente com Responses API  → client.responses.parse
  - demais                              → client.chat.completions.create com
    response_format json_schema strict (corrige additionalProperties) ou, se o
    helper interno do SDK sumir, client.beta.chat.completions.parse
  - fallback final                      → chat + parse JSON manual + model_validate
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
import uuid
from collections.abc import Callable
from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any, Optional

from openai import AsyncAzureOpenAI, AsyncOpenAI
from pydantic import BaseModel

from personas_sinteticas_quali.config import Settings
from personas_sinteticas_quali.domain.errors import ProviderNaoConfigurado
from personas_sinteticas_quali.application.llm_usage_context import get_llm_call_context
from personas_sinteticas_quali.ports import LLMUsage, LLMUsageSink, RespostaTruncada
from personas_sinteticas_quali.ports.llm import (
    MOTIVO_CONTAGEM_AUSENTE,
    MOTIVO_CONTEXTO_AUSENTE,
    MOTIVO_EXCECAO,
    MOTIVO_USAGE_AUSENTE,
)
from personas_sinteticas_quali.domain.persona_dados import sem_nul, tem_nul

if TYPE_CHECKING:
    from personas_sinteticas_quali.adapters.llm.call_log import LlmCallRecorder

logger = logging.getLogger(__name__)
_call_log_logger = logging.getLogger("personas_sinteticas_quali.llm_call")

# Modos gravados em `personas.llm_call.request_meta.mode`.
MODO_CHAT = "chat"
MODO_JSON = "json"
MODO_STRUCTURED_CHAT = "structured_chat"
MODO_STRUCTURED_RESPONSES = "structured_responses"

# Constantes de tuning (idênticas ao original).
LLM_TIMEOUT = 120
LLM_TEMPERATURE_DEFAULT = 0.0
LLM_MAX_TOKENS = 0
LLM_RETRIES = 3



# No início do nome ou depois de um prefixo de gateway (alias LiteLLM `aira-gpt-5.4`).
_REASONING_MODEL = re.compile(r"(?:^|[-/])(?:o1|o3|o4|gpt-5)")


def is_reasoning_model(model: str) -> bool:
    """True para reasoning models (o1/o3/o4/gpt-5) que não aceitam temperature."""
    return bool(model) and _REASONING_MODEL.search(model.lower()) is not None


def _normalize_endpoint(endpoint: str) -> str:
    return endpoint.split("/openai/")[0].rstrip("/") + "/"


def _is_responses_api_model(model: str) -> bool:
    """True para modelos gpt-5+ que usam a Responses API."""
    m = re.match(r"gpt-(\d+)", (model or "").lower())
    return bool(m and int(m.group(1)) >= 5)


# Sequência de escape JSON do byte NUL, como ela aparece no texto CRU da resposta:
# seis caracteres, `backslash u 0 0 0 0`. É por aqui que o NUL entra — `json.loads`
# a decodifica em um NUL REAL na string Python. Um NUL cru dentro do JSON, por outro
# lado, faria `json.loads` levantar JSONDecodeError e nem chegaria até aqui. Por isso
# o saneamento é sempre PÓS-decode, e a guarda barata é procurar o ESCAPE no bruto.
# ⚠️ Precisa ser `"\\u0000"` no fonte. `"\u0000"` seria o próprio byte NUL,
# e a guarda passaria a procurar a coisa errada no lugar errado.
_ESCAPE_NUL_JSON = "\\u0000"


def _sanear_modelo[T: BaseModel](parsed: T, response_model: type[T], bruto: Optional[str]) -> T:
    """Devolve o modelo sem NUL, re-validando só quando há o que sanear.

    Duas guardas, nesta ordem:

    1. o texto bruto da resposta não traz o escape → volta como veio, sem `model_dump`;
    2. sem texto bruto (o SDK entregou só o objeto), cai no dump e checa `tem_nul` —
       limpo volta pelo **mesmo objeto**, preservando a identidade.

    Só há `model_validate` quando existe NUL de fato.
    """
    if bruto is not None and _ESCAPE_NUL_JSON not in bruto:
        return parsed
    dump = parsed.model_dump()
    if not tem_nul(dump):
        return parsed
    return response_model.model_validate(sem_nul(dump))


def _parse_json_response(texto: str) -> dict[str, Any]:
    """Remove fences markdown e parseia JSON, sem deixar passar byte NUL."""
    texto = texto.strip()
    if texto.startswith("```"):
        partes = texto.split("```")
        if len(partes) > 1:
            texto = partes[1]
            if texto.startswith("json"):
                texto = texto[4:]
            texto = texto.strip()
    dados = json.loads(texto)
    return sem_nul(dados) if _ESCAPE_NUL_JSON in texto else dados


FINISH_REASON_LENGTH = "length"


def _finish_reason(resp: Any) -> Optional[str]:
    """`finish_reason` da 1ª escolha; None quando o provedor (ou o dublê) não informa."""
    try:
        return getattr(resp.choices[0], "finish_reason", None)
    except Exception:
        return None


def _extrair_tokens(raw_usage: Any) -> tuple[Optional[int], Optional[int]]:
    """Tokens de entrada/saída do usage do SDK (Chat Completions ou Responses API).

    Função pura, compartilhada pelo ledger (`_publish_usage`) e pelo log de chamadas.
    """
    if raw_usage is None:
        return None, None
    input_tokens = getattr(raw_usage, "prompt_tokens", None)
    if input_tokens is None:
        input_tokens = getattr(raw_usage, "input_tokens", None)
    output_tokens = getattr(raw_usage, "completion_tokens", None)
    if output_tokens is None:
        output_tokens = getattr(raw_usage, "output_tokens", None)
    return input_tokens, output_tokens


def _saida_de_texto(texto: Optional[str]) -> Optional[dict[str, Any]]:
    """`{"json": ...}` quando o texto é JSON (com ou sem fence), senão `{"text": ...}`."""
    if texto is None:
        return None
    try:
        return {"json": _parse_json_response(texto)}
    except (ValueError, TypeError):
        return {"text": texto}


def _saida_de_parsed(parsed: Any, texto: Optional[str]) -> Optional[dict[str, Any]]:
    """Saída de uma chamada structured: o texto bruto, ou o objeto do SDK como JSON."""
    if isinstance(texto, str) and texto:
        return _saida_de_texto(texto)
    if isinstance(parsed, BaseModel):
        return {"json": parsed.model_dump(mode="json")}
    return None


def _strict_response_format(model_cls: type[BaseModel]) -> Optional[dict[str, Any]]:
    """Monta o response_format json_schema strict garantindo additionalProperties=false.

    Contorna o bug do openai 1.58.1 (não copia additionalProperties ao inlinar
    $ref). Retorna None se a API interna do SDK sumir (usa parse nativo então).
    """
    try:
        from openai.lib._parsing._completions import type_to_response_format_param
    except Exception:
        return None
    rf = type_to_response_format_param(model_cls)

    def _ensure_strict(node: Any) -> None:
        if isinstance(node, dict):
            if node.get("type") == "object" and "properties" in node and "additionalProperties" not in node:
                node["additionalProperties"] = False
            for value in node.values():
                _ensure_strict(value)
        elif isinstance(node, list):
            for value in node:
                _ensure_strict(value)

    _ensure_strict(rf.get("json_schema", {}).get("schema", {}))
    return rf


class OpenAILLMClient:
    """Implementa o port LLMClient sobre um cliente async OpenAI/Azure/LiteLLM."""

    def __init__(
        self,
        client: AsyncOpenAI | AsyncAzureOpenAI,
        model: str,
        *,
        temperature: float = 0.8,
        max_tokens: int = 4096,
        top_p: float = 1.0,
        provider: str = "openai",
        usage_sink: LLMUsageSink | None = None,
        strict_usage: bool = False,
        use_responses_api: bool = True,
        call_recorder: "LlmCallRecorder | None" = None,
    ) -> None:
        """Inicializa o adapter e seu destino opcional de medicao.

        Args:
            client: Cliente async do SDK OpenAI ou Azure (LiteLLM usa o OpenAI com base_url).
            model: Modelo ou deployment usado nas chamadas.
            temperature: Temperatura padrao.
            max_tokens: Limite padrao de saida.
            top_p: Amostragem top-p padrao.
            provider: Identificador estavel do provedor.
            usage_sink: Destino opcional dos eventos de consumo.
            strict_usage: Quando True, chamada sem contexto de medicao levanta
                em vez de apenas logar. Usado na suite de testes para barrar
                regressao de cobertura.
            use_responses_api: False força Chat Completions mesmo em gpt-5+. O
                gateway LiteLLM não serve a Responses API para o Azure dele.
            call_recorder: Destino do log de chamadas (`personas.llm_call`). Toda
                ida à rede vira uma linha, ok ou erro; falha ao gravar nunca sobe.
        """
        self._client = client
        self.model = model
        self.temperature = temperature
        self.max_tokens = max_tokens
        self.top_p = top_p
        self._provider = provider
        self._usage_sink = usage_sink
        self._strict_usage = strict_usage
        self._use_responses_api = use_responses_api
        self._call_recorder = call_recorder

    @property
    def via_gateway(self) -> bool:
        """True no LiteLLM: o modelo é um alias do gateway, não um deployment."""
        return self._provider == "litellm"

    def is_reasoning(self) -> bool:
        """Indica se o modelo corrente usa as restricoes de reasoning."""
        return is_reasoning_model(self.model)

    async def _create_completion(self, **kwargs: Any) -> Any:
        """Chat Completions pelo SDK. Ponto único de rede do chat — o LiteLLM troca por HTTP."""
        return await self._client.chat.completions.create(**kwargs)

    async def _parse_completion(self, **kwargs: Any) -> Any:
        """Chat Completions com `response_format` sendo a classe pydantic (helper do SDK)."""
        return await self._client.beta.chat.completions.parse(**kwargs)

    def _registrar(
        self,
        messages: list[dict[str, Any]],
        *,
        mode: str,
        started: float,
        model: str,
        response_format: Optional[str] = None,
        response: Any = None,
        saida: Optional[Callable[[], Optional[dict[str, Any]]]] = None,
        exc: Optional[BaseException] = None,
        finish_reason: Optional[str] = None,
    ) -> None:
        """Agenda a linha do log de chamadas desta ida à rede (PRL-01..03).

        Blindado como `_descartar`: montar ou agendar a linha nunca derruba a
        chamada nem troca a exceção do provedor. A saída é calculada aqui dentro
        (`saida` é preguiçosa) pelo mesmo motivo.
        """
        if self._call_recorder is None:
            return
        try:
            from personas_sinteticas_quali.adapters.llm.call_log import montar_entrada

            latency_ms = int((time.monotonic() - started) * 1000)
            meta: dict[str, Any] = {"mode": mode}
            if response_format:
                meta["response_format"] = response_format
            if finish_reason:
                # Só a resposta cortada marca: a linha normal fica como sempre foi.
                meta["finish_reason"] = finish_reason
            input_tokens, output_tokens = _extrair_tokens(getattr(response, "usage", None))
            entry = montar_entrada(
                messages,
                request_meta=meta,
                latency_ms=latency_ms,
                model=getattr(response, "model", None) or model,
                output=saida() if exc is None and saida is not None else None,
                exc=exc,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
            )
            self._call_recorder.schedule(entry)
        except Exception as falha:
            _call_log_logger.warning("llm_call_log_failed error_type=%s", type(falha).__name__)

    def _descartar(
        self,
        motivo: str,
        *,
        correlation_id: str = "",
        operation: str = "",
        detalhe: object = "",
    ) -> None:
        """Contabiliza no sink um evento perdido antes de virar publicacao.

        Blindado de proposito: este arquivo tem um contrato acima do resto — medir
        custo nunca pode derrubar uma geracao que ja foi paga. Um sink de terceiro
        sem o metodo (ou que levante) vira log, nunca excecao no meio do `chat`.
        O nome errado, por sua vez, e pego pelos testes de contador, nao aqui.
        """
        try:
            self._usage_sink.registrar_descarte(
                motivo,
                correlation_id=correlation_id,
                operation=operation,
                detalhe=detalhe,
            )
        except Exception as exc:
            logger.error(
                "usage_event_lost motivo=%s correlation_id=%s operation=%s detalhe=%s "
                "contador_indisponivel=%s",
                motivo,
                correlation_id,
                operation,
                detalhe,
                exc,
            )

    async def _publish_usage(self, response: Any, model: str) -> None:
        """Extrai e publica o usage sem propagar falhas de medicao.

        Args:
            response: Resposta original do SDK.
            model: Snapshot do modelo usado na chamada.
        """
        if self._usage_sink is None:
            return
        context = get_llm_call_context()
        if context is None:
            if self._strict_usage:
                raise RuntimeError(
                    f"usage_context_missing model={model}: chamada LLM fora de "
                    "generation_usage_scope/llm_operation_scope"
                )
            self._descartar(MOTIVO_CONTEXTO_AUSENTE, detalhe=f"model={model}")
            return
        raw_usage = getattr(response, "usage", None)
        if raw_usage is None:
            self._descartar(
                MOTIVO_USAGE_AUSENTE,
                correlation_id=context.correlation_id,
                operation=context.operation,
                detalhe=f"model={model}",
            )
            return

        input_tokens, output_tokens = _extrair_tokens(raw_usage)
        if input_tokens is None or output_tokens is None:
            self._descartar(
                MOTIVO_CONTAGEM_AUSENTE,
                correlation_id=context.correlation_id,
                operation=context.operation,
                detalhe=f"model={model}",
            )
            return

        input_details = getattr(raw_usage, "prompt_tokens_details", None)
        if input_details is None:
            input_details = getattr(raw_usage, "input_tokens_details", None)
        output_details = getattr(raw_usage, "completion_tokens_details", None)
        if output_details is None:
            output_details = getattr(raw_usage, "output_tokens_details", None)
        cached_tokens = (
            getattr(input_details, "cached_tokens", None)
            if input_details is not None
            else None
        )
        cache_write_tokens = (
            getattr(input_details, "cache_write_tokens", None)
            if input_details is not None
            else None
        )
        reasoning_tokens = (
            getattr(output_details, "reasoning_tokens", None)
            if output_details is not None
            else None
        )
        total_tokens = getattr(raw_usage, "total_tokens", None)
        if total_tokens is None:
            total_tokens = input_tokens + output_tokens
        response_id = getattr(response, "id", None)
        event_key = (
            f"{self._provider}:{response_id}"
            if response_id
            else f"{self._provider}:call:{uuid.uuid4()}"
        )
        usage = LLMUsage(
            event_key=event_key,
            provider_response_id=response_id,
            provider=self._provider,
            model=getattr(response, "model", None) or model,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            cached_tokens=cached_tokens,
            cache_write_tokens=cache_write_tokens,
            reasoning_tokens=reasoning_tokens,
            total_tokens=total_tokens,
            occurred_at=datetime.now(timezone.utc),
        )
        try:
            await self._usage_sink.publish(context, usage)
        except Exception as exc:
            # `publish` nao levanta por contrato. Se levantou, o sink esta quebrado
            # e o evento morreu aqui — conta como perda, com o event_key no log.
            self._descartar(
                MOTIVO_EXCECAO,
                correlation_id=context.correlation_id,
                operation=context.operation,
                detalhe=f"event_key={usage.event_key} error={exc}",
            )

    async def chat(
        self,
        messages: list[dict[str, Any]],
        *,
        temperature: Optional[float] = None,
        max_tokens: Optional[int] = None,
        json_mode: bool = False,
        retries: int = LLM_RETRIES,
        exigir_completa: bool = False,
    ) -> str:
        """Executa chat mantendo retries do provedor e medicao independente.

        `exigir_completa=True` faz a resposta cortada pelo limite de tokens
        (`finish_reason == "length"`) levantar `RespostaTruncada` em vez de voltar
        como texto. A chamada é registrada no log e no ledger ANTES de levantar (o
        custo foi pago), com `request_meta.finish_reason = "length"`. A exceção não
        passa pelos retries daqui: repetir a mesma chamada com o mesmo limite é
        decisão de quem chamou (a entrevista refaz o bloco).
        """
        temp = LLM_TEMPERATURE_DEFAULT if temperature is None else temperature
        mt = LLM_MAX_TOKENS if max_tokens is None else max_tokens
        model = self.model
        for attempt in range(retries):
            try:
                kwargs: dict[str, Any] = {
                    "model": model,
                    "messages": messages,
                    "timeout": LLM_TIMEOUT,
                }
                if not is_reasoning_model(model):
                    kwargs["temperature"] = temp
                if mt and mt > 0:
                    kwargs["max_completion_tokens"] = mt
                if json_mode:
                    kwargs["response_format"] = {"type": "json_object"}
                mode = MODO_JSON if json_mode else MODO_CHAT
                started = time.monotonic()
                try:
                    resp = await self._create_completion(**kwargs)
                except Exception as exc:
                    self._registrar(messages, mode=mode, started=started, model=model, exc=exc)
                    raise
                await self._publish_usage(resp, model)

                try:
                    texto = sem_nul(resp.choices[0].message.content.strip())
                except Exception as exc:
                    self._registrar(
                        messages, mode=mode, started=started, model=model,
                        response=resp, exc=exc,
                    )
                    raise
                truncada = _finish_reason(resp) == FINISH_REASON_LENGTH
                self._registrar(
                    messages, mode=mode, started=started, model=model, response=resp,
                    saida=lambda: _saida_de_texto(texto) if json_mode else {"text": texto},
                    finish_reason=FINISH_REASON_LENGTH if truncada else None,
                )
                if truncada and exigir_completa:
                    raise RespostaTruncada(texto)
                return texto
            except RespostaTruncada:
                raise
            except Exception as e:
                if attempt == retries - 1:
                    raise
                logger.warning("chat: tentativa %d/%d falhou: %s", attempt + 1, retries, e)
                await asyncio.sleep(1)
        raise RuntimeError("Falha ao chamar LLM após múltiplas tentativas")

    async def _structured_via_responses[T: BaseModel](
        self, messages: list[dict[str, Any]], response_model: type[T], model: str
    ) -> T:
        """Rota gpt-5+: Responses API. `output_parsed` vem None em resposta truncada —
        daí o parse manual do `output_text` como segunda via."""
        started = time.monotonic()
        nome_schema = getattr(response_model, "__name__", None)
        try:
            resp = await self._client.responses.parse(
                model=model,
                input=messages,
                text_format=response_model,
                reasoning={"effort": "low"},
                text={"verbosity": "low"},
                timeout=LLM_TIMEOUT,
            )
        except Exception as exc:
            self._registrar(
                messages, mode=MODO_STRUCTURED_RESPONSES, started=started, model=model,
                response_format=nome_schema, exc=exc,
            )
            raise
        await self._publish_usage(resp, model)
        self._registrar(
            messages, mode=MODO_STRUCTURED_RESPONSES, started=started, model=model,
            response_format=nome_schema, response=resp,
            saida=lambda: _saida_de_parsed(
                getattr(resp, "output_parsed", None), getattr(resp, "output_text", None)
            ),
        )
        parsed = resp.output_parsed
        if parsed is not None:
            return _sanear_modelo(parsed, response_model, resp.output_text)
        return response_model.model_validate(_parse_json_response(resp.output_text or ""))

    async def _structured_via_chat[T: BaseModel](
        self, messages: list[dict[str, Any]], response_model: type[T], temp: float, model: str
    ) -> Any:
        """Demais modelos. `_strict_response_format` devolve None quando o helper interno
        do SDK some entre versões; nesse caso cai no `.beta...parse`, que faz o mesmo
        trabalho pelo caminho antigo. `temperature` é omitida em reasoning model — eles
        rejeitam o parâmetro."""
        response_format = _strict_response_format(response_model)
        kwargs: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "timeout": LLM_TIMEOUT,
            "response_format": response_format if response_format is not None else response_model,
        }
        if not is_reasoning_model(model):
            kwargs["temperature"] = temp
        started = time.monotonic()
        nome_schema = getattr(response_model, "__name__", None)
        try:
            if response_format is not None:
                completion = await self._create_completion(**kwargs)
            else:
                completion = await self._parse_completion(**kwargs)
        except Exception as exc:
            self._registrar(
                messages, mode=MODO_STRUCTURED_CHAT, started=started, model=model,
                response_format=nome_schema, exc=exc,
            )
            raise
        await self._publish_usage(completion, model)

        def _saida() -> Optional[dict[str, Any]]:
            msg = completion.choices[0].message
            refusal = getattr(msg, "refusal", None)
            if refusal:
                return {"text": f"[recusa] {refusal}"}
            return _saida_de_parsed(getattr(msg, "parsed", None), getattr(msg, "content", None))

        self._registrar(
            messages, mode=MODO_STRUCTURED_CHAT, started=started, model=model,
            response_format=nome_schema, response=completion, saida=_saida,
        )
        return completion

    @staticmethod
    def _extrair_structured[T: BaseModel](completion: Any, response_model: type[T]) -> T:
        msg = completion.choices[0].message
        if getattr(msg, "refusal", None):
            raise RuntimeError(f"LLM recusou a requisição: {msg.refusal}")
        parsed = getattr(msg, "parsed", None)
        if parsed is not None:
            return _sanear_modelo(parsed, response_model, msg.content)
        return response_model.model_validate(_parse_json_response(msg.content or ""))

    async def _structured_fallback_json[T: BaseModel](
        self, messages: list[dict[str, Any]], response_model: type[T], temp: float
    ) -> T:
        """Última via: pede JSON em linguagem natural e parseia na mão. Anexa o schema à
        ÚLTIMA mensagem de usuário se houver uma — appendar uma mensagem nova quando a
        última é do assistant quebraria a alternância de papéis."""
        json_instruction = (
            "\n\nResponda APENAS com JSON válido seguindo este schema: "
            f"{response_model.model_json_schema()}"
        )
        fallback_messages = list(messages)
        if fallback_messages and fallback_messages[-1].get("role") == "user":
            fallback_messages[-1] = {
                "role": "user",
                "content": fallback_messages[-1]["content"] + json_instruction,
            }
        else:
            fallback_messages.append({"role": "user", "content": json_instruction})
        raw = await self.chat(fallback_messages, temperature=temp, json_mode=True)
        return response_model.model_validate(_parse_json_response(raw))

    async def _structured_uma_tentativa[T: BaseModel](
        self, messages: list[dict[str, Any]], response_model: type[T], temp: float, model: str
    ) -> T:
        """Executa uma tentativa structured usando um snapshot do modelo."""
        if (
            self._use_responses_api
            and _is_responses_api_model(model)
            and hasattr(self._client, "responses")
        ):
            return await self._structured_via_responses(messages, response_model, model)
        completion = await self._structured_via_chat(messages, response_model, temp, model)
        return self._extrair_structured(completion, response_model)

    async def structured[T: BaseModel](
        self,
        messages: list[dict[str, Any]],
        response_model: type[T],
        *,
        temperature: Optional[float] = None,
        retries: int = LLM_RETRIES,
    ) -> T:
        temp = LLM_TEMPERATURE_DEFAULT if temperature is None else temperature
        model = self.model
        last_exc: Optional[Exception] = None
        for attempt in range(retries):
            try:
                return await self._structured_uma_tentativa(messages, response_model, temp, model)
            except Exception as e:
                last_exc = e
                if attempt < retries - 1:
                    logger.warning(
                        "structured: tentativa %d/%d falhou: %s", attempt + 1, retries, e
                    )
                    await asyncio.sleep(1)
                    continue
                # Última tentativa: em vez de propagar, tenta o fallback JSON manual. Se
                # ELE falhar, a exceção do fallback é que sobe — comportamento preservado
                # do original (o `return` está dentro do mesmo `except`).
                logger.warning("structured falhou (%s); usando fallback JSON manual", e)
                return await self._structured_fallback_json(messages, response_model, temp)
        raise last_exc or RuntimeError("Falha em structured após múltiplas tentativas")


def get_llm_client(
    settings: Settings,
    *,
    temperature: float = 0.8,
    max_tokens: int = 4096,
    top_p: float = 1.0,
    usage_sink: LLMUsageSink | None = None,
    call_recorder: "LlmCallRecorder | None" = None,
) -> OpenAILLMClient:
    """Fábrica do LLMClient a partir das settings (ex-get_llm_provider).

    Valida credenciais e levanta ProviderNaoConfigurado (→422) quando faltam.
    `call_recorder` liga o log de chamadas (`personas.llm_call`) nos três provedores.
    Os params temperature/max_tokens/top_p virão do SettingRepository em P3;
    por ora usam os defaults do original.
    """
    provider = (settings.llm_provider or "openai").strip().lower()
    model = settings.litellm_model if provider == "litellm" else settings.llm_model
    logger.info("[LLM] provider=%s model=%s", provider, model)

    if provider == "azure":
        api_key = settings.azure_openai_api_key
        endpoint = settings.azure_openai_endpoint
        api_version = settings.azure_openai_api_version or "2024-10-21"
        deployment = model  # deployment name vem das settings salvas
        if not api_key:
            raise ProviderNaoConfigurado("Azure API key não configurada no servidor.")
        if not endpoint:
            raise ProviderNaoConfigurado("Azure endpoint não configurado no servidor.")
        if not deployment:
            raise ProviderNaoConfigurado("Azure deployment não configurado no servidor.")
        client = AsyncAzureOpenAI(
            api_key=api_key,
            azure_endpoint=_normalize_endpoint(endpoint),
            api_version=api_version,
        )
        return OpenAILLMClient(
            client,
            deployment,
            temperature=temperature,
            max_tokens=max_tokens,
            top_p=top_p,
            provider="azure",
            usage_sink=usage_sink,
            strict_usage=settings.llm_usage_strict,
            call_recorder=call_recorder,
        )

    if provider == "litellm":
        # Gateway OpenAI-compatível chamado por HTTP, sem o SDK (ver litellm_http.py).
        # Import local: litellm_http herda de OpenAILLMClient, definido neste módulo.
        from personas_sinteticas_quali.adapters.llm.litellm_http import LiteLLMHttpClient

        if not settings.litellm_base_url:
            raise ProviderNaoConfigurado("LiteLLM base URL não configurada no servidor.")
        if not settings.litellm_api_key:
            raise ProviderNaoConfigurado("LiteLLM API key não configurada no servidor.")
        if not model:
            raise ProviderNaoConfigurado("Modelo do LiteLLM não configurado no servidor.")
        return LiteLLMHttpClient(
            settings.litellm_base_url,
            settings.litellm_api_key,
            model,
            temperature=temperature,
            max_tokens=max_tokens,
            top_p=top_p,
            usage_sink=usage_sink,
            strict_usage=settings.llm_usage_strict,
            call_recorder=call_recorder,
        )

    # openai (default)
    api_key = settings.openai_api_key
    if not api_key:
        raise ProviderNaoConfigurado("OpenAI API key não configurada no servidor.")
    client = AsyncOpenAI(api_key=api_key)
    return OpenAILLMClient(
        client,
        model,
        temperature=temperature,
        max_tokens=max_tokens,
        top_p=top_p,
        provider="openai",
        usage_sink=usage_sink,
        strict_usage=settings.llm_usage_strict,
        call_recorder=call_recorder,
    )
