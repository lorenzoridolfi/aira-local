"""``PageFetcher`` over ``httpx``: captures a public web page as readable text.

SSRF protection: only ``http``/``https``; the host is resolved before every request (the first
one and every redirect hop, followed by hand) and refused unless ALL its addresses are public
(``ipaddress.is_global``: no private, loopback, link-local, CGNAT, multicast or reserved
range; an IPv4-mapped IPv6 address is judged by its IPv4). The whole capture has a 10 s
deadline and reads at most :data:`MAX_BYTES`.

Known limit: the connection resolves the name again, so a DNS answer that changes between the
check and the connect (rebinding with TTL 0) is not covered here; an egress policy of the
network is the complete answer to that.

The HTML is reduced to text with the standard library (``html.parser``): ``script``,
``style`` and similar blocks are dropped, block elements become line breaks, headings and list
items keep a light Markdown mark.
"""

import asyncio
import ipaddress
import re
import socket
from collections.abc import Awaitable, Callable, Sequence
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

import httpx

from app.modules.admin.application.ports.client_layer import CapturedPage
from app.modules.admin.domain.client_layer import PageCaptureError, check_link_url

TIMEOUT_SECONDS = 10.0
MAX_BYTES = 2 * 1024 * 1024
MAX_REDIRECTS = 5
USER_AGENT = "AIRA-Squad/4 (+captura de referencia do cliente)"
_READABLE_TYPES = ("text/html", "application/xhtml+xml", "text/plain")

Resolver = Callable[[str, int], Awaitable[Sequence[str]]]


async def system_resolver(host: str, port: int) -> Sequence[str]:
    """Every address ``host`` resolves to (``getaddrinfo``, off the event loop)."""
    infos = await asyncio.get_running_loop().getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return [str(info[4][0]) for info in infos]


def is_public_address(address: str) -> bool:
    try:
        ip = ipaddress.ip_address(address.split("%", 1)[0])
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


class HttpxPageFetcher:
    """``resolver`` and ``transport`` are injectable so tests run without network."""

    def __init__(
        self,
        *,
        resolver: Resolver = system_resolver,
        transport: httpx.AsyncBaseTransport | None = None,
        timeout_seconds: float = TIMEOUT_SECONDS,
        max_bytes: int = MAX_BYTES,
    ) -> None:
        self._resolve = resolver
        self._transport = transport
        self._timeout = timeout_seconds
        self._max_bytes = max_bytes

    async def fetch(self, url: str) -> CapturedPage:
        try:
            async with asyncio.timeout(self._timeout):
                return await self._fetch(url)
        except TimeoutError as exc:
            raise PageCaptureError("A página demorou demais para responder.") from exc
        except httpx.HTTPError as exc:
            raise PageCaptureError("Não foi possível acessar a página.") from exc

    async def _fetch(self, url: str) -> CapturedPage:
        async with httpx.AsyncClient(
            transport=self._transport,
            timeout=self._timeout,
            follow_redirects=False,
            headers={"User-Agent": USER_AGENT, "Accept": "text/html, text/plain;q=0.9"},
        ) as client:
            current = url
            for _ in range(MAX_REDIRECTS + 1):
                current = check_link_url(current)
                await self._check_host(current)
                async with client.stream("GET", current) as response:
                    if response.is_redirect:
                        location = response.headers.get("location")
                        if not location:
                            raise PageCaptureError("A página redirecionou sem destino.")
                        current = urljoin(current, location)
                        continue
                    if response.status_code >= 400:
                        raise PageCaptureError(
                            f"A página respondeu com erro {response.status_code}."
                        )
                    content_type = response.headers.get("content-type", "").lower()
                    if content_type and not content_type.startswith(_READABLE_TYPES):
                        raise PageCaptureError(
                            "O endereço não é uma página de texto (HTML ou texto simples)."
                        )
                    raw = await self._read(response)
                    text = _decode(raw, response.charset_encoding)
                    if "html" in content_type or (not content_type and "<" in text[:512]):
                        title, body = html_to_text(text)
                    else:
                        title, body = "", text
                    return CapturedPage(url=current, title=title, text=body)
            raise PageCaptureError("A página redirecionou vezes demais.")

    async def _check_host(self, url: str) -> None:
        parts = urlsplit(url)
        host = parts.hostname or ""
        port = parts.port or (443 if parts.scheme == "https" else 80)
        try:
            addresses = await self._resolve(host, port)
        except OSError as exc:
            raise PageCaptureError("Não foi possível encontrar o endereço da página.") from exc
        if not addresses or not all(is_public_address(a) for a in addresses):
            raise PageCaptureError(
                "Endereço recusado: só é possível capturar páginas públicas da internet."
            )

    async def _read(self, response: httpx.Response) -> bytes:
        chunks: list[bytes] = []
        size = 0
        async for chunk in response.aiter_bytes():
            size += len(chunk)
            if size > self._max_bytes:
                raise PageCaptureError("A página é grande demais para capturar.")
            chunks.append(chunk)
        return b"".join(chunks)


def _decode(raw: bytes, charset: str | None) -> str:
    try:
        return raw.decode(charset or "utf-8", errors="replace")
    except LookupError:
        return raw.decode("utf-8", errors="replace")


_SKIP = frozenset({"script", "style", "noscript", "template", "svg", "iframe", "head", "nav"})
_BLOCK = frozenset(
    {
        "p", "div", "section", "article", "main", "header", "footer", "aside", "br", "hr",
        "ul", "ol", "table", "tr", "blockquote", "pre", "form", "figure", "figcaption", "dl",
        "dt", "dd",
    }
)  # fmt: skip
_HEADINGS = {"h1": "# ", "h2": "## ", "h3": "### ", "h4": "#### ", "h5": "##### ", "h6": "###### "}


class _TextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.title_parts: list[str] = []
        self._skip_depth = 0
        self._in_title = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "title":
            self._in_title = True
            return
        if tag in _SKIP:
            self._skip_depth += 1
            return
        if tag in _HEADINGS:
            self.parts.append("\n\n" + _HEADINGS[tag])
        elif tag == "li":
            self.parts.append("\n- ")
        elif tag in {"td", "th"}:
            self.parts.append(" | ")
        elif tag in _BLOCK:
            self.parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag == "title":
            self._in_title = False
            return
        if tag in _SKIP:
            self._skip_depth = max(0, self._skip_depth - 1)
            return
        if tag in _HEADINGS or tag in _BLOCK:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title_parts.append(data)
        elif self._skip_depth == 0:
            self.parts.append(data)


_SPACES = re.compile("[ \t\r\f\v\u00a0]+")
_BLANK_LINES = re.compile(r"\n{3,}")


def html_to_text(html: str) -> tuple[str, str]:
    """``(title, text)`` of an HTML page: readable text, one paragraph per block."""
    parser = _TextExtractor()
    parser.feed(html)
    parser.close()
    lines = [_SPACES.sub(" ", line).strip() for line in "".join(parser.parts).split("\n")]
    text = _BLANK_LINES.sub("\n\n", "\n".join(lines)).strip()
    title = " ".join("".join(parser.title_parts).split())
    return title, text
