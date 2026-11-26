"""Ports: contratos (Protocols) que o núcleo exige dos adapters."""

from personas_sinteticas_quali.ports.llm import (
    LLMCallContext,
    LLMClient,
    LLMUsage,
    LLMUsageSink,
    RespostaTruncada,
)
from personas_sinteticas_quali.ports.repositories import (
    CapacidadeTenantReader,
    EntrevistaRepository,
    GrupoRepository,
    PersonaRepository,
    PreviewRepository,
    SettingRepository,
    SinteseRepository,
    UserDirectory,
)
from personas_sinteticas_quali.ports.unit_of_work import UnitOfWork

__all__ = [
    "CapacidadeTenantReader",
    "LLMClient",
    "LLMCallContext",
    "LLMUsage",
    "LLMUsageSink",
    "EntrevistaRepository",
    "GrupoRepository",
    "PersonaRepository",
    "PreviewRepository",
    "RespostaTruncada",
    "SettingRepository",
    "SinteseRepository",
    "UserDirectory",
    "UnitOfWork",
]
