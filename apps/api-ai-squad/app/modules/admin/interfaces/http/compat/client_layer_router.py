"""``/squad/clients/{tenant}/layer``: the client layer the Studio reads and writes.

Contract of the web's ``use-client-layer`` (camelCase), ``mjv-admin`` only. ``?squad=<slug>``
picks the layer of that squad for the customer; without it, the customer's own layer.

- ``GET {base}`` → ``{diretrizes: Doc | null, documentos: Doc[]}``
- ``PUT {base}/diretrizes`` ``{corpoMd}`` → 200 with the Doc; a blank body deletes them (204).
- ``POST {base}/docs`` ``{nome, descricao?, corpoMd, origem: texto|arquivo, arquivo?}`` → 201.
- ``POST {base}/docs/link`` ``{url}`` → 201; the page could not be captured → 422.
- ``PUT {base}/docs/{id}`` ``{nome?, descricao?, corpoMd?}`` → 200.
- ``POST {base}/docs/{id}/refresh`` → 200; only a document captured from a link (else 422).
- ``DELETE {base}/docs/{id}`` → 204.

A document of another customer or layer, or an id that is not a UUID, is a 404. Over-long
bodies are a 422 whose ``detail`` the Studio shows as is.
"""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Path, Query, Response, status
from pydantic import BaseModel, ConfigDict, StrictStr
from pydantic.alias_generators import to_camel

from app.modules.admin.application.ports.inbound.client_layer import ClientLayerApi
from app.modules.admin.domain.client_layer import (
    ClientLayer,
    ClientLayerDoc,
    LayerDocOrigin,
    LayerKey,
    LayerSource,
)
from app.modules.admin.interfaces.http.dependencies import Admin, MjvAdmin
from app.shared.domain.errors import NotFoundError

PREFIX = "/squad/clients"

router = APIRouter(prefix=PREFIX, tags=["compat-client-layer"])

Tenant = Annotated[str, Path(min_length=1, max_length=200)]
SquadQuery = Annotated[
    str | None, Query(alias="squad", max_length=200, description="Camada do squad x cliente")
]


def _client_layer(admin: Admin) -> ClientLayerApi:
    return admin.client_layer


Layers = Annotated[ClientLayerApi, Depends(_client_layer)]


def _key(tenant: str, squad: str | None) -> LayerKey:
    return LayerKey.of(tenant, squad)


def _doc_id(raw: str) -> UUID:
    try:
        return UUID(raw)
    except ValueError as exc:
        raise NotFoundError("Documento não encontrado.") from exc


class _Camel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


class FonteOut(BaseModel):
    localizador: str
    tipo: str
    capturado_em: datetime | None = None

    @classmethod
    def of(cls, source: LayerSource | None) -> "FonteOut | None":
        if source is None:
            return None
        return cls(localizador=source.locator, tipo=source.type, capturado_em=source.captured_at)


class DocOut(_Camel):
    id: str
    kind: Literal["diretrizes", "documento"]
    nome: str
    descricao: str
    corpo_md: str
    origem: Literal["texto", "link", "arquivo"]
    fonte: FonteOut | None
    atualizado_em: datetime

    @classmethod
    def of(cls, doc: ClientLayerDoc) -> "DocOut":
        return cls(
            id=str(doc.id),
            kind=doc.kind.value,
            nome=doc.name,
            descricao=doc.description,
            corpo_md=doc.body_md,
            origem=doc.origin.value,
            fonte=FonteOut.of(doc.source),
            atualizado_em=doc.updated_at,
        )


class LayerOut(_Camel):
    diretrizes: DocOut | None
    documentos: list[DocOut]

    @classmethod
    def of(cls, layer: ClientLayer) -> "LayerOut":
        return cls(
            diretrizes=DocOut.of(layer.guidelines) if layer.guidelines is not None else None,
            documentos=[DocOut.of(doc) for doc in layer.documents],
        )


class DiretrizesIn(_Camel):
    corpo_md: StrictStr


class NovoDocumentoIn(_Camel):
    nome: StrictStr
    descricao: StrictStr | None = None
    corpo_md: StrictStr
    origem: Literal["texto", "arquivo"] = "texto"
    arquivo: StrictStr | None = None


class LinkIn(_Camel):
    url: StrictStr


class DocumentoPatchIn(_Camel):
    nome: StrictStr | None = None
    descricao: StrictStr | None = None
    corpo_md: StrictStr | None = None


@router.get(
    "/{tenant}/layer",
    summary="Estúdio: camada do cliente (ou do squad x cliente) (mjv-admin)",
    response_model=LayerOut,
    response_model_by_alias=True,
)
async def get_layer(
    tenant: Tenant, caller: MjvAdmin, layers: Layers, squad: SquadQuery = None
) -> LayerOut:
    return LayerOut.of(await layers.get_layer(_key(tenant, squad), caller.principal))


@router.put(
    "/{tenant}/layer/diretrizes",
    summary="Estúdio: grava as diretrizes da camada; corpo vazio apaga (mjv-admin)",
    responses={204: {"description": "Diretrizes apagadas"}},
    response_model=DocOut,
    response_model_by_alias=True,
)
async def save_guidelines(
    tenant: Tenant,
    body: DiretrizesIn,
    caller: MjvAdmin,
    layers: Layers,
    squad: SquadQuery = None,
) -> DocOut | Response:
    saved = await layers.save_guidelines(_key(tenant, squad), body.corpo_md, caller.principal)
    if saved is None:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    return DocOut.of(saved)


@router.post(
    "/{tenant}/layer/docs",
    summary="Estúdio: cria um documento de contexto (texto ou arquivo) (mjv-admin)",
    status_code=status.HTTP_201_CREATED,
    response_model=DocOut,
    response_model_by_alias=True,
)
async def create_document(
    tenant: Tenant,
    body: NovoDocumentoIn,
    caller: MjvAdmin,
    layers: Layers,
    squad: SquadQuery = None,
) -> DocOut:
    from_file = (body.arquivo or "") if body.origem == LayerDocOrigin.FILE.value else None
    doc = await layers.create_document(
        _key(tenant, squad),
        name=body.nome,
        description=body.descricao,
        body_md=body.corpo_md,
        from_file=from_file,
        principal=caller.principal,
    )
    return DocOut.of(doc)


@router.post(
    "/{tenant}/layer/docs/link",
    summary="Estúdio: captura uma página pública como documento (mjv-admin)",
    status_code=status.HTTP_201_CREATED,
    response_model=DocOut,
    response_model_by_alias=True,
)
async def capture_link(
    tenant: Tenant, body: LinkIn, caller: MjvAdmin, layers: Layers, squad: SquadQuery = None
) -> DocOut:
    doc = await layers.capture_link(_key(tenant, squad), body.url, caller.principal)
    return DocOut.of(doc)


@router.put(
    "/{tenant}/layer/docs/{doc_id}",
    summary="Estúdio: edita nome, descrição ou corpo de um documento (mjv-admin)",
    response_model=DocOut,
    response_model_by_alias=True,
)
async def update_document(
    tenant: Tenant,
    doc_id: str,
    body: DocumentoPatchIn,
    *,
    caller: MjvAdmin,
    layers: Layers,
    squad: SquadQuery = None,
) -> DocOut:
    key = _key(tenant, squad)
    doc = await layers.update_document(
        key,
        _doc_id(doc_id),
        name=body.nome,
        description=body.descricao,
        body_md=body.corpo_md,
        principal=caller.principal,
    )
    return DocOut.of(doc)


@router.post(
    "/{tenant}/layer/docs/{doc_id}/refresh",
    summary="Estúdio: recaptura um documento vindo de link (mjv-admin)",
    response_model=DocOut,
    response_model_by_alias=True,
)
async def refresh_link(
    tenant: Tenant, doc_id: str, caller: MjvAdmin, layers: Layers, squad: SquadQuery = None
) -> DocOut:
    key = _key(tenant, squad)
    return DocOut.of(await layers.refresh_link(key, _doc_id(doc_id), caller.principal))


@router.delete(
    "/{tenant}/layer/docs/{doc_id}",
    summary="Estúdio: exclui um documento (mjv-admin)",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_document(
    tenant: Tenant, doc_id: str, caller: MjvAdmin, layers: Layers, squad: SquadQuery = None
) -> Response:
    key = _key(tenant, squad)
    await layers.delete_document(key, _doc_id(doc_id), caller.principal)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
