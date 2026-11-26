"""Outbound ports of the client layer: where the documents live and how a link is captured."""

from dataclasses import dataclass
from typing import Protocol
from uuid import UUID

from app.modules.admin.domain.client_layer import ClientLayer, ClientLayerDoc, LayerKey


class ClientLayerRepository(Protocol):
    """Documents of a layer. Every read and write is scoped by the whole :class:`LayerKey`
    (customer and squad): a document of another customer, or of another layer of the same
    customer, does not exist for the caller."""

    async def layer(self, key: LayerKey) -> ClientLayer:
        """The layer's guidelines and documents (documents by name)."""
        ...

    async def get(self, key: LayerKey, doc_id: UUID) -> ClientLayerDoc | None: ...

    async def save_guidelines(self, doc: ClientLayerDoc, *, by: str) -> ClientLayerDoc:
        """Insert the layer's guidelines, or replace the body of the existing ones (their id
        is kept). Returns what is stored."""
        ...

    async def delete_guidelines(self, key: LayerKey) -> None: ...

    async def add(self, doc: ClientLayerDoc, *, by: str) -> ClientLayerDoc: ...

    async def update(self, doc: ClientLayerDoc, *, by: str) -> ClientLayerDoc | None:
        """Replace name, description, body, source and ``updated_at``. ``None`` when gone."""
        ...

    async def delete(self, key: LayerKey, doc_id: UUID) -> bool: ...


@dataclass(frozen=True, slots=True)
class CapturedPage:
    """The readable text of a fetched page (already stripped of markup)."""

    url: str
    title: str
    text: str


class PageFetcher(Protocol):
    async def fetch(self, url: str) -> CapturedPage:
        """Fetch a public web page. Raises ``PageCaptureError`` when the address is refused
        (not http/https, private/loopback/link-local) or the page cannot be read."""
        ...
