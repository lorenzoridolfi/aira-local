"""Inbound port of the client layer (``/squad/clients/{tenant}/layer``, ``mjv-admin`` only)."""

from typing import Protocol
from uuid import UUID

from app.modules.admin.domain.client_layer import ClientLayer, ClientLayerDoc, LayerKey
from app.shared.application.principal import Principal


class ClientLayerApi(Protocol):
    async def get_layer(self, key: LayerKey, principal: Principal) -> ClientLayer: ...

    async def save_guidelines(
        self, key: LayerKey, body_md: str, principal: Principal
    ) -> ClientLayerDoc | None:
        """Write the layer's guidelines; a blank body deletes them (``None``)."""
        ...

    async def create_document(
        self,
        key: LayerKey,
        *,
        name: str,
        description: str | None,
        body_md: str,
        from_file: str | None,
        principal: Principal,
    ) -> ClientLayerDoc:
        """A typed (``from_file is None``) or uploaded document."""
        ...

    async def capture_link(
        self, key: LayerKey, url: str, principal: Principal
    ) -> ClientLayerDoc: ...

    async def update_document(
        self,
        key: LayerKey,
        doc_id: UUID,
        *,
        name: str | None,
        description: str | None,
        body_md: str | None,
        principal: Principal,
    ) -> ClientLayerDoc: ...

    async def refresh_link(
        self, key: LayerKey, doc_id: UUID, principal: Principal
    ) -> ClientLayerDoc: ...

    async def delete_document(self, key: LayerKey, doc_id: UUID, principal: Principal) -> None: ...
