"""Caracterização de `gerar_pdf_entrevista` (adapters/pdf/pdf_export.py).

Congela o PDF antes da refatoração que reduz a complexidade cognitiva de 45 para o
limite de 15 (`python:S3776`).

POR QUE UM SPY, E NÃO OS BYTES: o PDF carrega timestamp de criação, então dois PDFs
do mesmo conteúdo diferem byte a byte. E comparar só o TEXTO extraído não pegaria
regressão de formatação — uma seção que perde o negrito, um bloco que deixa de ter
fundo colorido, uma quebra de página que some. O spy grava a sequência completa de
chamadas ao FPDF (fonte, cor, posição, célula, quebra), que é exatamente o que
descreve o documento gerado.

⚠️ Se um destes falhar depois de uma refatoração, o PDF mudou. Regravar o golden
apaga a prova.
"""

import json
from pathlib import Path

import pytest
from fpdf import FPDF

from personas_sinteticas_quali.adapters.pdf import pdf_export

GOLDENS = Path(__file__).parent / "goldens"

# Métodos do FPDF cuja chamada descreve o documento. `output` fica de fora: devolve
# os bytes e não acrescenta nada ao roteiro de desenho.
_ESPIONADOS = (
    "add_page",
    "set_font",
    "set_text_color",
    "set_fill_color",
    "set_x",
    "set_auto_page_break",
    "cell",
    "multi_cell",
    "ln",
)


@pytest.fixture
def roteiro(monkeypatch):
    """Grava toda chamada ao FPDF feita durante a geração."""
    chamadas = []

    def _espiao(nome, original):
        def wrapper(self, *args, **kwargs):
            chamadas.append(f"{nome}({args!r}, {kwargs!r})")
            return original(self, *args, **kwargs)

        return wrapper

    for nome in _ESPIONADOS:
        monkeypatch.setattr(FPDF, nome, _espiao(nome, getattr(FPDF, nome)))
    return chamadas


def _golden(nome: str, chamadas: list) -> None:
    caminho = GOLDENS / f"{nome}.txt"
    atual = "\n".join(chamadas)
    if not caminho.exists():  # pragma: no cover - só na primeira gravação
        caminho.write_text(atual, encoding="utf-8")
        pytest.fail(f"golden {nome} criado — revise e rode de novo")
    assert atual == caminho.read_text(encoding="utf-8")


# --- entradas ----------------------------------------------------------------

DADOS_PERSONA = json.dumps(
    {
        "demografia": {
            "genero": "Feminino",
            "idade": 34,
            "socioeconomico": {"ocupacao": "Analista", "classe_social": "B2"},
            "localizacao": {"cidade": "Curitiba"},
        }
    }
)

DADOS_VIA_IDENTITY_CORE = json.dumps(
    {"identidade_completa": {"identity_core": {"demographics": {"genero": "M", "idade": 51}}}}
)

ROW = {"nome": "Pesquisa X", "criado_em": "2026-01-01T10:00:00", "total_personas": 2}

RESPOSTAS = [
    {
        "persona_id": "p1",
        "persona_nome": "Alice",
        "persona_dados": DADOS_PERSONA,
        "bloco": "Abertura",
        "pergunta": "Como começou?",
        "resposta": "Foi por acaso",
    },
    {
        "persona_id": "p1",
        "persona_nome": "Alice",
        "persona_dados": DADOS_PERSONA,
        "bloco": "Geral",  # bloco "Geral" NÃO é prefixado na pergunta
        "pergunta": "E hoje?",
        "resposta": "Melhorou",
    },
    {
        "persona_id": "p2",
        "persona_nome": None,  # cai no "Persona desconhecida"
        "persona_dados": DADOS_VIA_IDENTITY_CORE,
        "bloco": "Abertura",
        "pergunta": "Recomendaria?",
        "resposta": "Sim",
    },
]

SINTESES = [{"bloco": "Abertura", "sintese": "Todos citaram acaso"}]
SINTESES_PERGUNTAS = [
    {"bloco": "Abertura", "pergunta": "Como começou?", "sintese": "Acaso"},
    {"bloco": "Abertura", "pergunta": "Recomendaria?", "sintese": "Sim"},
    {"bloco": "Uso", "pergunta": "Com que frequência?", "sintese": "Diária"},
]


@pytest.mark.parametrize(
    "nome,row,respostas,sinteses,sinteses_perguntas",
    [
        ("pdf_completo", ROW, RESPOSTAS, SINTESES, SINTESES_PERGUNTAS),
        ("pdf_sem_sinteses", ROW, RESPOSTAS, [], None),
        ("pdf_so_sintese_bloco", ROW, RESPOSTAS, SINTESES, None),
        ("pdf_so_sintese_pergunta", ROW, RESPOSTAS, [], SINTESES_PERGUNTAS),
        ("pdf_sem_respostas", ROW, [], SINTESES, None),
        # `criado_em` fora do ISO: cai no except e usa o valor cru.
        (
            "pdf_data_invalida",
            {"nome": "P", "criado_em": "ontem", "total_personas": 1},
            RESPOSTAS,
            [],
            None,
        ),
        # row sem `nome` e sem `total_personas`: exercita os defaults.
        (
            "pdf_row_minima",
            {"criado_em": "2026-01-01T10:00:00"},
            RESPOSTAS,
            [],
            None,
        ),
        # persona_dados ausente e JSON inválido: os dois caem no info vazio.
        (
            "pdf_persona_dados_ruins",
            ROW,
            [
                {
                    "persona_id": "p1",
                    "persona_nome": "Sem dados",
                    "persona_dados": None,
                    "bloco": "B",
                    "pergunta": "q",
                    "resposta": "r",
                },
                {
                    "persona_id": "p2",
                    "persona_nome": "JSON quebrado",
                    "persona_dados": "{ nao e json",
                    "bloco": "B",
                    "pergunta": "q",
                    "resposta": "r",
                },
            ],
            [],
            None,
        ),
        # Texto com unicode que o clean_text normaliza (aspas curvas, travessão).
        (
            "pdf_unicode",
            {"nome": "Pesquisa “X” — 2026", "criado_em": "2026-01-01T10:00:00"},
            [
                {
                    "persona_id": "p1",
                    "persona_nome": "Ana",
                    "persona_dados": None,
                    "bloco": "B",
                    "pergunta": "Você gostou…?",
                    "resposta": "Sim — bastante",
                }
            ],
            [],
            None,
        ),
    ],
)
def test_gerar_pdf_entrevista_caracterizacao(
    roteiro, nome, row, respostas, sinteses, sinteses_perguntas
):
    saida = pdf_export.gerar_pdf_entrevista(row, respostas, sinteses, sinteses_perguntas)
    assert isinstance(saida, bytes) and saida.startswith(b"%PDF")
    _golden(nome, roteiro)
