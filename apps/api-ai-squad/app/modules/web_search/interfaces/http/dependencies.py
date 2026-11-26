"""Expose the lifespan-owned Web Search service to HTTP routes."""

from typing import Annotated, cast

from fastapi import Depends, Request

from app.modules.web_search.application.service import WebSearchService


def current_service(request: Request) -> WebSearchService:
    """Obtain the configured service without importing the composition root."""
    return cast(WebSearchService, request.app.state.web_search)


Service = Annotated[WebSearchService, Depends(current_service)]
