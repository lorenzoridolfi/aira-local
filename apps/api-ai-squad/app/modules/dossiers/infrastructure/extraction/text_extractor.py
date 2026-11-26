"""Text of an attachment (RAG-01): ``pypdf`` for PDF, ``python-docx`` for DOCX, UTF-8 (with a
cp1252 fallback) for Markdown and plain text.

Parsing is CPU bound and synchronous, so it runs in a worker thread, off the event loop. Every
parser failure becomes :class:`ExtractionError` with the error TYPE only: the message of a
parser may quote the file.
"""

import asyncio
import logging
from pathlib import Path

from docx import Document as DocxDocument
from pypdf import PdfReader

from app.modules.dossiers.application.ports.providers import ExtractionError
from app.modules.dossiers.domain.knowledge import AttachmentType

logger = logging.getLogger(__name__)


class LibraryTextExtractor:
    async def extract_file(self, path: Path, attachment_type: AttachmentType) -> str:
        """The parsers read from the disk, so the file never sits whole in memory (ANX-36)."""
        try:
            return await asyncio.to_thread(_extract_file, path, attachment_type)
        except Exception as error:  # every parser failure, never its message
            logger.warning(
                "attachment_extraction_failed", extra={"error_type": type(error).__name__}
            )
            raise ExtractionError(f"could not read the {attachment_type.name} file") from error


def _extract_file(path: Path, attachment_type: AttachmentType) -> str:
    if attachment_type is AttachmentType.PDF:
        return _pdf(path)
    if attachment_type is AttachmentType.DOCX:
        return _docx(str(path))  # python-docx takes a path as str
    return decode_text(path.read_bytes())


def decode_text(data: bytes) -> str:
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("cp1252", errors="replace")


def _pdf(source: Path) -> str:
    reader = PdfReader(source)
    if reader.is_encrypted:
        reader.decrypt("")  # many "protected" PDFs only restrict printing; a real lock fails
    parts: list[str] = []
    for page in reader.pages:  # page by page: only the text is kept, never the page (ANX-37)
        text = (page.extract_text() or "").strip()
        if text:
            parts.append(text)
    return "\n\n".join(parts)


def _docx(source: str) -> str:
    document = DocxDocument(source)
    blocks = [p.text.strip() for p in document.paragraphs]
    for table in document.tables:
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells]
            blocks.append(" | ".join(cell for cell in cells if cell))
    return "\n\n".join(block for block in blocks if block)
