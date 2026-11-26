"""Verifica o esquema HTTP disponível para os sites da fixture da MJV."""

from __future__ import annotations

import json
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

FIXTURE_PATH = (
    Path(__file__).resolve().parents[2] / "fixtures" / "caso_mjv_api.json"
)
TIMEOUT_SECONDS = 10
USER_AGENT = "web-search-mjv-url-scheme-check/1.0"


def load_sites() -> list[str]:
    """Carrega os sites configurados na fixture da MJV.

    Returns:
        Sites na ordem definida pela fixture.

    Raises:
        ValueError: Se a fixture não contiver uma lista válida de sites.
    """
    with FIXTURE_PATH.open(encoding="utf-8") as fixture_file:
        payload: object = json.load(fixture_file)

    if not isinstance(payload, dict):
        raise ValueError("A raiz da fixture da MJV deve ser um objeto JSON.")
    web_search = payload.get("busca_web")
    if not isinstance(web_search, dict):
        raise ValueError("A fixture da MJV não contém o objeto busca_web.")
    raw_sites = web_search.get("sites")
    if not isinstance(raw_sites, list):
        raise ValueError("busca_web.sites deve ser uma lista.")

    sites: list[str] = []
    for index, site in enumerate(raw_sites):
        if not isinstance(site, str) or not site.strip():
            raise ValueError(
                f"busca_web.sites[{index}] deve ser uma string não vazia."
            )
        sites.append(site)
    return sites


def probe_url(url: str) -> tuple[bool, int | None, str, str | None]:
    """Tenta abrir uma URL sem consumir o corpo da resposta.

    Args:
        url: URL absoluta a verificar.

    Returns:
        Sucesso, status HTTP, URL final e erro de conexão, respectivamente.
        Uma resposta HTTP de erro ainda confirma que o esquema funciona.
    """
    request = Request(url, headers={"User-Agent": USER_AGENT}, method="GET")
    try:
        with urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            return True, response.status, response.geturl(), None
    except HTTPError as error:
        return True, error.code, error.geturl(), None
    except (OSError, URLError, ValueError) as error:
        return False, None, url, f"{type(error).__name__}: {error}"


def main() -> int:
    """Verifica HTTPS e, quando necessário, HTTP para cada site da fixture.

    Returns:
        Zero quando todos os sites responderem e um quando algum não responder.
    """
    failures = 0
    for site in load_sites():
        errors: list[str] = []
        parsed_site = urlsplit(site)
        candidates = (
            [(parsed_site.scheme, site)]
            if parsed_site.scheme in {"http", "https"}
            else [(scheme, f"{scheme}://{site}") for scheme in ("https", "http")]
        )
        for candidate_scheme, candidate_url in candidates:
            succeeded, status, final_url, error = probe_url(candidate_url)
            if succeeded:
                final_scheme = urlsplit(final_url).scheme or candidate_scheme
                print(f"{site}\t{final_scheme.upper()}\t{status}\t{final_url}")
                break
            errors.append(f"{candidate_scheme.upper()}: {error}")
        else:
            failures += 1
            print(f"{site}\tSEM RESPOSTA\t{' | '.join(errors)}")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
