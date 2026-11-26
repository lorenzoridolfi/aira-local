"""Adapts the admin's client layer repository to the orchestration ``ClientLayerSource`` port.

The modules are independent (import-linter): the admin returns its own ``ClientLayer`` and
only the composition root, which sees both modules, converts it field by field.
"""

from collections.abc import Sequence

from app.modules.admin.application.ports.client_layer import ClientLayerRepository
from app.modules.admin.domain.client_layer import ClientLayer, LayerKey
from app.modules.orchestration.application.ports.outbound.client_layer import (
    ClientReference,
    ClientReferenceScope,
)


def _references(layer: ClientLayer, scope: ClientReferenceScope) -> list[ClientReference]:
    out: list[ClientReference] = []
    if layer.guidelines is not None:
        out.append(
            ClientReference(
                scope=scope,
                guidelines=True,
                title=layer.guidelines.name,
                description="",
                body=layer.guidelines.body_md,
            )
        )
    out.extend(
        ClientReference(
            scope=scope,
            guidelines=False,
            title=doc.name,
            description=doc.description,
            body=doc.body_md,
        )
        for doc in layer.documents
    )
    return out


class ClientLayerBridge:
    """Implements ``ClientLayerSource`` on top of :class:`ClientLayerRepository`."""

    def __init__(self, repository: ClientLayerRepository) -> None:
        self._repository = repository

    async def references(self, *, tenant_id: str, squad_slug: str) -> Sequence[ClientReference]:
        client = await self._repository.layer(LayerKey(tenant_id=tenant_id))
        squad = await self._repository.layer(LayerKey(tenant_id=tenant_id, squad_slug=squad_slug))
        return [
            *_references(client, ClientReferenceScope.CLIENT),
            *_references(squad, ClientReferenceScope.SQUAD),
        ]
