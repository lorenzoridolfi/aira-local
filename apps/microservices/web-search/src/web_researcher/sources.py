"""Admissão, identidade e projeção das fontes, sem aquisição de conteúdo."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal
from urllib.parse import SplitResult, urlsplit, urlunsplit


@dataclass(frozen=True)
class QueryGroup:
    """Consulta e posição que determinam a propriedade dos candidatos."""

    ordinal: int
    query: str
    origin: Literal["initial", "planned", "literal_repeat", "supplied"]


@dataclass(frozen=True)
class Candidate:
    """Primeira descoberta de uma URL admitida, com preview não canônico."""

    key: str
    url: str
    group_ordinal: int
    discovery_index: int
    title: str | None = None
    published_at: str | None = None
    preview: str | None = None


@dataclass(frozen=True)
class PreparedDocument:
    """Texto canônico integral obtido para um candidato."""

    candidate: Candidate
    raw_content: str


@dataclass(frozen=True)
class SelectedChunk:
    """Trecho selecionado; índice e score são somente dados internos."""

    key: str
    content: str
    index: int
    score: float | None = None


class URLAdmissionError(ValueError):
    """Erro de admissão que expõe somente uma razão controlada."""

    def __init__(self, reason: str) -> None:
        """Guarda a razão sem incluir a entrada rejeitada."""
        self.reason = reason
        super().__init__(reason)


class SourceURLsError(ValueError):
    """Conjunto de índices inválidos da entrada fornecida."""

    def __init__(self, errors: tuple[tuple[int, str], ...]) -> None:
        """Expõe todos os índices e razões, sem reproduzir URLs."""
        self.errors = errors
        super().__init__(
            "source_urls: " + ", ".join(f"{index}:{reason}" for index, reason in errors)
        )


def _parse_url(value: object, *, provided: bool) -> tuple[str, SplitResult]:
    """Valida a sintaxe HTTP(S) antes de qualquer evento ou aquisição."""
    if not isinstance(value, str):
        raise URLAdmissionError("INVALID_TYPE")
    address = value.strip()
    if not address:
        raise URLAdmissionError("EMPTY")
    if any(char.isspace() or ord(char) < 32 or ord(char) == 127 for char in address):
        raise URLAdmissionError("SYNTAX")
    if "\\" in address:
        raise URLAdmissionError("SYNTAX")
    scheme_end = address.find("://")
    has_scheme = scheme_end >= 0 and not any(
        delimiter in address[:scheme_end] for delimiter in "/?#"
    )
    if provided and not has_scheme:
        if address.lower().startswith(("http:", "https:")):
            raise URLAdmissionError("SYNTAX")
        address = "https://" + address
    try:
        parts = urlsplit(address)
        hostname = parts.hostname
    except ValueError:
        raise URLAdmissionError("SYNTAX") from None
    if parts.scheme.lower() not in {"http", "https"}:
        raise URLAdmissionError("SCHEME")
    if parts.username is not None or parts.password is not None:
        raise URLAdmissionError("USERINFO")
    if not hostname or not hostname.rstrip("."):
        raise URLAdmissionError("HOST")
    try:
        _ = parts.port
    except ValueError:
        raise URLAdmissionError("PORT") from None
    if parts.netloc.endswith(":"):
        raise URLAdmissionError("PORT")
    return address, parts


def admit_url(value: object, *, provided: bool = False) -> tuple[str, str]:
    """Retorna endereço de acesso e chave conservadora de uma URL admitida.

    Args:
        value: URL fornecida ou retornada pelo Search.
        provided: Permite acrescentar HTTPS e normalizar a entrada fornecida.

    Returns:
        Endereço admitido e chave interna de deduplicação.

    Raises:
        URLAdmissionError: Quando a entrada viola a admissão HTTP(S).
    """
    address, parts = _parse_url(value, provided=provided)
    host = (parts.hostname or "").lower().rstrip(".")
    if ":" in host:
        host = f"[{host}]"
    # A representação explícita da porta permanece parte da identidade.
    authority = parts.netloc
    port_text = (
        authority.split("]", 1)[1]
        if authority.startswith("[")
        else authority[len(parts.hostname or "") :]
    )
    normalized = (
        parts.scheme.lower(),
        host + port_text,
        parts.path.rstrip("/"),
        parts.query,
        "",
    )
    key = urlunsplit(normalized)
    return (key if provided else address.split("#", 1)[0]), key


def admit_source_urls(values: list[str] | None) -> tuple[tuple[str, str], ...]:
    """Admite toda a entrada e agrega erros antes de retornar qualquer URL.

    Args:
        values: URLs opcionais recebidas pelo construtor.

    Returns:
        Pares de endereço e chave na ordem fornecida.

    Raises:
        SourceURLsError: Quando um ou mais índices são inválidos.
    """
    admitted = []
    errors = []
    for index, value in enumerate(values or []):
        try:
            admitted.append(admit_url(value, provided=True))
        except URLAdmissionError as error:
            errors.append((index, error.reason))
    if errors:
        raise SourceURLsError(tuple(errors))
    return tuple(admitted)


def project_source(document: PreparedDocument) -> dict[str, Any]:
    """Projeta uma fonte integral, inclusive quando nenhum trecho foi selecionado."""
    candidate = document.candidate
    result: dict[str, Any] = {
        "url": candidate.url,
        "raw_content": document.raw_content,
    }
    if candidate.title:
        result["title"] = candidate.title
    if candidate.published_at:
        result["published_at"] = candidate.published_at
    return result


def project_chunk(chunk: SelectedChunk, candidate: Candidate) -> dict[str, Any]:
    """Projeta um trecho sem expor chave canônica, índice ou score."""
    result: dict[str, Any] = {"url": candidate.url, "content": chunk.content}
    if candidate.title:
        result["title"] = candidate.title
    return result
