"""Client layer: the guidelines and context documents MJV keeps per customer (spec
``2026-09-22-personalizacao-do-cliente-design.md`` §4).

A layer belongs to one customer (``tenant_id``) and, optionally, to one squad for that
customer (``squad_slug``): the customer's own layer has no squad. Each layer has at most one
``diretrizes`` document and any number of ``documento`` ones. A document's body is Markdown
the Studio already extracted (typed text, an uploaded file) or the readable text of a captured
web page (``origem = link``, which can be captured again).

The limits keep a layer small enough to travel inside a session prompt; the messages of the
validation errors are shown as is by the Studio, so they are in Portuguese.
"""

from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from urllib.parse import urlsplit
from uuid import UUID

from app.shared.domain.errors import ValidationError

MAX_GUIDELINES_CHARS = 20_000
MAX_DOCUMENT_CHARS = 100_000
MAX_NAME_CHARS = 200
MAX_DESCRIPTION_CHARS = 2_000
MAX_TENANT_CHARS = 200
MAX_SQUAD_SLUG_CHARS = 200
MAX_URL_CHARS = 2_048

LINK_SOURCE_TYPE = "url"
FILE_SOURCE_TYPE = "arquivo"


class LayerDocKind(StrEnum):
    GUIDELINES = "diretrizes"
    DOCUMENT = "documento"


class LayerDocOrigin(StrEnum):
    TEXT = "texto"
    LINK = "link"
    FILE = "arquivo"


class PageCaptureError(ValidationError):
    """A link could not be captured (refused address, timeout, not a readable page…). The
    message says why in words the Studio shows; it never carries the page content."""

    code = "page_capture_failed"


@dataclass(frozen=True, slots=True)
class LayerKey:
    """Whose layer: a customer, and optionally one squad for that customer."""

    tenant_id: str
    squad_slug: str | None = None

    @classmethod
    def of(cls, tenant_id: str, squad_slug: str | None = None) -> "LayerKey":
        tenant = (tenant_id or "").strip()
        if not tenant or len(tenant) > MAX_TENANT_CHARS:
            raise ValidationError("Cliente inválido.")
        squad = (squad_slug or "").strip() or None
        if squad is not None and len(squad) > MAX_SQUAD_SLUG_CHARS:
            raise ValidationError("Squad inválido.")
        return cls(tenant_id=tenant, squad_slug=squad)


@dataclass(frozen=True, slots=True)
class LayerSource:
    """Where a document came from: the captured URL, or the uploaded file's name."""

    locator: str
    type: str
    captured_at: datetime | None = None


@dataclass(frozen=True, slots=True)
class ClientLayerDoc:
    id: UUID
    key: LayerKey
    kind: LayerDocKind
    name: str
    description: str
    body_md: str
    origin: LayerDocOrigin
    source: LayerSource | None
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class ClientLayer:
    guidelines: ClientLayerDoc | None = None
    documents: tuple[ClientLayerDoc, ...] = ()

    @property
    def is_empty(self) -> bool:
        return self.guidelines is None and not self.documents


def _n(value: int) -> str:
    """``20000`` → ``20.000`` (the Studio's locale)."""
    return f"{value:,}".replace(",", ".")


def clean_guidelines(body_md: str) -> str:
    """Trimmed guidelines; blank means "no guidelines" (the caller deletes them)."""
    body = (body_md or "").strip()
    if len(body) > MAX_GUIDELINES_CHARS:
        raise ValidationError(
            f"As diretrizes passam do limite de {_n(MAX_GUIDELINES_CHARS)} caracteres "
            f"({_n(len(body))}). Resuma o texto e tente de novo."
        )
    return body


def clean_name(name: str) -> str:
    cleaned = " ".join((name or "").split())
    if not cleaned:
        raise ValidationError("Dê um nome ao documento.")
    if len(cleaned) > MAX_NAME_CHARS:
        raise ValidationError(f"O nome do documento passa de {MAX_NAME_CHARS} caracteres.")
    return cleaned


def clean_description(description: str | None) -> str:
    cleaned = (description or "").strip()
    if len(cleaned) > MAX_DESCRIPTION_CHARS:
        raise ValidationError(
            f"A descrição do documento passa de {MAX_DESCRIPTION_CHARS} caracteres."
        )
    return cleaned


def clean_document_body(body_md: str) -> str:
    body = (body_md or "").strip()
    if not body:
        raise ValidationError("O documento está vazio.")
    if len(body) > MAX_DOCUMENT_CHARS:
        raise ValidationError(
            f"O documento passa do limite de {_n(MAX_DOCUMENT_CHARS)} caracteres "
            f"({_n(len(body))}). Divida ou resuma o conteúdo."
        )
    return body


def clip_captured_text(text: str) -> str:
    """A captured page is cut at the document limit instead of being refused."""
    return text.strip()[:MAX_DOCUMENT_CHARS].strip()


def check_link_url(url: str) -> str:
    """Syntactic check of a link to capture: absolute ``http``/``https`` with a host and no
    credentials. Whether the host is a public address is the fetcher's job (it resolves it)."""
    cleaned = (url or "").strip()
    if not cleaned or len(cleaned) > MAX_URL_CHARS:
        raise PageCaptureError("Informe um endereço válido (http ou https).")
    try:
        parts = urlsplit(cleaned)
        port = parts.port
    except ValueError as exc:
        raise PageCaptureError("Informe um endereço válido (http ou https).") from exc
    if parts.scheme not in {"http", "https"} or not parts.hostname:
        raise PageCaptureError("Só é possível capturar endereços http ou https.")
    if parts.username or parts.password:
        raise PageCaptureError("O endereço não pode conter usuário ou senha.")
    if port is not None and port <= 0:
        raise PageCaptureError("Informe um endereço válido (http ou https).")
    return cleaned


def link_name(title: str, url: str) -> str:
    """The name of a captured document: the page title, else the host."""
    name = " ".join((title or "").split())
    if not name:
        name = urlsplit(url).hostname or url
    return name[:MAX_NAME_CHARS]
