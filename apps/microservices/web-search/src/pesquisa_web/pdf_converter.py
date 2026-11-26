"""Conversão de fontes PDF em Markdown estruturado via pymupdf4llm."""

from __future__ import annotations

import httpx
import pymupdf
import pymupdf4llm
from omegaconf import DictConfig

from .evidence import normalize_citation_text
from .text_reflow import reflow

_PDF_MAGIC_PREFIX = b"%PDF-"
_PAGE_SEPARATOR = "\n\n-----\n\n"
_RECOVERED_SECTION = "\n\n<!-- linhas de texto do PDF ausentes do Markdown -->\n"


def _download_payload(
    url: str,
    *,
    timeout_seconds: float,
    transport: httpx.BaseTransport | None = None,
) -> bytes | None:
    """Baixa o conteúdo de ``url`` em streaming e valida a assinatura de PDF.

    Args:
        url: URL da fonte a baixar.
        timeout_seconds: Tempo limite em segundos para a requisição inteira.
        transport: Fronteira HTTP opcional; não altera download ou conversão.

    Returns:
        Bytes do corpo quando o download termina e o conteúdo começa com a
        assinatura ``%PDF-``; ``None`` em qualquer falha de transporte,
        status de erro HTTP ou conteúdo que não é PDF.
    """
    try:
        with (
            httpx.Client(
                timeout=timeout_seconds, follow_redirects=True, transport=transport
            ) as client,
            client.stream("GET", url) as response,
        ):
            response.raise_for_status()
            chunks: list[bytes] = []
            for chunk in response.iter_bytes():
                chunks.append(chunk)
            payload = b"".join(chunks)
    except httpx.HTTPError:
        return None
    if not payload.startswith(_PDF_MAGIC_PREFIX):
        return None
    return payload


def _page_text(page: pymupdf.Page, configuration: DictConfig) -> str:
    """Lê o texto da página, com OCR quando não houver camada de texto.

    Args:
        page: Página a examinar.
        configuration: Idioma e resolução do OCR.

    Returns:
        Texto da camada de texto da página; quando a página não tem texto
        extraível, o texto reconhecido por OCR (Tesseract, português); quando
        o motor de OCR não está disponível no sistema, texto vazio.
    """
    text = page.get_text()
    if text.strip():
        return text
    try:
        textpage = page.get_textpage_ocr(
            dpi=configuration.ocr_dpi, full=True, language=configuration.ocr_language
        )
        return page.get_text(textpage=textpage)
    except Exception:
        return text


def _choose_page_text(markdown: str, raw: str, configuration: DictConfig) -> str:
    """Escolhe entre o Markdown estruturado e o texto bruto de uma página.

    Args:
        markdown: Markdown da página produzido pelo pymupdf4llm.
        raw: Texto bruto da mesma página (camada de texto ou OCR).
        configuration: Proporção mínima preservada e limiares de reflow.

    Returns:
        O próprio Markdown quando preserva ao menos a proporção configurada
        do texto bruto; o texto bruto reflowado quando a reconstrução de
        layout perde mais da metade do conteúdo da página.
    """
    raw_length = len(raw.strip())
    if (
        not raw_length
        or len(markdown.strip()) >= configuration.min_markdown_ratio * raw_length
    ):
        return markdown
    return reflow(raw, configuration=configuration.reflow)


def _append_missing_lines(
    joined: str, raw_texts: list[str], configuration: DictConfig
) -> str:
    """Reaproveita as linhas de texto bruto ausentes do Markdown convertido.

    Args:
        joined: Markdown final das páginas escolhidas.
        raw_texts: Texto bruto de cada página, na ordem das páginas.
        configuration: Limiares de reflow.

    Returns:
        O próprio ``joined`` quando todo o texto bruto reflowado já está
        contido nele; ``joined`` seguido das linhas ausentes quando a
        reconstrução descartou trechos, como rótulos de gráfico.
    """
    reflowed = reflow("\n".join(raw_texts), configuration=configuration.reflow)
    haystack = normalize_citation_text(joined)
    missing = [
        line.strip()
        for line in reflowed.split("\n")
        if line.strip() and normalize_citation_text(line) not in haystack
    ]
    if not missing:
        return joined
    return joined + _RECOVERED_SECTION + "\n".join(missing)


def _convert_document(document: pymupdf.Document, configuration: DictConfig) -> str:
    """Converte o documento combinando Markdown, fallback por página e OCR.

    Args:
        document: Documento PDF aberto em memória.
        configuration: Parâmetros de OCR e recomposição.

    Returns:
        Markdown estruturado por página, com fallback para o texto bruto
        reflowado nas páginas onde a reconstrução perde conteúdo, OCR nas
        páginas sem camada de texto e acréscimo das linhas de texto que a
        reconstrução descartou.
    """
    chunks = pymupdf4llm.to_markdown(document, page_chunks=True, show_progress=False)
    parts: list[str] = []
    raw_texts: list[str] = []
    for index in range(document.page_count):
        page = document[index]
        raw = _page_text(page, configuration)
        raw_texts.append(raw)
        markdown = chunks[index]["text"] if index < len(chunks) else ""
        parts.append(_choose_page_text(markdown, raw, configuration))
    joined = _PAGE_SEPARATOR.join(parts)
    return _append_missing_lines(joined, raw_texts, configuration)


def convert_pdf_url(
    url: str,
    *,
    timeout_seconds: float,
    configuration: DictConfig,
    transport: httpx.BaseTransport | None = None,
) -> str | None:
    """Baixa o PDF de ``url`` e converte para Markdown estruturado.

    Args:
        url: URL da fonte PDF.
        timeout_seconds: Tempo limite em segundos para o download.
        configuration: Parâmetros Hydra de OCR e recomposição.
        transport: Fronteira HTTP opcional para captura ou replay sem rede.

    Returns:
        Markdown que combina a reconstrução estruturada por página, o
        fallback por página, o OCR de páginas sem camada de texto e as
        linhas recuperadas do texto bruto; ``None`` quando o download
        falha, o conteúdo não é um PDF ou a conversão não pode ser
        concluída. Nenhuma falha é propagada para o chamador.
    """
    pymupdf.no_recommend_layout()
    payload = _download_payload(
        url, timeout_seconds=timeout_seconds, transport=transport
    )
    if payload is None:
        return None
    try:
        document = pymupdf.Document(stream=payload, filetype="pdf")
        try:
            return _convert_document(document, configuration)
        finally:
            document.close()
    except Exception:
        return None
