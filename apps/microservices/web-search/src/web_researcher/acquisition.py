"""Aquisição única por fonte, com Extract e preferência por Markdown de PDF."""

import asyncio
from urllib.parse import urlsplit

import httpx

from .contracts import ExecutionResources
from .safe_download import precheck_url
from .sources import Candidate, PreparedDocument, URLAdmissionError, admit_url


def _diagnostic(
    resources: ExecutionResources,
    candidate: Candidate,
    *,
    stage: str,
    reason: str | None = None,
    outcome: str = "failed",
    status: int | None = None,
) -> None:
    """Emite somente metadados controlados de uma fonte já admitida.

    Args:
        resources: Recursos e trace da execução.
        candidate: Fonte admitida, sem credenciais no endereço.
        stage: Etapa extract ou pdf.
        reason: Razão controlada da falha; ausente em sucesso.
        outcome: Resultado da etapa, success ou failed.
        status: Status HTTP quando disponível.
    """
    if resources.trace is not None:
        resources.trace.emit(
            "source_acquisition", candidate_ordinal=candidate.discovery_index,
            url=candidate.url, stage=stage, outcome=outcome,
            reason=reason, status=status,
        )


async def _extract(candidate: Candidate, resources: ExecutionResources) -> str | None:
    """Lê um único resultado correspondente à URL pedida, sem retries.

    Args:
        candidate: URL e chave canônica requeridas.
        resources: Cliente HTTPX e trace da execução.

    Returns:
        Texto retornado, inclusive marcador binário para identificação de PDF,
        ou None quando a resposta não fornece conteúdo.
    """
    try:
        response = await resources.extract_client.post(
            f"{resources.tavily.base_url.rstrip('/')}/extract",
            json={
                "urls": [candidate.url],
                "extract_depth": resources.tavily.extract_depth,
                "format": resources.tavily.extract_format,
            },
        )
    except httpx.HTTPError:
        _diagnostic(resources, candidate, stage="extract", reason="TRANSPORT_ERROR")
        return None
    if not response.is_success:
        _diagnostic(
            resources, candidate, stage="extract", reason="HTTP_ERROR",
            status=response.status_code,
        )
        return None
    try:
        payload = response.json()
    except ValueError:
        _diagnostic(
            resources, candidate, stage="extract", reason="INVALID_RESPONSE",
            status=response.status_code,
        )
        return None
    if (
        not isinstance(payload, dict)
        or not isinstance(payload.get("results"), list)
        or not isinstance(payload.get("failed_results"), list)
    ):
        _diagnostic(
            resources, candidate, stage="extract", reason="INVALID_RESPONSE",
            status=response.status_code,
        )
        return None
    if payload["failed_results"]:
        _diagnostic(
            resources, candidate, stage="extract", reason="FAILED_RESULT",
            status=response.status_code,
        )
        return None
    results = payload["results"]
    if len(results) != 1 or not isinstance(results[0], dict):
        _diagnostic(
            resources, candidate, stage="extract", reason="INVALID_RESPONSE",
            status=response.status_code,
        )
        return None
    result = results[0]
    try:
        _, key = admit_url(result.get("url"), provided=False)
    except URLAdmissionError:
        key = None
    content = result.get("raw_content")
    if key != candidate.key or not isinstance(content, str):
        _diagnostic(
            resources, candidate, stage="extract", reason="INVALID_RESPONSE",
            status=response.status_code,
        )
        return None
    if not content.strip():
        _diagnostic(
            resources, candidate, stage="extract", reason="EMPTY",
            status=response.status_code,
        )
        return None
    binary = content.lstrip().startswith("%PDF-")
    _diagnostic(
        resources, candidate, stage="extract",
        outcome="failed" if binary else "success",
        reason="BINARY_PDF" if binary else None, status=response.status_code,
    )
    return content


async def acquire(
    candidate: Candidate, *, resources: ExecutionResources
) -> PreparedDocument | None:
    """Escolhe um texto canônico completo para seleção e projeção pública.

    Args:
        candidate: Primeiro endereço admitido da chave global.
        resources: Recursos pertencentes à mesma execução.

    Returns:
        Documento utilizável ou ausência individual de conteúdo.
    """
    extracted = await _extract(candidate, resources)
    binary = extracted is not None and extracted.lstrip().startswith("%PDF-")
    is_pdf = (
        urlsplit(candidate.url).path.lower().endswith(".pdf")
        or binary
        or (extracted is not None and resources.looks_like_pdf(extracted))
    )
    chosen = extracted if not binary else None
    if is_pdf:
        admission = await precheck_url(candidate.url, resolver=resources.resolver)
        if admission.allowed:
            converted = await asyncio.to_thread(
                resources.convert_pdf, candidate.url,
                timeout_seconds=resources.timeout_seconds,
            )
            if converted is not None and converted.strip():
                chosen = converted
                _diagnostic(resources, candidate, stage="pdf", outcome="success")
            else:
                _diagnostic(
                    resources, candidate, stage="pdf", reason="CONVERSION_FAILED",
                )
        else:
            _diagnostic(
                resources, candidate, stage="pdf",
                reason="PRECHECK_REJECTED",
            )
    if chosen is None or not chosen.strip():
        return None
    if resources.looks_like_pdf(chosen):
        chosen = resources.reflow(chosen)
    if not chosen.strip():
        _diagnostic(resources, candidate, stage="pdf", reason="EMPTY")
        return None
    return PreparedDocument(candidate, chosen)
