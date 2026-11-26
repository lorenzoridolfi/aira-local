"""Pré-checagem de endereço para o conversor PDF, sem realizar downloads."""

import asyncio
import ipaddress
import socket
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from urllib.parse import urlsplit

from .sources import URLAdmissionError, admit_url

type DNSResolver = Callable[[str, int], Awaitable[tuple[str, ...]]]


@dataclass(frozen=True)
class PrecheckResult:
    """Decisão de admissão do endereço antes da chamada ao conversor."""

    allowed: bool
    reason: str | None = None


async def resolve_addresses(host: str, port: int) -> tuple[str, ...]:
    """Resolve todos os endereços fora do event loop.

    Args:
        host: Host já admitido sintaticamente.
        port: Porta do endereço.

    Returns:
        Endereços retornados pelo resolvedor do sistema.
    """
    records = await asyncio.to_thread(
        socket.getaddrinfo, host, port, type=socket.SOCK_STREAM
    )
    return tuple(dict.fromkeys(str(record[4][0]) for record in records))


def _public_address(value: str) -> bool:
    """Classifica IPv4, IPv6 e endereços IPv4 mapeados."""
    address = ipaddress.ip_address(value)
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped:
        address = address.ipv4_mapped
    return (
        address.is_global
        and not address.is_private
        and not address.is_loopback
        and not address.is_link_local
        and not address.is_multicast
        and not address.is_unspecified
        and not address.is_reserved
    )


async def precheck_url(url: str, *, resolver: DNSResolver) -> PrecheckResult:
    """Admite somente URLs HTTP(S) cujos endereços resolvidos são públicos.

    Args:
        url: Endereço que será passado sem reconstrução ao conversor.
        resolver: Resolução DNS assíncrona explícita.

    Returns:
        Decisão e motivo controlado; não protege redirecionamentos ou rebinding.
    """
    try:
        admitted, _ = admit_url(url, provided=False)
        parsed = urlsplit(admitted)
        host = parsed.hostname
        if host is None:
            return PrecheckResult(False, "INVALID_URL")
        port = parsed.port or (443 if parsed.scheme.lower() == "https" else 80)
    except (URLAdmissionError, ValueError):
        return PrecheckResult(False, "INVALID_URL")
    try:
        ipaddress.ip_address(host)
    except ValueError:
        try:
            addresses = await resolver(host, port)
        except (OSError, TimeoutError):
            return PrecheckResult(False, "DNS_FAILED")
    else:
        addresses = (host,)
    if not addresses:
        return PrecheckResult(False, "DNS_EMPTY")
    try:
        if not all(_public_address(address) for address in addresses):
            return PrecheckResult(False, "NON_PUBLIC_IP")
    except ValueError:
        return PrecheckResult(False, "DNS_FAILED")
    return PrecheckResult(True)
