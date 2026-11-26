"""Composition root: único ponto onde implementações concretas são amarradas
aos ports.

Nos testes, troque as implementações por fakes via `app.dependency_overrides`.
Os geradores SSE (T14b) e as rotas (T15) consomem estas fábricas.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Callable

from personas_sinteticas_quali.adapters.llm import get_llm_client
from personas_sinteticas_quali.adapters.llm.call_log import LlmCallRecorder
from personas_sinteticas_quali.adapters.persistence.database import get_sessionmaker
from personas_sinteticas_quali.adapters.persistence.llm_call_log import SqlLlmCallLog
from personas_sinteticas_quali.adapters.persistence.llm_usage_report import (
    SqlLlmUsageReportReader,
    SqlPesquisaLlmUsageReportReader,
)
from personas_sinteticas_quali.adapters.persistence.tenant_capacidade import SQLAlchemyCapacidadeTenant
from personas_sinteticas_quali.adapters.persistence.unit_of_work import SQLAlchemyUnitOfWork
from personas_sinteticas_quali.adapters.usage import get_usage_client
from personas_sinteticas_quali.application.capacidade_service import CapacidadeService
from personas_sinteticas_quali.application.entrevista_service import EntrevistaService
from personas_sinteticas_quali.application.gerar_direto_stream_service import GerarDiretoStreamService
from personas_sinteticas_quali.application.grupo_service import GrupoService
from personas_sinteticas_quali.application.grupos_stream_service import GruposStreamService
from personas_sinteticas_quali.application.job_ticket_service import JobTicketService
from personas_sinteticas_quali.application.llm_usage_report_service import (
    LlmUsageReportService,
    PesquisaLlmUsageReportService,
)
from personas_sinteticas_quali.application.persona_generation import PersonaGenerationService
from personas_sinteticas_quali.application.persona_service import PersonaService
from personas_sinteticas_quali.application.orquestracao_service import OrquestracaoService
from personas_sinteticas_quali.application.orquestracao_stream_service import (
    OrquestracaoStreamService,
)
from personas_sinteticas_quali.application.preview_service import PreviewService
from personas_sinteticas_quali.application.questionario_service import QuestionarioService
from personas_sinteticas_quali.application.settings_service import SettingsService
from personas_sinteticas_quali.application.sintese_service import SinteseService
from personas_sinteticas_quali.config import Settings, get_settings
from personas_sinteticas_quali.ports import LLMClient, UnitOfWork


def get_settings_dep() -> Settings:
    return get_settings()


def get_uow() -> UnitOfWork:
    return SQLAlchemyUnitOfWork(get_sessionmaker())


@lru_cache(maxsize=1)
def get_llm_call_recorder() -> LlmCallRecorder:
    """Singleton do log de chamadas da LLM (`personas.llm_call`).

    Um só por processo: o `LLMClient` nasce por request e não teria quem drenasse
    as gravações pendentes. O `lifespan` do `main.py` drena este no shutdown.
    """
    return LlmCallRecorder(SqlLlmCallLog(get_sessionmaker))


def get_llm() -> LLMClient:
    """LLMClient a partir das settings (ex-get_llm_provider)."""
    settings = get_settings()
    return get_llm_client(
        settings,
        usage_sink=get_usage_client(settings.api_app_internal_url),
        call_recorder=get_llm_call_recorder(),
    )


def get_llm_usage_report_service() -> LlmUsageReportService:
    """Relatório de uso da LLM por grupo (rota só mjv-admin; o script usa o mesmo)."""
    return LlmUsageReportService(SqlLlmUsageReportReader(get_sessionmaker()))


def get_pesquisa_llm_usage_report_service() -> PesquisaLlmUsageReportService:
    """Relatório de uso da LLM por pesquisa (rota só mjv-admin; o script usa o mesmo)."""
    return PesquisaLlmUsageReportService(SqlPesquisaLlmUsageReportReader(get_sessionmaker()))


def get_capacidade_service() -> CapacidadeService:
    """Tetos de Capacidade do tenant (sobrescrito por dublê nos testes)."""
    return CapacidadeService(SQLAlchemyCapacidadeTenant(get_sessionmaker))


def get_persona_service() -> PersonaService:
    return PersonaService(get_uow())


def get_grupos_stream_service() -> GruposStreamService:
    from personas_sinteticas_quali.adapters.messaging import get_redis_async_client

    s = get_settings()
    return GruposStreamService(
        get_redis_async_client(),
        get_uow,
        ticket_secret=s.sse_ticket_secret,
        ticket_ttl=s.sse_ticket_ttl_seconds,
        heartbeat=s.sse_heartbeat_interval_seconds,
    )


def get_gerar_direto_stream_service() -> GerarDiretoStreamService:
    from personas_sinteticas_quali.adapters.messaging import get_redis_async_client

    s = get_settings()
    return GerarDiretoStreamService(
        get_redis_async_client(),
        ticket_secret=s.sse_ticket_secret,
        ticket_ttl=s.gerar_direto_ticket_ttl_seconds,
    )


def get_pesquisa_setup_store():
    """Store do vínculo setup ↔ pesquisa (Redis). Sobrescrito por dublê nos testes."""
    from personas_sinteticas_quali.adapters.messaging import (
        PesquisaSetupStore,
        get_redis_async_client,
    )

    return PesquisaSetupStore(
        get_redis_async_client(), ttl_seconds=get_settings().pesquisa_setup_ttl_seconds
    )


def get_grupo_service() -> GrupoService:
    return GrupoService(get_uow(), get_grupos_stream_service())


def get_grupo_service_factory() -> Callable[[], GrupoService]:
    """O construtor do `GrupoService`, para a rota que só o usa em parte das chamadas.

    Montar o serviço lê as settings do banco. O roteiro da Quali só lê o grupo
    quando o foco é uma das quatro chaves; sem isso, a rota não pode depender dele.
    """
    return get_grupo_service


def get_preview_service() -> PreviewService:
    return PreviewService(get_uow())


def get_persona_generation_service() -> PersonaGenerationService:
    return PersonaGenerationService(
        get_uow,
        concurrency=get_settings().personas_concurrency,
        event_bus=get_grupos_stream_service(),
    )


def get_entrevista_service() -> EntrevistaService:
    return EntrevistaService(
        get_uow(), get_uow, max_workers=get_settings().interview_max_workers
    )


def get_entrevista_service_factory() -> Callable[[], EntrevistaService]:
    """O construtor do `EntrevistaService`, para a geração do roteiro: ela só grava
    no rascunho quando chega um `pesquisa_id`, e sem ele não toca o banco."""
    return get_entrevista_service


def get_sintese_service() -> SinteseService:
    return SinteseService(get_uow)


def get_questionario_service() -> QuestionarioService:
    return QuestionarioService()




def get_settings_service() -> SettingsService:
    return SettingsService(get_uow(), get_settings())


def get_orquestracao_service() -> OrquestracaoService:
    from personas_sinteticas_quali.adapters.messaging import (
        RedisJobStore,
        build_orchestration_queue,
        get_redis_async_client,
    )

    return OrquestracaoService(
        build_orchestration_queue(),
        RedisJobStore(get_redis_async_client()),
        get_uow,
        get_grupos_stream_service(),
    )


def get_job_ticket_service() -> JobTicketService:
    s = get_settings()
    return JobTicketService(
        ticket_secret=s.sse_ticket_secret,
        ticket_ttl=s.orquestracao_ticket_ttl_seconds,
    )


def get_orquestracao_stream_service() -> OrquestracaoStreamService:
    from personas_sinteticas_quali.adapters.messaging import (
        RedisJobStore,
        get_redis_async_client,
    )

    s = get_settings()
    return OrquestracaoStreamService(
        RedisJobStore(get_redis_async_client()),
        poll_seconds=s.orquestracao_stream_poll_seconds,
    )
