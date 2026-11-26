"""Fronteira transacional: um caso de uso = uma transação.

Agrega os repositórios de uma unidade de trabalho. Os repos de entrevistas/
sínteses/settings (P2/P3) estenderão este Protocol quando forem implementados.
"""

from __future__ import annotations

from typing import Protocol, Self, runtime_checkable

from personas_sinteticas_quali.ports.repositories import (
    EntrevistaRepository,
    GrupoRepository,
    PersonaRepository,
    PreviewRepository,
    SettingRepository,
    SinteseRepository,
    UserDirectory,
)


@runtime_checkable
class UnitOfWork(Protocol):
    personas: PersonaRepository
    grupos: GrupoRepository
    previews: PreviewRepository
    entrevistas: EntrevistaRepository
    sinteses: SinteseRepository
    settings: SettingRepository
    users: UserDirectory

    async def __aenter__(self) -> Self: ...

    async def __aexit__(self, *args) -> None: ...

    async def commit(self) -> None: ...
