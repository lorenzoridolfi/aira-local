"""Unit — geração determinística e persistência de atributos custom.

Cobre `GeradorPersonas._extrair_atributos_customizados` (extração de atributos
demográficos/firmográficos NÃO-padrão) e a atribuição round-robin feita em
`_validar_e_corrigir_perfis` para `atributos_demograficos`/`atributos_firmograficos`.

Nenhum LLM/DB é necessário: o helper de extração é estático e a validação só
usa `self._indexar_atributos`/`self._extrair_atributos_customizados`.
"""

from personas_sinteticas_quali.application.geracao.gerador_personas import (
    GeradorPersonas,
)


def _gerador() -> GeradorPersonas:
    # __init__ só guarda a camada; a validação não a utiliza.
    return GeradorPersonas(camada=None)


# ---------------------------------------------------------------------------
# _extrair_atributos_customizados
# ---------------------------------------------------------------------------
def test_extrai_demografico_custom():
    atributos = {
        "categorias": [
            {
                "id": "demograficos",
                "atributos": [
                    {"id": "estado-civil", "nome": "Estado civil",
                     "tags": ["Solteiro", "Casado"]},
                ],
            }
        ]
    }
    demo, firmo = GeradorPersonas._extrair_atributos_customizados(atributos)
    assert firmo == []
    assert len(demo) == 1
    assert demo[0]["id"] == "estado-civil"
    assert demo[0]["nome"] == "Estado civil"
    assert demo[0]["tags"] == ["Solteiro", "Casado"]


def test_extrai_firmografico_custom():
    atributos = {
        "categorias": [
            {
                "id": "firmograficos",
                "atributos": [
                    {"id": "faturamento-anual", "nome": "Faturamento anual",
                     "tags": ["Até 1M", "1M a 10M", "10M+"]},
                ],
            }
        ]
    }
    demo, firmo = GeradorPersonas._extrair_atributos_customizados(atributos)
    assert demo == []
    assert len(firmo) == 1
    assert firmo[0]["id"] == "faturamento-anual"
    assert firmo[0]["tags"] == ["Até 1M", "1M a 10M", "10M+"]


def test_ids_padrao_e_b2b_nao_sao_custom():
    atributos = {
        "categorias": [
            {
                "id": "demograficos",
                "atributos": [
                    {"id": "genero", "nome": "Gênero", "tags": ["M", "F"]},
                    {"id": "estado-civil", "nome": "Estado civil",
                     "tags": ["Solteiro"]},
                ],
            },
            {
                "id": "firmograficos",
                "atributos": [
                    {"id": "setor_atividade", "nome": "Setor",
                     "tags": ["Serviços"]},
                    {"id": "faturamento", "nome": "Faturamento",
                     "tags": ["Alto"]},
                ],
            },
        ]
    }
    demo, firmo = GeradorPersonas._extrair_atributos_customizados(atributos)
    demo_ids = {d["id"] for d in demo}
    firmo_ids = {f["id"] for f in firmo}
    assert "genero" not in demo_ids  # padrão
    assert "estado-civil" in demo_ids  # custom
    assert "setor_atividade" not in firmo_ids  # B2B padrão
    assert "faturamento" in firmo_ids  # custom


def test_atributo_sem_tags_ignorado():
    atributos = {
        "categorias": [
            {
                "id": "demograficos",
                "atributos": [
                    {"id": "vazio", "nome": "Vazio", "tags": []},
                    {"id": "so-branco", "nome": "Só branco", "tags": ["  ", ""]},
                    {"id": "estado-civil", "nome": "Estado civil",
                     "tags": ["Solteiro"]},
                ],
            }
        ]
    }
    demo, _ = GeradorPersonas._extrair_atributos_customizados(atributos)
    ids = {d["id"] for d in demo}
    assert ids == {"estado-civil"}


def test_extrair_entrada_invalida():
    demo, firmo = GeradorPersonas._extrair_atributos_customizados(None)
    assert demo == [] and firmo == []
    demo, firmo = GeradorPersonas._extrair_atributos_customizados({})
    assert demo == [] and firmo == []


# ---------------------------------------------------------------------------
# _validar_e_corrigir_perfis — round-robin de atributos custom
# ---------------------------------------------------------------------------
def test_validacao_atribui_demografico_custom_round_robin():
    atributos = {
        "categorias": [
            {
                "id": "demograficos",
                "atributos": [
                    {"id": "estado-civil", "nome": "Estado civil",
                     "tags": ["Solteiro", "Casado"]},
                ],
            }
        ]
    }
    perfis = [{"nome_completo": f"P{i}"} for i in range(4)]
    out = _gerador()._validar_e_corrigir_perfis(perfis, atributos)
    valores = [p["atributos_demograficos"][0]["valor"] for p in out]
    # round-robin i % len(tags): Solteiro, Casado, Solteiro, Casado
    assert valores == ["Solteiro", "Casado", "Solteiro", "Casado"]
    assert out[0]["atributos_demograficos"][0]["id"] == "estado-civil"
    assert out[0]["atributos_demograficos"][0]["nome"] == "Estado civil"


def test_validacao_atribui_firmografico_custom():
    atributos = {
        "categorias": [
            {
                "id": "firmograficos",
                "atributos": [
                    {"id": "faturamento-anual", "nome": "Faturamento anual",
                     "tags": ["Até 1M", "1M a 10M"]},
                ],
            }
        ]
    }
    perfis = [{"nome_completo": f"P{i}"} for i in range(3)]
    out = _gerador()._validar_e_corrigir_perfis(perfis, atributos)
    valores = [p["atributos_firmograficos"][0]["valor"] for p in out]
    assert valores == ["Até 1M", "1M a 10M", "Até 1M"]


def test_validacao_sem_custom_nao_cria_chaves():
    atributos = {
        "categorias": [
            {
                "id": "demograficos",
                "atributos": [
                    {"id": "genero", "nome": "Gênero", "tags": ["Masculino"]},
                ],
            }
        ]
    }
    perfis = [{"nome_completo": "P0", "genero": "Feminino"}]
    out = _gerador()._validar_e_corrigir_perfis(perfis, atributos)
    assert "atributos_demograficos" not in out[0]
    assert "atributos_firmograficos" not in out[0]


def test_validacao_processa_custom_mesmo_sem_demo_comp_padrao():
    # Guard não deve pular quando só há atributos custom.
    atributos = {
        "categorias": [
            {
                "id": "demograficos",
                "atributos": [
                    {"id": "estado-civil", "nome": "Estado civil",
                     "tags": ["Solteiro", "Casado"]},
                ],
            }
        ]
    }
    perfis = [{"nome_completo": "P0"}, {"nome_completo": "P1"}]
    out = _gerador()._validar_e_corrigir_perfis(perfis, atributos)
    assert out[0]["atributos_demograficos"][0]["valor"] == "Solteiro"
    assert out[1]["atributos_demograficos"][0]["valor"] == "Casado"
