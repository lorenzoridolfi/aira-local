"""Client layer use cases: the guidelines and context documents of a customer (and of a squad
for that customer) that the Studio edits and the engine reads when a squad personalizes.

``mjv-admin`` only (by role, like the rest of the admin, AD-1). Every operation is scoped by
the whole :class:`LayerKey`: a document id of another customer or layer is a 404. A captured
link is fetched by the :class:`PageFetcher`, which refuses non-public addresses (SSRF).
"""

import logging
from dataclasses import replace
from uuid import UUID

from app.modules.admin.application.ports.client_layer import ClientLayerRepository, PageFetcher
from app.modules.admin.domain.client_layer import (
    FILE_SOURCE_TYPE,
    LINK_SOURCE_TYPE,
    ClientLayer,
    ClientLayerDoc,
    LayerDocKind,
    LayerDocOrigin,
    LayerKey,
    LayerSource,
    PageCaptureError,
    check_link_url,
    clean_description,
    clean_document_body,
    clean_guidelines,
    clean_name,
    clip_captured_text,
    link_name,
)
from app.shared.application.principal import Principal
from app.shared.application.roles import require_mjv_admin
from app.shared.domain.clock import Clock, IdGenerator
from app.shared.domain.errors import NotFoundError, ValidationError

logger = logging.getLogger(__name__)


def _not_found() -> NotFoundError:
    return NotFoundError("Documento não encontrado.")


class ClientLayerService:
    def __init__(
        self,
        *,
        repository: ClientLayerRepository,
        fetcher: PageFetcher,
        clock: Clock,
        ids: IdGenerator,
    ) -> None:
        self._repository = repository
        self._fetcher = fetcher
        self._clock = clock
        self._ids = ids

    async def get_layer(self, key: LayerKey, principal: Principal) -> ClientLayer:
        require_mjv_admin(principal)
        return await self._repository.layer(key)

    async def save_guidelines(
        self, key: LayerKey, body_md: str, principal: Principal
    ) -> ClientLayerDoc | None:
        require_mjv_admin(principal)
        body = clean_guidelines(body_md)
        if not body:
            await self._repository.delete_guidelines(key)
            logger.info("client layer guidelines cleared", extra=_log(key))
            return None
        doc = ClientLayerDoc(
            id=self._ids.new_id(),
            key=key,
            kind=LayerDocKind.GUIDELINES,
            name="Diretrizes",
            description="",
            body_md=body,
            origin=LayerDocOrigin.TEXT,
            source=None,
            updated_at=self._clock.now(),
        )
        saved = await self._repository.save_guidelines(doc, by=principal.sub)
        logger.info("client layer guidelines saved", extra={**_log(key), "chars": len(body)})
        return saved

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
        require_mjv_admin(principal)
        file_name = (from_file or "").strip()
        doc = ClientLayerDoc(
            id=self._ids.new_id(),
            key=key,
            kind=LayerDocKind.DOCUMENT,
            name=clean_name(name),
            description=clean_description(description),
            body_md=clean_document_body(body_md),
            origin=LayerDocOrigin.FILE if from_file is not None else LayerDocOrigin.TEXT,
            source=LayerSource(locator=file_name[:500], type=FILE_SOURCE_TYPE)
            if file_name
            else None,
            updated_at=self._clock.now(),
        )
        created = await self._repository.add(doc, by=principal.sub)
        logger.info("client layer document created", extra={**_log(key), "origin": doc.origin})
        return created

    async def capture_link(self, key: LayerKey, url: str, principal: Principal) -> ClientLayerDoc:
        require_mjv_admin(principal)
        cleaned = check_link_url(url)
        page = await self._fetcher.fetch(cleaned)
        now = self._clock.now()
        doc = ClientLayerDoc(
            id=self._ids.new_id(),
            key=key,
            kind=LayerDocKind.DOCUMENT,
            name=link_name(page.title, cleaned),
            description="",
            body_md=_captured_body(page.text),
            origin=LayerDocOrigin.LINK,
            source=LayerSource(locator=cleaned, type=LINK_SOURCE_TYPE, captured_at=now),
            updated_at=now,
        )
        created = await self._repository.add(doc, by=principal.sub)
        logger.info("client layer link captured", extra=_log(key))
        return created

    async def update_document(
        self,
        key: LayerKey,
        doc_id: UUID,
        *,
        name: str | None,
        description: str | None,
        body_md: str | None,
        principal: Principal,
    ) -> ClientLayerDoc:
        require_mjv_admin(principal)
        current = await self._document(key, doc_id)
        updated = replace(
            current,
            name=clean_name(name) if name is not None else current.name,
            description=clean_description(description)
            if description is not None
            else current.description,
            body_md=clean_document_body(body_md) if body_md is not None else current.body_md,
            updated_at=self._clock.now(),
        )
        saved = await self._repository.update(updated, by=principal.sub)
        if saved is None:
            raise _not_found()
        return saved

    async def refresh_link(
        self, key: LayerKey, doc_id: UUID, principal: Principal
    ) -> ClientLayerDoc:
        require_mjv_admin(principal)
        current = await self._document(key, doc_id)
        if current.origin is not LayerDocOrigin.LINK or current.source is None:
            raise ValidationError("Só documentos capturados de um link podem ser atualizados.")
        url = check_link_url(current.source.locator)
        page = await self._fetcher.fetch(url)
        now = self._clock.now()
        saved = await self._repository.update(
            replace(
                current,
                body_md=_captured_body(page.text),
                source=replace(current.source, captured_at=now),
                updated_at=now,
            ),
            by=principal.sub,
        )
        if saved is None:
            raise _not_found()
        logger.info("client layer link refreshed", extra=_log(key))
        return saved

    async def delete_document(self, key: LayerKey, doc_id: UUID, principal: Principal) -> None:
        require_mjv_admin(principal)
        await self._document(key, doc_id)
        if not await self._repository.delete(key, doc_id):
            raise _not_found()

    async def _document(self, key: LayerKey, doc_id: UUID) -> ClientLayerDoc:
        """A ``documento`` of this layer; the guidelines are written by their own route."""
        found = await self._repository.get(key, doc_id)
        if found is None or found.kind is not LayerDocKind.DOCUMENT:
            raise _not_found()
        return found


def _captured_body(text: str) -> str:
    body = clip_captured_text(text)
    if not body:
        raise PageCaptureError("A página não tem texto legível para capturar.")
    return body


def _log(key: LayerKey) -> dict[str, object]:
    return {"tenant_id": key.tenant_id, "squad": key.squad_slug}
