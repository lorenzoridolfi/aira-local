"""Extraction from a path (ANX-36, 37): the text of each type, the PDF read page by page and
the encrypted-with-an-empty-password PDF still readable."""

import io
from pathlib import Path

import pytest
from docx import Document as DocxDocument
from pypdf import PdfReader, PdfWriter

from app.modules.dossiers.application.ports.providers import ExtractionError
from app.modules.dossiers.domain.knowledge import AttachmentType
from app.modules.dossiers.infrastructure.extraction.text_extractor import LibraryTextExtractor


def _pdf(*pages: str) -> bytes:
    """A minimal PDF with one page per text, in Helvetica (hand-written xref)."""
    first_page = 4
    kids = " ".join(f"{first_page + 2 * i} 0 R" for i in range(len(pages)))
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>".encode(),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    for i, text in enumerate(pages):
        stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode()
        objects.append(
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Resources << /Font << /F1 3 0 R >> >> /Contents "
            + f"{first_page + 2 * i + 1} 0 R >>".encode()
        )
        objects.append(
            b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream"
        )
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(out.tell())
        out.write(f"{number} 0 obj\n".encode() + body + b"\nendobj\n")
    xref = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for offset in offsets:
        out.write(f"{offset:010d} 00000 n \n".encode())
    out.write(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    )
    return out.getvalue()


def _encrypted(pdf: bytes) -> bytes:
    """``pdf`` locked with an empty user password (it only restricts, like most locked PDFs)."""
    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(pdf)))
    writer.encrypt(user_password="", owner_password="dono", algorithm="AES-128")
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def _docx() -> bytes:
    document = DocxDocument()
    document.add_paragraph("Ata da reunião de diretoria")
    document.add_paragraph("Pauta: orçamento")
    table = document.add_table(rows=2, cols=2)
    table.rows[0].cells[0].text = "Receita"
    table.rows[0].cells[1].text = "R$ 10 mi"
    table.rows[1].cells[0].text = "Custo"
    table.rows[1].cells[1].text = "R$ 4 mi"
    out = io.BytesIO()
    document.save(out)
    return out.getvalue()


def _write(tmp_path: Path, name: str, data: bytes) -> Path:
    path = tmp_path / name
    path.write_bytes(data)
    return path


@pytest.mark.parametrize(
    ("name", "data", "attachment_type", "expected"),
    [
        (
            "tres.pdf",
            _pdf("Primeira pagina", "Segunda pagina", "Terceira pagina"),
            AttachmentType.PDF,
            "Primeira pagina\n\nSegunda pagina\n\nTerceira pagina",
        ),
        (
            "ata.docx",
            _docx(),
            AttachmentType.DOCX,
            "Ata da reunião de diretoria\n\nPauta: orçamento\n\n"
            "Receita | R$ 10 mi\n\nCusto | R$ 4 mi",
        ),
        (
            "notas.txt",
            "Ação de cobrança — prazo".encode("cp1252"),
            AttachmentType.PLAIN,
            "Ação de cobrança — prazo",
        ),
        (
            "notas.md",
            "# Título\n\nCorpo em UTF-8".encode(),
            AttachmentType.MARKDOWN,
            "# Título\n\nCorpo em UTF-8",
        ),
    ],
    ids=["pdf", "docx", "txt-cp1252", "md"],
)
async def test_the_file_gives_the_expected_text(
    tmp_path: Path, name: str, data: bytes, attachment_type: AttachmentType, expected: str
) -> None:
    text = await LibraryTextExtractor().extract_file(_write(tmp_path, name, data), attachment_type)

    assert text == expected


async def test_a_pdf_of_three_pages_keeps_every_page_in_order(tmp_path: Path) -> None:
    path = _write(
        tmp_path, "tres.pdf", _pdf("Primeira pagina", "Segunda pagina", "Terceira pagina")
    )

    text = await LibraryTextExtractor().extract_file(path, AttachmentType.PDF)

    assert text == "Primeira pagina\n\nSegunda pagina\n\nTerceira pagina"


async def test_a_docx_keeps_paragraphs_and_tables(tmp_path: Path) -> None:
    text = await LibraryTextExtractor().extract_file(
        _write(tmp_path, "ata.docx", _docx()), AttachmentType.DOCX
    )

    assert text == (
        "Ata da reunião de diretoria\n\nPauta: orçamento\n\nReceita | R$ 10 mi\n\nCusto | R$ 4 mi"
    )


async def test_a_txt_in_cp1252_is_decoded(tmp_path: Path) -> None:
    path = _write(tmp_path, "notas.txt", "Ação de cobrança — prazo".encode("cp1252"))

    assert await LibraryTextExtractor().extract_file(path, AttachmentType.PLAIN) == (
        "Ação de cobrança — prazo"
    )


async def test_a_pdf_encrypted_with_an_empty_password_is_read(tmp_path: Path) -> None:
    path = _write(tmp_path, "protegido.pdf", _encrypted(_pdf("Conteudo protegido")))

    text = await LibraryTextExtractor().extract_file(path, AttachmentType.PDF)

    assert text == "Conteudo protegido"


async def test_a_corrupt_file_is_an_extraction_error(tmp_path: Path) -> None:
    path = _write(tmp_path, "quebrado.pdf", b"not a pdf")

    with pytest.raises(ExtractionError):
        await LibraryTextExtractor().extract_file(path, AttachmentType.PDF)
