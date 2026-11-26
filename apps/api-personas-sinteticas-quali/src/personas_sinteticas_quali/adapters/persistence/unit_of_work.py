"""Implementação do port UnitOfWork sobre uma AsyncSession."""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from personas_sinteticas_quali.adapters.persistence.repositories import (
    SQLAlchemyEntrevistaRepository,
    SQLAlchemyGrupoRepository,
    SQLAlchemyPersonaRepository,
    SQLAlchemyPreviewRepository,
    SQLAlchemySettingRepository,
    SQLAlchemySinteseRepository,
)
from personas_sinteticas_quali.adapters.persistence.user_directory import SQLAlchemyUserDirectory


class SQLAlchemyUnitOfWork:
    """Uma unidade de trabalho = uma transação sobre uma AsyncSession.

    Os repositórios de personas/grupos/previews compartilham a mesma sessão
    (commit/rollback atômicos). O `users` (UserDirectory) faz leituras
    independentes em `public.*` com sessões próprias (fora da transação).
    """

    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory
        self.users = SQLAlchemyUserDirectory(session_factory)

    async def __aenter__(self) -> "SQLAlchemyUnitOfWork":
        self._session = self._session_factory()
        self.personas = SQLAlchemyPersonaRepository(self._session)
        self.grupos = SQLAlchemyGrupoRepository(self._session)
        self.previews = SQLAlchemyPreviewRepository(self._session)
        self.entrevistas = SQLAlchemyEntrevistaRepository(self._session)
        self.sinteses = SQLAlchemySinteseRepository(self._session)
        self.settings = SQLAlchemySettingRepository(self._session)
        return self

    async def __aexit__(self, exc_type, exc, tb) -> None:
        if exc_type is not None:
            await self._session.rollback()
        await self._session.close()

    async def commit(self) -> None:
        await self._session.commit()
