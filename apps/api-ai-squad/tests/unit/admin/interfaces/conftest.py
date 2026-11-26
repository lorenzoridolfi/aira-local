"""Fixtures of the admin route tests (see ``admin_http``)."""

from collections.abc import AsyncIterator

import httpx
import pytest

from tests.fakes.admin_library import LibraryStore
from tests.fakes.admin_ports import (
    InMemoryExecutableWorkflowView,
    RecordingCatalogChangeListener,
    RecordingDossierSliceSync,
    ScriptedCastAdvisor,
)
from tests.fakes.tokens import TokenIssuer

from .admin_http import Env, admin_use_cases, make_app


@pytest.fixture(scope="module")
def issuer() -> TokenIssuer:
    return TokenIssuer()


@pytest.fixture
async def env(issuer: TokenIssuer) -> AsyncIterator[Env]:
    store = LibraryStore()
    listener = RecordingCatalogChangeListener()
    sync = RecordingDossierSliceSync()
    view = InMemoryExecutableWorkflowView()
    advisor = ScriptedCastAdvisor()
    app = make_app(issuer, admin_use_cases(store, listener, sync, view, advisor))
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as http:
        yield Env(
            store=store,
            http=http,
            issuer=issuer,
            sync=sync,
            listener=listener,
            view=view,
            advisor=advisor,
        )
