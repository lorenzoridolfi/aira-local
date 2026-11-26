"""Caracterização de `_agregar_amostra` (application/entrevista_service.py).

Congela a saída antes da refatoração que reduz a complexidade cognitiva de 57 para
o limite de 15 (`python:S3776`).

`entrevista_service.py` tinha **10,6% de cobertura** — a pior do serviço. Esta
função monta os chips de "Dados da amostra" da tela de resultados: um chip que
suma, mude de categoria ou perca a distribuição percentual não quebra nada aqui
dentro, só apaga informação da tela.

⚠️ A ordem dos chips importa: demográficos primeiro (na ordem sexo → idade →
escolaridade), depois comportamentais/contextuais na ordem de inserção do dict.
Os goldens congelam a lista inteira, então uma reordenação reprova.
"""

import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from personas_sinteticas_quali.application.entrevista_service import EntrevistaService

GOLDENS = Path(__file__).parent / "goldens"


@pytest.fixture
def service():
    """`_agregar_amostra` não toca LLM, repositório nem UoW."""
    return EntrevistaService(uow=None, uow_factory=None, max_workers=1)


def _golden(nome: str, obj) -> None:
    caminho = GOLDENS / f"{nome}.json"
    atual = json.dumps(obj, ensure_ascii=False, indent=2, default=str)
    if not caminho.exists():  # pragma: no cover - só na primeira gravação
        caminho.write_text(atual, encoding="utf-8")
        pytest.fail(f"golden {nome} criado — revise e rode de novo")
    assert atual == caminho.read_text(encoding="utf-8")


# --- entradas ----------------------------------------------------------------

def _dados(genero=None, idade=None, escolaridade=None, comportamentais=None, definicoes=True):
    perfil = {}
    if comportamentais is not None:
        perfil["atributos_comportamentais"] = comportamentais
    if definicoes:
        perfil["atributos_definidos"] = {
            "categorias": [
                {
                    "id": "comportamentais",
                    "atributos": [{"id": "compra", "nome": "Hábito de compra"}],
                },
                {
                    "id": "contextuais",
                    "atributos": [{"id": "momento", "nome": "Momento de vida"}],
                },
                # Categoria que NÃO mapeia para behavioral/contextual: ignorada.
                {"id": "demograficos", "atributos": [{"id": "genero", "nome": "Gênero"}]},
            ]
        }
    demo = {}
    if genero:
        demo["genero"] = genero
    if idade is not None:
        demo["idade"] = idade
    if escolaridade:
        demo["socioeconomico"] = {"nivel_educacional": escolaridade}
    return {"demografia": demo, "perfil_basico": perfil}


def _row(pid, dados):
    return {"persona_id": pid, "persona_dados": json.dumps(dados) if dados is not None else None}


TRES_PERSONAS = [
    _row("p1", _dados("Feminino", 34, "Superior",
                      [{"id": "compra", "valor": "Sempre"}, {"id": "momento", "valor": "Carreira"}])),
    _row("p2", _dados("Masculino", 45, "Médio",
                      [{"id": "compra", "valor": "Sempre"}, {"id": "momento", "valor": "Família"}])),
    _row("p3", _dados("Feminino", 28, "Superior",
                      [{"id": "compra", "valor": "Nunca"}, {"id": "momento", "valor": "Carreira"}])),
]


@pytest.mark.parametrize(
    "nome,rows",
    [
        ("amostra_tres_personas", TRES_PERSONAS),
        # Mesma persona repetida em várias linhas: conta uma vez só.
        ("amostra_persona_repetida", TRES_PERSONAS + [TRES_PERSONAS[0], TRES_PERSONAS[0]]),
        ("amostra_vazia", []),
        # Sem demografia: nenhum chip demográfico aparece.
        (
            "amostra_sem_demografia",
            [_row("p1", _dados(comportamentais=[{"id": "compra", "valor": "Sempre"}]))],
        ),
        # Só demografia parcial: só os chips correspondentes.
        ("amostra_demografia_parcial", [_row("p1", _dados(genero="Feminino"))]),
        # persona_dados inválido / ausente → degrade silencioso.
        (
            "amostra_dados_invalidos",
            [
                {"persona_id": "p1", "persona_dados": "{ não é json"},
                {"persona_id": "p2", "persona_dados": None},
            ],
        ),
        # Atributo com valor mas SEM definição de categoria: não vira chip.
        (
            "amostra_atributo_sem_definicao",
            [
                _row(
                    "p1",
                    _dados(
                        "Feminino", 30, "Superior",
                        [{"id": "orfao", "valor": "X"}],
                        definicoes=False,
                    ),
                )
            ],
        ),
        # Percentual que não fecha em 100 (1/3 = 33%): prova o round().
        (
            "amostra_percentual_quebrado",
            [
                _row("p1", _dados("F", 30, "Superior", [{"id": "compra", "valor": "A"}])),
                _row("p2", _dados("F", 31, "Superior", [{"id": "compra", "valor": "B"}])),
                _row("p3", _dados("F", 32, "Superior", [{"id": "compra", "valor": "C"}])),
            ],
        ),
        # Linha sem persona_id: ignorada.
        ("amostra_sem_persona_id", [{"persona_dados": json.dumps(_dados("F", 30, "Superior"))}]),
    ],
)
def test_agregar_amostra_caracterizacao(service, nome, rows):
    _golden(nome, service._agregar_amostra(rows))
