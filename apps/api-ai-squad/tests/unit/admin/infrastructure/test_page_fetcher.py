"""``HttpxPageFetcher``: SSRF refusals and HTML to text, with no network (fake resolver and
``httpx.MockTransport``)."""

from collections.abc import Sequence

import httpx
import pytest

from app.modules.admin.domain.client_layer import PageCaptureError
from app.modules.admin.infrastructure.web.page_fetcher import (
    HttpxPageFetcher,
    Resolver,
    html_to_text,
    is_public_address,
)

PUBLIC = "93.184.216.34"


def _resolver(table: dict[str, Sequence[str]]) -> Resolver:
    async def resolve(host: str, port: int) -> Sequence[str]:
        if host not in table:
            raise OSError("no such host")
        return table[host]

    return resolve


def _fetcher(
    hosts: dict[str, Sequence[str]] | None = None, *, handler: httpx.MockTransport | None = None
) -> tuple[HttpxPageFetcher, list[str]]:
    requested: list[str] = []

    def default(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, html="<p>ok</p>")

    def record(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        return default(request)

    transport = handler or httpx.MockTransport(record)
    return HttpxPageFetcher(resolver=_resolver(hosts or {}), transport=transport), requested


@pytest.mark.parametrize(
    ("address", "public"),
    [
        (PUBLIC, True),
        ("2606:2800:220:1:248:1893:25c8:1946", True),
        ("127.0.0.1", False),
        ("10.1.2.3", False),
        ("172.16.0.1", False),
        ("192.168.1.1", False),
        ("169.254.169.254", False),  # cloud metadata
        ("100.64.0.1", False),  # CGNAT
        ("0.0.0.0", False),  # noqa: S104 - the unspecified address is what is refused
        ("::1", False),
        ("fe80::1", False),
        ("fd00::1", False),
        ("::ffff:127.0.0.1", False),  # IPv4-mapped loopback
        ("224.0.0.1", False),
        ("not-an-ip", False),
    ],
)
def test_is_public_address(address: str, public: bool) -> None:
    assert is_public_address(address) is public


@pytest.mark.parametrize(
    "hosts",
    [
        {"acme.com": ["127.0.0.1"]},
        {"acme.com": ["169.254.169.254"]},
        {"acme.com": [PUBLIC, "10.0.0.1"]},  # one private answer is enough to refuse
        {"acme.com": []},
    ],
)
async def test_private_hosts_are_refused_before_any_request(
    hosts: dict[str, Sequence[str]],
) -> None:
    fetcher, requested = _fetcher(hosts)
    with pytest.raises(PageCaptureError, match="páginas públicas"):
        await fetcher.fetch("https://acme.com/")
    assert requested == []


async def test_ip_literal_and_unknown_host() -> None:
    fetcher, requested = _fetcher({"127.0.0.1": ["127.0.0.1"]})
    with pytest.raises(PageCaptureError):
        await fetcher.fetch("http://127.0.0.1:8080/admin")
    with pytest.raises(PageCaptureError, match="encontrar"):
        await fetcher.fetch("https://nao-existe.example/")
    assert requested == []


async def test_non_http_scheme_is_refused() -> None:
    fetcher, _ = _fetcher()
    with pytest.raises(PageCaptureError, match="http ou https"):
        await fetcher.fetch("file:///etc/passwd")


async def test_redirect_to_a_private_address_is_refused() -> None:
    requested: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        return httpx.Response(302, headers={"location": "http://interno.local/segredo"})

    fetcher, _ = _fetcher(
        {"acme.com": [PUBLIC], "interno.local": ["10.0.0.5"]}, handler=httpx.MockTransport(handler)
    )
    with pytest.raises(PageCaptureError, match="páginas públicas"):
        await fetcher.fetch("https://acme.com/")
    assert requested == ["https://acme.com/"]


async def test_follows_a_public_redirect_and_extracts_text() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/":
            return httpx.Response(301, headers={"location": "/sobre"})
        return httpx.Response(
            200,
            html=(
                "<html><head><title> Sobre a  Acme </title><style>p{}</style></head>"
                "<body><nav>menu</nav><h1>Quem somos</h1><p>Somos a&nbsp;Acme.</p>"
                "<script>alert(1)</script><ul><li>Um</li><li>Dois</li></ul></body></html>"
            ),
        )

    fetcher, _ = _fetcher({"acme.com": [PUBLIC]}, handler=httpx.MockTransport(handler))
    page = await fetcher.fetch("https://acme.com/")

    assert page.url == "https://acme.com/sobre"
    assert page.title == "Sobre a Acme"
    assert page.text == "# Quem somos\n\nSomos a Acme.\n\n- Um\n- Dois"


async def test_http_error_and_non_text_content_are_refused() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/404":
            return httpx.Response(404)
        return httpx.Response(200, content=b"%PDF", headers={"content-type": "application/pdf"})

    fetcher, _ = _fetcher({"acme.com": [PUBLIC]}, handler=httpx.MockTransport(handler))
    with pytest.raises(PageCaptureError, match="erro 404"):
        await fetcher.fetch("https://acme.com/404")
    with pytest.raises(PageCaptureError, match="não é uma página de texto"):
        await fetcher.fetch("https://acme.com/doc.pdf")


async def test_too_large_page_is_refused() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text="a" * 2048)

    fetcher = HttpxPageFetcher(
        resolver=_resolver({"acme.com": [PUBLIC]}),
        transport=httpx.MockTransport(handler),
        max_bytes=1024,
    )
    with pytest.raises(PageCaptureError, match="grande demais"):
        await fetcher.fetch("https://acme.com/")


async def test_transport_failure_is_a_capture_error() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    fetcher, _ = _fetcher({"acme.com": [PUBLIC]}, handler=httpx.MockTransport(handler))
    with pytest.raises(PageCaptureError, match="acessar"):
        await fetcher.fetch("https://acme.com/")


def test_html_to_text_plain_paragraphs() -> None:
    title, text = html_to_text("<div>um</div><div>dois<br>três</div>")
    assert title == ""
    assert text == "um\n\ndois\ntrês"
