"""Contexto imutavel de medicao das chamadas LLM da geracao SSE."""

from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, replace
from typing import Iterator, TypeVar

from personas_sinteticas_quali.ports.llm import LLMCallContext

# --- Taxonomia de `operation` (RN-001) --------------------------------------
# Valores estaveis: alimentam `llm_usage_events.operation` no api-app, que aceita
# string livre. Os sete `persona_*` ja estao gravados em producao e sao conferidos
# por scripts/smoke_persona_token_usage.py — mudar a string quebra o historico.

OP_PERSONA_ATTRIBUTES = "persona_attributes"
OP_PERSONA_PROFILES = "persona_profiles"
OP_PERSONA_NARRATIVE = "persona_narrative"
OP_PERSONA_PERSONALITY_AXIOMS = "persona_personality_axioms"
OP_PERSONA_KNOWLEDGE_IGNORANCE = "persona_knowledge_ignorance"
OP_PERSONA_ANCHORS_MEDIA = "persona_anchors_media"
OP_PERSONA_SUMMARY = "persona_summary"

OP_QUALI_QUESTIONNAIRE = "quali_questionnaire"
OP_QUALI_INTERVIEW_PERSONA = "quali_interview_persona"
OP_QUALI_SYNTHESIS_BLOCK = "quali_synthesis_block"
OP_QUALI_SYNTHESIS_QUESTION = "quali_synthesis_question"
OP_QUALI_SYNTHESIS_OVERALL = "quali_synthesis_overall"

OPERACOES_CONHECIDAS: tuple[str, ...] = (
    OP_PERSONA_ATTRIBUTES,
    OP_PERSONA_PROFILES,
    OP_PERSONA_NARRATIVE,
    OP_PERSONA_PERSONALITY_AXIOMS,
    OP_PERSONA_KNOWLEDGE_IGNORANCE,
    OP_PERSONA_ANCHORS_MEDIA,
    OP_PERSONA_SUMMARY,
    OP_QUALI_QUESTIONNAIRE,
    OP_QUALI_INTERVIEW_PERSONA,
    OP_QUALI_SYNTHESIS_BLOCK,
    OP_QUALI_SYNTHESIS_QUESTION,
    OP_QUALI_SYNTHESIS_OVERALL,
)

# --- Motivo legivel de cada operacao (PRL-07) --------------------------------
# Descricao fixa por operacao, usada no `purpose` gravado em `personas.llm_call` e
# nos rotulos do relatorio. Cobre TODAS as `OPERACOES_CONHECIDAS` (teste exige).

DESCRICAO_OPERACAO: dict[str, str] = {
    OP_PERSONA_ATTRIBUTES: "Sugerir atributos do grupo de personas",
    OP_PERSONA_PROFILES: "Gerar os perfis das personas do grupo",
    OP_PERSONA_NARRATIVE: "Escrever a narrativa da persona",
    OP_PERSONA_PERSONALITY_AXIOMS: "Definir axiomas de personalidade da persona",
    OP_PERSONA_KNOWLEDGE_IGNORANCE: "Mapear o que a persona sabe e ignora",
    OP_PERSONA_ANCHORS_MEDIA: "Definir âncoras e mídias da persona",
    OP_PERSONA_SUMMARY: "Resumir a persona",
    OP_QUALI_QUESTIONNAIRE: "Gerar o questionário da pesquisa",
    OP_QUALI_INTERVIEW_PERSONA: "Resposta da persona na entrevista",
    OP_QUALI_SYNTHESIS_BLOCK: "Sintetizar um bloco da entrevista",
    OP_QUALI_SYNTHESIS_QUESTION: "Sintetizar uma pergunta da entrevista",
    OP_QUALI_SYNTHESIS_OVERALL: "Síntese geral da entrevista",
}


def descricao_operacao(operation: str | None) -> str:
    """Descricao do catalogo, ou ``"Chamada <operation>"`` fora dele."""
    if operation and operation in DESCRICAO_OPERACAO:
        return DESCRICAO_OPERACAO[operation]
    return f"Chamada {operation or 'unknown'}"


def purpose_for(operation: str | None, detail: str | None) -> str:
    """Motivo legivel de uma chamada: ``"<descricao> — <detalhe>"`` (PRL-07).

    Sem detalhe, so a descricao; operacao fora do catalogo vira ``"Chamada <op>"``.
    """
    descricao = descricao_operacao(operation)
    detalhe = (detail or "").strip()
    return f"{descricao} — {detalhe}" if detalhe else descricao


@dataclass(frozen=True)
class GenerationUsageContext:
    """Identidade compartilhada por todas as chamadas de uma geracao."""

    tenant_id: str
    user_id: str
    correlation_id: str


generation_usage_context: ContextVar[GenerationUsageContext | None] = ContextVar(
    "generation_usage_context", default=None
)
llm_operation: ContextVar[str | None] = ContextVar("llm_operation", default=None)


@contextmanager
def generation_usage_scope(
    tenant_id: str, user_id: str, correlation_id: str
) -> Iterator[None]:
    """Abre o contexto de uma geracao e restaura o valor anterior ao sair.

    Args:
        tenant_id: Tenant autenticado da geracao.
        user_id: Usuario autenticado da geracao.
        correlation_id: Identificador unico do ticket SSE.

    Yields:
        Controle para o processamento executado dentro do contexto.
    """
    token = generation_usage_context.set(
        GenerationUsageContext(
            tenant_id=tenant_id,
            user_id=user_id,
            correlation_id=correlation_id,
        )
    )
    try:
        yield
    finally:
        generation_usage_context.reset(token)


@contextmanager
def llm_operation_scope(operation: str) -> Iterator[None]:
    """Define a operacao logica da chamada LLM durante um bloco.

    Args:
        operation: Nome estavel da etapa de geracao.

    Yields:
        Controle para a chamada LLM da etapa.
    """
    token = llm_operation.set(operation)
    try:
        yield
    finally:
        llm_operation.reset(token)


def get_llm_call_context() -> LLMCallContext | None:
    """Retorna um snapshot completo do contexto da chamada corrente.

    Returns:
        Contexto imutavel ou ``None`` quando identidade ou operacao esta ausente.
    """
    generation = generation_usage_context.get()
    operation = llm_operation.get()
    if generation is None or operation is None:
        return None
    return LLMCallContext(
        tenant_id=generation.tenant_id,
        user_id=generation.user_id,
        correlation_id=generation.correlation_id,
        operation=operation,
    )


# --- Escopo do log de chamadas (PRL-08..10) ----------------------------------
# Separado de `GenerationUsageContext` de proposito: aquele alimenta o ledger do
# api-app (tokens), este so enriquece a linha de `personas.llm_call` (quem pediu,
# para qual grupo/persona e o detalhe do motivo).


@dataclass(frozen=True)
class LlmCallScope:
    """Contexto extra gravado em cada linha do log de chamadas da LLM."""

    user_name: str | None = None
    grupo_id: str | None = None
    persona_id: str | None = None
    detail: str | None = None
    # Pesquisa (entrevista) das chamadas `quali_*` — relatório por pesquisa (PRP-02).
    entrevista_id: str | None = None


llm_call_scope_var: ContextVar[LlmCallScope | None] = ContextVar(
    "llm_call_scope", default=None
)


def current_llm_call_scope() -> LlmCallScope | None:
    """Escopo do log de chamadas corrente, ou ``None`` fora de qualquer escopo."""
    return llm_call_scope_var.get()


@contextmanager
def llm_call_scope(
    *,
    user_name: str | None = None,
    grupo_id: str | None = None,
    entrevista_id: str | None = None,
) -> Iterator[None]:
    """Abre o escopo de rota/servico: quem pediu e (quando houver) o grupo/pesquisa.

    Valores ``None`` preservam o que o escopo externo ja tinha.

    Args:
        user_name: Nome de exibicao do usuario (``x-user-name``).
        grupo_id: Grupo de personas da geracao, quando conhecido.
        entrevista_id: Pesquisa (entrevista) das chamadas ``quali_*``.

    Yields:
        Controle para o bloco que chama a LLM.
    """
    base = llm_call_scope_var.get() or LlmCallScope()
    token = llm_call_scope_var.set(
        replace(
            base,
            user_name=user_name if user_name is not None else base.user_name,
            grupo_id=grupo_id if grupo_id is not None else base.grupo_id,
            entrevista_id=(
                entrevista_id if entrevista_id is not None else base.entrevista_id
            ),
        )
    )
    try:
        yield
    finally:
        llm_call_scope_var.reset(token)


@contextmanager
def llm_call_persona(persona_id: str, detail: str) -> Iterator[None]:
    """Marca as chamadas do worker com a persona e o detalhe do motivo.

    Args:
        persona_id: Id que a persona recebera ao ser salva.
        detail: Detalhe do motivo, ex.: ``"persona 2/5 · Ana Souza"``.

    Yields:
        Controle para as chamadas LLM da persona.
    """
    base = llm_call_scope_var.get() or LlmCallScope()
    token = llm_call_scope_var.set(replace(base, persona_id=persona_id, detail=detail))
    try:
        yield
    finally:
        llm_call_scope_var.reset(token)


@contextmanager
def llm_call_detail(detail: str) -> Iterator[None]:
    """Troca SO o detalhe do motivo, preservando persona/grupo/pesquisa do escopo.

    Usado nas sinteses (bloco/pergunta), onde nao ha persona a marcar.

    Args:
        detail: Detalhe do motivo, ex.: ``"bloco 2/4 · Hábitos"``.

    Yields:
        Controle para a chamada LLM.
    """
    base = llm_call_scope_var.get() or LlmCallScope()
    token = llm_call_scope_var.set(replace(base, detail=detail))
    try:
        yield
    finally:
        llm_call_scope_var.reset(token)


T = TypeVar("T")


async def stream_com_escopo_de_uso(
    agen: AsyncGenerator[T, None],
    *,
    tenant_id: str,
    user_id: str,
    correlation_id: str,
    user_name: str | None = None,
    grupo_id: str | None = None,
    entrevista_id: str | None = None,
) -> AsyncGenerator[T, None]:
    """Envolve um stream SSE reabrindo o contexto de uso a cada evento produzido.

    Reabre junto o escopo do log de chamadas (`llm_call_scope`), pelo mesmo
    motivo: sem isso, `user_name`/`grupo_id` chegariam vazios ao log.

    ⚠️ O escopo precisa ser reaberto DENTRO do laco, e nao ao redor da criacao do
    generator: `adapters/http/sse.py` roda cada `__anext__` em uma task nova
    (`asyncio.ensure_future`), e uma task copia o contexto no momento da criacao.
    Envolver apenas a chamada que cria o generator compila, roda e mede zero.

    Args:
        agen: Generator de eventos da geracao.
        tenant_id: Tenant autenticado.
        user_id: Usuario autenticado.
        correlation_id: Identificador que agrega o custo desta geracao.
        user_name: Nome de exibicao de quem pediu (log de chamadas).
        grupo_id: Grupo de personas da geracao, quando conhecido (log de chamadas).
        entrevista_id: Pesquisa das chamadas ``quali_*`` (log de chamadas).

    Yields:
        Cada evento produzido pelo generator original, inalterado.
    """
    it = agen.__aiter__()
    while True:
        with (
            generation_usage_scope(tenant_id, user_id, correlation_id),
            llm_call_scope(
                user_name=user_name, grupo_id=grupo_id, entrevista_id=entrevista_id
            ),
        ):
            try:
                chunk = await it.__anext__()
            except StopAsyncIteration:
                return
        # yield FORA do escopo: o controle volta ao consumidor, que nao deve
        # herdar o contexto desta geracao.
        yield chunk
