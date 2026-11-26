"""Tradução de erros de domínio → HTTP, uma vez para todas as rotas."""

from __future__ import annotations

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse

from personas_sinteticas_quali.domain.errors import (
    DependenciaIndisponivel,
    DomainError,
    EntrevistaNaoEncontrada,
    FalhaAoPublicar,
    FilaNaoConfigurada,
    GrupoNaoEncontrado,
    LimiteCapacidadeAtingido,
    PayloadVazio,
    PersonaEmEntrevistaAtiva,
    PersonaNaoEncontrada,
    PreviewNaoEncontrado,
    ProviderNaoConfigurado,
    QuantidadeInvalida,
    RegraDominio,
    RelatorioIndisponivel,
    RoteiroVazio,
    TenantNaoResolvido,
    TicketDeOutroJob,
    TicketInvalido,
)

_ERROR_STATUS: dict[type[DomainError], int] = {
    PersonaNaoEncontrada: status.HTTP_404_NOT_FOUND,
    GrupoNaoEncontrado: status.HTTP_404_NOT_FOUND,
    EntrevistaNaoEncontrada: status.HTTP_404_NOT_FOUND,
    PreviewNaoEncontrado: status.HTTP_404_NOT_FOUND,
    RelatorioIndisponivel: status.HTTP_404_NOT_FOUND,
    QuantidadeInvalida: status.HTTP_400_BAD_REQUEST,
    PayloadVazio: status.HTTP_400_BAD_REQUEST,
    RoteiroVazio: status.HTTP_422_UNPROCESSABLE_CONTENT,
    ProviderNaoConfigurado: status.HTTP_422_UNPROCESSABLE_CONTENT,
    RegraDominio: status.HTTP_422_UNPROCESSABLE_CONTENT,
    TicketInvalido: status.HTTP_401_UNAUTHORIZED,
    TicketDeOutroJob: status.HTTP_403_FORBIDDEN,
    DependenciaIndisponivel: status.HTTP_503_SERVICE_UNAVAILABLE,
    FilaNaoConfigurada: status.HTTP_503_SERVICE_UNAVAILABLE,
    FalhaAoPublicar: status.HTTP_502_BAD_GATEWAY,
    PersonaEmEntrevistaAtiva: status.HTTP_409_CONFLICT,
    LimiteCapacidadeAtingido: status.HTTP_422_UNPROCESSABLE_CONTENT,
    TenantNaoResolvido: status.HTTP_500_INTERNAL_SERVER_ERROR,
}


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(DomainError)
    async def domain_error_handler(_: Request, exc: DomainError) -> JSONResponse:
        status_code = _ERROR_STATUS.get(type(exc), status.HTTP_400_BAD_REQUEST)
        if isinstance(exc, PersonaEmEntrevistaAtiva):
            # 409 com detail-dict (paridade com o serviço original).
            return JSONResponse(
                status_code=status_code,
                content={
                    "detail": {
                        "message": str(exc),
                        "personas_bloqueadas": exc.personas_bloqueadas,
                        "entrevistas_ativas": exc.entrevistas_ativas,
                    }
                },
            )
        if isinstance(exc, LimiteCapacidadeAtingido):
            # 422 com detail-dict: o `code` é o que o front casa para mostrar a
            # mensagem do teto no lugar do erro genérico.
            return JSONResponse(
                status_code=status_code,
                content={
                    "detail": {
                        "code": "limite_capacidade",
                        "message": str(exc),
                        "recurso": exc.recurso,
                        "limite": exc.limite,
                        "em_uso": exc.em_uso,
                    }
                },
            )
        return JSONResponse(
            status_code=status_code,
            content={"detail": f"{type(exc).__name__}: {exc}"},
        )
