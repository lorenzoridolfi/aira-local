"""Caracterização das funções puras de `gerador_personas.py`.

Congela a saída antes das refatorações que reduzem a complexidade cognitiva
(`python:S3776`) de `_normalizar_demograficos` (33), `_indexar_atributos` (18),
`_extrair_atributos_customizados` (20) e `_validar_e_corrigir_perfis` (118).

O arquivo tinha 43,8% de cobertura — a menor entre os alvos desta onda com lógica
de negócio densa. `_validar_e_corrigir_perfis` corrige perfis de persona
DETERMINISTICAMENTE (round-robin por índice), então uma refatoração que troque a
ordem de avaliação muda quais personas são corrigidas e para quê, sem quebrar
nada visível.

⚠️ Goldens não se regravam para acomodar refatoração.
"""

import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from personas_sinteticas_quali.application.geracao.gerador_personas import GeradorPersonas

GOLDENS = Path(__file__).parent / "goldens"


@pytest.fixture
def gerador():
    """`camada` só é usada nas etapas que chamam LLM; as puras não a tocam."""
    return GeradorPersonas(camada=SimpleNamespace(model="dummy"))


def _golden(nome: str, obj) -> None:
    caminho = GOLDENS / f"{nome}.json"
    atual = json.dumps(obj, ensure_ascii=False, indent=2, sort_keys=True, default=str)
    if not caminho.exists():  # pragma: no cover - só na primeira gravação
        caminho.write_text(atual, encoding="utf-8")
        pytest.fail(f"golden {nome} criado — revise e rode de novo")
    assert atual == caminho.read_text(encoding="utf-8")


# --- entradas ----------------------------------------------------------------

ATRIBUTOS_B2C = {
    "tipo_publico": "B2C",
    "categorias": [
        {
            "id": "demograficos",
            "atributos": [
                {"id": "genero", "nome": "Gênero", "tags": ["Feminino", "Masculino"]},
                {"id": "faixa_etaria", "nome": "Faixa etária", "tags": ["25-34", "35-44"]},
                {"id": "classe_social", "nome": "Classe", "tags": ["B2", "C1"]},
                # sem tags: some do índice, mas ganha default na normalização
                {"id": "ocupacao", "nome": "Ocupação", "tags": []},
                # custom (não está na lista de ids padrão)
                {"id": "hobby_favorito", "nome": "Hobby", "tags": ["Corrida", "Leitura"]},
            ],
        },
        {
            "id": "comportamentais",
            "atributos": [
                {"id": "compra_online", "nome": "Compra online", "tags": ["Sempre", "Às vezes"]},
                {"id": "sem_tags", "nome": "Vazio", "tags": []},
            ],
        },
    ],
}

ATRIBUTOS_B2B = {
    "tipo_publico": "B2B",
    "categorias": [
        {
            "id": "demograficos",
            "atributos": [
                {"id": "setor_atividade", "nome": "Setor", "tags": ["Indústria"]},
                {"id": "porte_empresa", "nome": "Porte", "tags": ["Média"]},
                {"id": "maturidade_digital", "nome": "Maturidade", "tags": ["Alta", "Baixa"]},
            ],
        },
        {
            "id": "firmograficos",
            "atributos": [
                {"id": "cargo", "nome": "Cargo", "tags": ["Gerente"]},
                {"id": "certificacoes", "nome": "Certificações", "tags": ["ISO 9001"]},
            ],
        },
    ],
}

# Mais de MAX_COMPORTAMENTAIS: exercita o corte da lista.
ATRIBUTOS_MUITOS_COMPORTAMENTAIS = {
    "tipo_publico": "B2C",
    "categorias": [
        {
            "id": "comportamentais",
            "atributos": [{"id": f"c{i}", "nome": f"C{i}", "tags": []} for i in range(20)],
        }
    ],
}

# Categoria identificada pelo NOME, não pelo id — `_norm` cobre os dois.
ATRIBUTOS_POR_NOME = {
    "categorias": [
        {"nome": "Demográficos", "atributos": [{"nome": "Gênero", "tags": ["F"]}]},
        {"nome": "Firmográficos", "atributos": [{"nome": "Certificação", "tags": ["ISO"]}]},
    ]
}

PERFIS = [
    {"nome_completo": "Ana", "genero": "Masculino", "idade": 60, "classe_social": "A"},
    {"nome_completo": "Bruno", "genero": "Feminino", "idade": 30, "classe_social": "B2"},
    {"nome_completo": "Carla", "genero": "Nao-binario", "idade": "sem idade", "classe_social": ""},
]


def _cat_demo(*atributos):
    return {"categorias": [{"id": "demograficos", "atributos": list(atributos)}]}


ATRIBUTOS_LOCALIZACAO = _cat_demo(
    {"id": "localizacao", "nome": "Local", "tags": ["Curitiba, PR", "Sao Paulo, SP"]}
)
ATRIBUTOS_LOCALIZACAO_GENERICA = _cat_demo(
    {"id": "localizacao", "nome": "Local", "tags": ["Brasil", "Regiao Sul"]}
)
PERFIS_COM_CIDADE = [
    # casa por substring com "Curitiba, PR" → não mexe
    {"nome_completo": "Ana", "cidade": "Curitiba", "estado": "PR"},
    # não casa → vira "Sao Paulo" + estado "SP" (índice 1)
    {"nome_completo": "Bruno", "cidade": "Manaus", "estado": "AM"},
    # cidade vazia nunca casa → índice 2 volta para a primeira tag
    {"nome_completo": "Carla", "cidade": ""},
]

ATRIBUTOS_NIVEL = _cat_demo(
    {"id": "escolaridade", "nome": "Escolaridade", "tags": ["Graduação", "Pós-graduação"]},
    {"id": "estado_civil", "nome": "Estado civil", "tags": ["União estável", "Solteiro"]},
)
PERFIS_NIVEL = [
    # "Superior Completo" tem nível "superior", igual a "Graduação" → mantido.
    # "Casado" tem nível "casado", igual a "União estável" → mantido.
    {"nome_completo": "Ana", "escolaridade": "Superior Completo", "estado_civil": "Casado"},
    # "Fundamental" e "Viúvo" não estão entre os níveis alvo → corrigidos.
    {"nome_completo": "Bruno", "escolaridade": "Fundamental", "estado_civil": "Viúvo"},
]

ATRIBUTOS_B2B_CAMPOS = _cat_demo(
    {"id": "setor_atividade", "nome": "Setor", "tags": ["Indústria", "Varejo"]},
    {"id": "cargo", "nome": "Cargo", "tags": ["Gerente", "Diretor"]},
)
PERFIS_B2B = [
    {"nome_completo": "Ana", "setor_atividade": "Indústria pesada", "cargo": "Estagiário"},
    {"nome_completo": "Bruno", "setor_atividade": "Agro", "cargo": "Diretor comercial"},
]

ATRIBUTOS_COMPORT = {
    "categorias": [
        {
            "id": "comportamentais",
            "atributos": [{"id": "compra", "nome": "Compra", "tags": ["Sempre", "Nunca"]}],
        }
    ]
}
PERFIS_COMPORT = [
    # valor válido em caixa baixa → mantido, mas recopiado como "Sempre"
    {"nome_completo": "Ana", "atributos_comportamentais": [{"id": "compra", "valor": "sempre"}]},
    # valor inválido → forçado pelo índice
    {"nome_completo": "Bruno", "atributos_comportamentais": [{"id": "compra", "valor": "talvez"}]},
    # ausente → forçado pelo índice
    {"nome_completo": "Carla"},
]


# --- _indexar_atributos ------------------------------------------------------

@pytest.mark.parametrize(
    "nome,atributos",
    [
        ("idx_b2c", ATRIBUTOS_B2C),
        ("idx_b2b", ATRIBUTOS_B2B),
        ("idx_por_nome", ATRIBUTOS_POR_NOME),
        ("idx_vazio", {}),
        ("idx_nao_dict", "não é dict"),
        ("idx_categorias_none", {"categorias": None}),
    ],
)
def test_indexar_atributos_caracterizacao(nome, atributos):
    demo, comp = GeradorPersonas._indexar_atributos(atributos)
    _golden(nome, {"demo": demo, "comp": comp})


# --- _extrair_atributos_customizados -----------------------------------------

@pytest.mark.parametrize(
    "nome,atributos",
    [
        ("custom_b2c", ATRIBUTOS_B2C),
        ("custom_b2b", ATRIBUTOS_B2B),
        ("custom_por_nome", ATRIBUTOS_POR_NOME),
        ("custom_vazio", {}),
        ("custom_nao_dict", None),
    ],
)
def test_extrair_customizados_caracterizacao(nome, atributos):
    demo_custom, firmo_custom = GeradorPersonas._extrair_atributos_customizados(atributos)
    _golden(nome, {"demo_custom": demo_custom, "firmo_custom": firmo_custom})


# --- _normalizar_demograficos ------------------------------------------------

@pytest.mark.parametrize(
    "nome,atributos,tipo",
    [
        ("norm_b2c", ATRIBUTOS_B2C, "B2C"),
        ("norm_b2b", ATRIBUTOS_B2B, "B2B"),
        # Mesmo dado, tipo trocado: prova que o conjunto de esperados muda.
        ("norm_b2c_como_b2b", ATRIBUTOS_B2C, "B2B"),
        ("norm_corte_comportamentais", ATRIBUTOS_MUITOS_COMPORTAMENTAIS, "B2C"),
        ("norm_vazio", {}, "B2C"),
        ("norm_nao_dict", "texto", "B2C"),
    ],
)
def test_normalizar_demograficos_caracterizacao(gerador, nome, atributos, tipo):
    # Cópia profunda: a função MUTA o dict recebido.
    entrada = json.loads(json.dumps(atributos)) if isinstance(atributos, dict) else atributos
    _golden(nome, gerador._normalizar_demograficos(entrada, tipo))


# --- _validar_e_corrigir_perfis ----------------------------------------------

@pytest.mark.parametrize(
    "nome,perfis,atributos",
    [
        ("valida_b2c", PERFIS, ATRIBUTOS_B2C),
        ("valida_b2b", PERFIS, ATRIBUTOS_B2B),
        # Sem nenhum atributo indexável: retorna os perfis intocados (early return).
        ("valida_sem_atributos", PERFIS, {}),
        ("valida_perfis_vazios", [], ATRIBUTOS_B2C),
        # Perfil sem nome: o relatório usa "Persona {i+1}".
        ("valida_perfil_sem_nome", [{"genero": "X", "idade": 99}], ATRIBUTOS_B2C),
        # Localização: cidade que casa por substring, cidade que não casa (e é
        # reescrita, partindo "Cidade, UF" em cidade+estado) e tag genérica, que
        # NÃO deve forçar nada — senão a persona passa a "morar em Brasil".
        ("valida_localizacao", PERFIS_COM_CIDADE, ATRIBUTOS_LOCALIZACAO),
        ("valida_localizacao_generica", PERFIS_COM_CIDADE, ATRIBUTOS_LOCALIZACAO_GENERICA),
        # Escolaridade/estado civil casam por NÍVEL: "Superior Completo" bate com
        # "Graduação", "Casado" bate com "União estável".
        ("valida_por_nivel", PERFIS_NIVEL, ATRIBUTOS_NIVEL),
        # Campos B2B por substring — só corrigidos quando já existem no perfil.
        ("valida_b2b_substring", PERFIS_B2B, ATRIBUTOS_B2B_CAMPOS),
        ("valida_b2b_campo_ausente", [{"nome_completo": "Sem campos"}], ATRIBUTOS_B2B_CAMPOS),
        # Comportamental já válido, porém com caixa diferente da tag: mantido, mas
        # recopiado com o casing da tag.
        ("valida_comport_casing", PERFIS_COMPORT, ATRIBUTOS_COMPORT),
    ],
)
def test_validar_e_corrigir_perfis_caracterizacao(gerador, nome, perfis, atributos):
    entrada = json.loads(json.dumps(perfis))
    _golden(nome, gerador._validar_e_corrigir_perfis(entrada, atributos))
