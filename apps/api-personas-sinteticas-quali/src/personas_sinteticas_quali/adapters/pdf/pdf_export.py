"""Geração de PDF de entrevista (FPDF). Portado verbatim de utils/pdf_export.py.

`gerar_pdf_entrevista` é CPU-bound (síncrona); use `gerar_pdf_async` para não
bloquear o event loop.
"""

import asyncio
import json
import re
from datetime import datetime

from fpdf import FPDF


def clean_text(val):
    """ metodo para limpar texto """
    if not val:
        return ""
    text = str(val)
    replacements = {
        '\u201c': '"', '\u201d': '"', '\u2018': "'", '\u2019': "'",
        '\u2013': '-', '\u2014': '-', '…': '...',
        '\u2022': '-',
    }
    for k, v in replacements.items():
        text = text.replace(k, v)
    return text.encode('latin-1', 'replace').decode('latin-1')


# Largura útil da página (A4 menos as margens).
_W = 170
# Acima disto, o texto é truncado na segunda tentativa de escrita — o FPDF estoura
# quando uma única palavra não cabe na linha.
_LIMITE_TRUNCAMENTO = 2000
# Bloco default do roteiro: não vira prefixo da pergunta no PDF.
_BLOCO_GENERICO = "Geral"


def _info_demografica(persona_dados_json: str | None) -> str:
    """Linha "Gênero | 34 anos | Ocupação | Cidade | Classe X" da persona.

    Aceita tanto o formato achatado (`demografia`) quanto o v3
    (`identidade_completa.identity_core.demographics`). JSON ausente, inválido ou
    com shape inesperado devolve string vazia — a linha some do PDF, e gerar o
    relatório inteiro é mais importante do que essa linha.
    """
    if not persona_dados_json:
        return ""
    try:
        dados = json.loads(persona_dados_json)
        demo = dados.get(
            "demografia",
            dados.get("identidade_completa", {}).get("identity_core", {}).get("demographics", {}),
        )
        socio = demo.get("socioeconomico", {})
        loc = demo.get("localizacao", {})
        partes = [
            demo.get("genero"),
            f'{demo.get("idade")} anos' if demo.get("idade") else None,
            socio.get("ocupacao"),
            loc.get("cidade"),
            f'Classe {socio.get("classe_social")}' if socio.get("classe_social") else None,
        ]
        return " | ".join(p for p in partes if p)
    except Exception:
        return ""


def _agrupar_por_persona(respostas_rows: list) -> dict:
    """Agrupa as respostas por persona, preservando a ordem de chegada.

    A ficha demográfica é resolvida uma vez por persona, na primeira linha dela.
    """
    personas: dict = {}
    for rr in respostas_rows:
        pid = rr["persona_id"]
        if pid not in personas:
            personas[pid] = {
                "nome": rr.get("persona_nome") or "Persona desconhecida",
                "info": _info_demografica(rr.get("persona_dados")),
                "respostas": [],
            }
        personas[pid]["respostas"].append(
            {"bloco": rr["bloco"], "pergunta": rr["pergunta"], "resposta": rr["resposta"]}
        )
    return personas


def _multi_cell(pdf: FPDF, text, font_style: str = "", font_size: int = 10) -> None:
    """multi_cell que não derruba a geração se o FPDF recusar o texto."""
    pdf.set_x(pdf.l_margin)
    pdf.set_font("Helvetica", font_style, font_size)
    try:
        pdf.multi_cell(_W, 5, clean_text(text))
    except Exception:
        pdf.multi_cell(_W, 5, clean_text(text[:_LIMITE_TRUNCAMENTO]))


def _titulo_secao(pdf: FPDF, texto: str) -> None:
    pdf.set_font("Helvetica", "B", 14)
    pdf.set_x(pdf.l_margin)
    pdf.cell(_W, 10, texto, new_x="LMARGIN", new_y="NEXT")
    pdf.ln(2)


def _data_formatada(criado_em) -> str:
    """Data em dd/mm/aaaa hh:mm; se não for ISO, devolve o valor cru."""
    try:
        return datetime.fromisoformat(criado_em).strftime("%d/%m/%Y %H:%M")
    except Exception:
        return criado_em


def _cabecalho(pdf: FPDF, row: dict, total_respostas: int) -> None:
    pdf.add_page()
    pdf.set_font("Helvetica", "B", 18)
    pdf.set_x(pdf.l_margin)
    pdf.cell(_W, 12, clean_text(row.get("nome") or "Pesquisa"), new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    pdf.set_text_color(120, 120, 140)
    resumo = (
        f"Data: {_data_formatada(row['criado_em'])}"
        f"  |  Personas: {row.get('total_personas') or 0}"
        f"  |  Respostas: {total_respostas}"
    )
    pdf.set_x(pdf.l_margin)
    pdf.cell(_W, 6, clean_text(resumo), new_x="LMARGIN", new_y="NEXT")
    pdf.set_text_color(0, 0, 0)
    pdf.ln(6)


def _secao_sintese_por_bloco(pdf: FPDF, sinteses_rows: list) -> None:
    _titulo_secao(pdf, "Sintese por Bloco")
    for sr in sinteses_rows:
        pdf.set_font("Helvetica", "B", 11)
        pdf.set_x(pdf.l_margin)
        pdf.cell(_W, 7, clean_text(sr["bloco"]), new_x="LMARGIN", new_y="NEXT")
        _multi_cell(pdf, sr["sintese"])
        pdf.ln(4)
    pdf.ln(4)


def _secao_sintese_por_pergunta(pdf: FPDF, sinteses_perguntas_rows: list) -> None:
    pdf.add_page()
    _titulo_secao(pdf, "Sintese por Pergunta")

    bloco_atual = None
    for sp in sinteses_perguntas_rows:
        if sp["bloco"] != bloco_atual:
            bloco_atual = sp["bloco"]
            pdf.set_font("Helvetica", "B", 11)
            pdf.set_fill_color(230, 230, 245)
            pdf.set_x(pdf.l_margin)
            pdf.cell(_W, 7, clean_text(bloco_atual), new_x="LMARGIN", new_y="NEXT", fill=True)
            pdf.ln(2)
        pdf.set_font("Helvetica", "I", 10)
        pdf.set_text_color(70, 70, 90)
        _multi_cell(pdf, f'"{sp["pergunta"]}"', "I", 10)
        pdf.set_text_color(0, 0, 0)
        _multi_cell(pdf, sp["sintese"], "", 10)
        pdf.ln(4)
    pdf.ln(4)


def _resposta_da_persona(pdf: FPDF, resp: dict) -> None:
    try:
        q_text = resp["pergunta"]
        if resp.get("bloco") and resp["bloco"] != _BLOCO_GENERICO:
            q_text = f'[{resp["bloco"]}] {q_text}'
        _multi_cell(pdf, f"P: {q_text}", "B", 10)
        _multi_cell(pdf, f"R: {resp['resposta']}", "", 10)
    except Exception:
        # Uma resposta malformada não derruba o relatório inteiro; o espaçamento
        # abaixo é aplicado dos dois jeitos para o layout não denunciar o buraco.
        pass
    pdf.ln(3)


def _secao_respostas_individuais(pdf: FPDF, personas: dict) -> None:
    _titulo_secao(pdf, "Respostas Individuais")
    for p_data in personas.values():
        pdf.set_font("Helvetica", "B", 12)
        pdf.set_fill_color(240, 240, 248)
        pdf.set_x(pdf.l_margin)
        pdf.cell(_W, 8, clean_text(p_data["nome"]), new_x="LMARGIN", new_y="NEXT", fill=True)
        if p_data["info"]:
            pdf.set_font("Helvetica", "I", 9)
            pdf.set_text_color(100, 100, 120)
            pdf.set_x(pdf.l_margin)
            pdf.cell(_W, 5, clean_text(p_data["info"]), new_x="LMARGIN", new_y="NEXT")
            pdf.set_text_color(0, 0, 0)
        pdf.ln(2)
        for resp in p_data["respostas"]:
            _resposta_da_persona(pdf, resp)
        pdf.ln(4)


def gerar_pdf_entrevista(
    row: dict,
    respostas_rows: list,
    sinteses_rows: list,
    sinteses_perguntas_rows: list = None,
) -> bytes:
    """Relatório da entrevista em PDF: cabeçalho, sínteses e respostas por persona."""
    personas = _agrupar_por_persona(respostas_rows)

    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=20)

    _cabecalho(pdf, row, len(respostas_rows))
    if sinteses_rows:
        _secao_sintese_por_bloco(pdf, sinteses_rows)
    if sinteses_perguntas_rows:
        _secao_sintese_por_pergunta(pdf, sinteses_perguntas_rows)
    _secao_respostas_individuais(pdf, personas)

    return bytes(pdf.output())


def nome_arquivo_pdf(nome_entrevista: str) -> str:
    safe_name = re.sub(r'[^\w\s-]', '', nome_entrevista or "pesquisa").strip().replace(" ", "_")
    return f"relatorio_{safe_name}.pdf"


async def gerar_pdf_async(
    row: dict, respostas_rows: list, sinteses_rows: list, sinteses_perguntas_rows: list = None
) -> bytes:
    """Roda a geração (CPU-bound) num executor para não bloquear o event loop."""
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(
        None,
        gerar_pdf_entrevista,
        row,
        respostas_rows,
        sinteses_rows,
        sinteses_perguntas_rows,
    )
