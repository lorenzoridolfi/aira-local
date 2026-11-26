"""Normalização, deduplicação e validação mecânica de evidências."""

import hashlib
import json
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

TRACKING_PARAMETERS = {
    "fbclid",
    "gclid",
    "mc_cid",
    "mc_eid",
    "utm_campaign",
    "utm_content",
    "utm_medium",
    "utm_source",
    "utm_term",
}


def normalize_url(url: str) -> str:
    """Normaliza URL conservadoramente, preservando parâmetros identificadores.

    Args:
        url: URL absoluta a normalizar.

    Returns:
        URL sem parâmetros de rastreamento e com host normalizado.
    """
    parts = urlsplit(url)
    scheme = parts.scheme.lower()
    hostname = (parts.hostname or "").lower()
    if ":" in hostname:
        hostname = f"[{hostname}]"
    port = parts.port
    if port and not (
        (scheme == "http" and port == 80) or (scheme == "https" and port == 443)
    ):
        hostname = f"{hostname}:{port}"
    query = urlencode(
        [
            (key, value)
            for key, value in parse_qsl(parts.query, keep_blank_values=True)
            if key.lower() not in TRACKING_PARAMETERS
        ],
        doseq=True,
    )
    path = parts.path or "/"
    if path != "/":
        path = path.rstrip("/")
    return urlunsplit((scheme, hostname, path, query, ""))


def stable_hash(value: str) -> str:
    """Calcula SHA-256 estável para IDs e fingerprints.

    Args:
        value: Texto usado como entrada do digest.

    Returns:
        SHA-256 hexadecimal do texto.
    """
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def normalize_spaces(value: str) -> str:
    """Normaliza somente sequências de espaço para validar citações.

    Args:
        value: Texto cuja separação deve ser normalizada.

    Returns:
        Texto com sequências de whitespace reduzidas a um espaço.
    """
    return " ".join(value.split())


def normalize_citation_text(value: str) -> str:
    """Normaliza whitespace e hífens internos para validar citações.

    Args:
        value: Texto cuja forma deve ser normalizada.

    Returns:
        Texto com sequências de whitespace reduzidas a um espaço e hífens
        entre caracteres de palavra removidos.

    Note:
        Aplicada de forma simétrica à citação e à evidência, preserva a
        comparação enquanto tolera a hifenização tipográfica de extração
        de PDF (por exemplo, ``ambien-tes`` casa com ``ambientes``). Com
        isso o hífen deixa de ser significativo para a validação de
        citações, inclusive no fluxo ``custom_agents``, que também consome
        esta função.
    """
    text = normalize_spaces(value)
    return "".join(
        char
        for index, char in enumerate(text)
        if not (
            char == "-"
            and 0 < index < len(text) - 1
            and all(
                neighbor.isalnum() or neighbor == "_"
                for neighbor in (text[index - 1], text[index + 1])
            )
        )
    )


def quote_is_present(quote: str, evidence_text: str) -> bool:
    """Confirma que a citação é substring contínua da evidência.

    Args:
        quote: Citação literal a localizar.
        evidence_text: Conteúdo integral da evidência.

    Returns:
        Verdadeiro quando a citação ocorre no conteúdo normalizado, com
        whitespace e hífens internos desconsiderados de forma simétrica
        nos dois lados.
    """
    return normalize_citation_text(quote) in normalize_citation_text(evidence_text)


def query_fingerprint(query: str, parameters: dict[str, object]) -> str:
    """Inclui texto e parâmetros relevantes sem destruir operadores.

    Args:
        query: Consulta textual original.
        parameters: Parâmetros que alteram a execução da consulta.

    Returns:
        Fingerprint estável da consulta e de seus parâmetros.
    """
    normalized_query = normalize_spaces(query)
    payload = json.dumps(
        parameters, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    )
    return stable_hash(f"{normalized_query}\n{payload}")
