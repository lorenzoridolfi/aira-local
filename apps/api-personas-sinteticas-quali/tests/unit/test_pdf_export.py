"""Unit do adapter PDF — geração de bytes + nome de arquivo."""

import json

from personas_sinteticas_quali.adapters.pdf import pdf_export


def _row():
    return {"nome": "Pesquisa X", "criado_em": "2026-01-01T10:00:00", "total_personas": 2}


def _respostas():
    dados = json.dumps({"demografia": {"genero": "F", "idade": 30, "socioeconomico": {"ocupacao": "Dev"}}})
    return [
        {"persona_id": "p1", "persona_nome": "Alice", "persona_dados": dados,
         "bloco": "B1", "pergunta": "q1", "resposta": "r1"},
        {"persona_id": "p1", "persona_nome": "Alice", "persona_dados": dados,
         "bloco": "B1", "pergunta": "q2", "resposta": "r2"},
    ]


def test_clean_text_normaliza_unicode():
    assert pdf_export.clean_text("aspas “x” — y") == 'aspas "x" - y'
    assert pdf_export.clean_text(None) == ""


def test_nome_arquivo_pdf():
    assert pdf_export.nome_arquivo_pdf("Minha Pesquisa!") == "relatorio_Minha_Pesquisa.pdf"
    assert pdf_export.nome_arquivo_pdf("") == "relatorio_pesquisa.pdf"


def test_gerar_pdf_entrevista_produz_bytes():
    out = pdf_export.gerar_pdf_entrevista(
        _row(), _respostas(),
        sinteses_rows=[{"bloco": "B1", "sintese": "sintese do bloco"}],
        sinteses_perguntas_rows=[{"bloco": "B1", "pergunta": "q1", "sintese": "sp"}],
    )
    assert isinstance(out, bytes) and out.startswith(b"%PDF") and len(out) > 500


async def test_gerar_pdf_async():
    out = await pdf_export.gerar_pdf_async(_row(), _respostas(), [], None)
    assert isinstance(out, bytes) and out.startswith(b"%PDF")
