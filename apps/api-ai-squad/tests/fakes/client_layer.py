"""In-memory ``ClientLayerRepository`` and a scripted ``PageFetcher`` for the client layer."""

from collections.abc import Callable
from dataclasses import dataclass, field, replace
from uuid import UUID

from app.modules.admin.application.ports.client_layer import CapturedPage
from app.modules.admin.domain.client_layer import (
    ClientLayer,
    ClientLayerDoc,
    LayerDocKind,
    LayerKey,
    PageCaptureError,
)


@dataclass
class InMemoryClientLayerRepository:
    """What the SQL adapter does, over a dict: every lookup matches the whole layer key."""

    docs: dict[UUID, ClientLayerDoc] = field(default_factory=dict)
    writers: list[str] = field(default_factory=list)

    async def layer(self, key: LayerKey) -> ClientLayer:
        mine = sorted((d for d in self.docs.values() if d.key == key), key=lambda d: d.name)
        return ClientLayer(
            guidelines=next((d for d in mine if d.kind is LayerDocKind.GUIDELINES), None),
            documents=tuple(d for d in mine if d.kind is LayerDocKind.DOCUMENT),
        )

    async def get(self, key: LayerKey, doc_id: UUID) -> ClientLayerDoc | None:
        found = self.docs.get(doc_id)
        return found if found is not None and found.key == key else None

    async def save_guidelines(self, doc: ClientLayerDoc, *, by: str) -> ClientLayerDoc:
        self.writers.append(by)
        current = (await self.layer(doc.key)).guidelines
        stored = (
            doc
            if current is None
            else replace(current, body_md=doc.body_md, updated_at=doc.updated_at)
        )
        self.docs[stored.id] = stored
        return stored

    async def delete_guidelines(self, key: LayerKey) -> None:
        current = (await self.layer(key)).guidelines
        if current is not None:
            del self.docs[current.id]

    async def add(self, doc: ClientLayerDoc, *, by: str) -> ClientLayerDoc:
        self.writers.append(by)
        self.docs[doc.id] = doc
        return doc

    async def update(self, doc: ClientLayerDoc, *, by: str) -> ClientLayerDoc | None:
        if await self.get(doc.key, doc.id) is None:
            return None
        self.writers.append(by)
        self.docs[doc.id] = doc
        return doc

    async def delete(self, key: LayerKey, doc_id: UUID) -> bool:
        if await self.get(key, doc_id) is None:
            return False
        del self.docs[doc_id]
        return True


@dataclass
class ScriptedPageFetcher:
    """url → page; an unknown url fails like a refused capture. ``on_fetch`` may raise."""

    pages: dict[str, CapturedPage] = field(default_factory=dict)
    fetched: list[str] = field(default_factory=list)
    on_fetch: Callable[[str], None] | None = None

    def add(self, url: str, text: str, title: str = "") -> None:
        self.pages[url] = CapturedPage(url=url, title=title, text=text)

    async def fetch(self, url: str) -> CapturedPage:
        self.fetched.append(url)
        if self.on_fetch is not None:
            self.on_fetch(url)
        page = self.pages.get(url)
        if page is None:
            raise PageCaptureError("Não foi possível acessar a página.")
        return page
