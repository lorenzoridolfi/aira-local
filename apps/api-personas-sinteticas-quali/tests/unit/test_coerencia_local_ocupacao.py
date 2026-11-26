"""Cidade, bairro e ocupação coerentes depois da correção de aderência (CL-01..09).

Cenário do grupo «Velhinhos bradesco» (11/11): a Fase 2 seguiu o briefing (5
regiões, bairros de Recife, Salvador, Manaus…) e os chips de Localização eram
só cidades do Sudeste e do Sul. A correção trocava a cidade e deixava o bairro
("São Paulo / Boa Viagem"); e "Aposentada do INSS" não casava com o chip
"Aposentado".
"""

from __future__ import annotations

import asyncio
import importlib.util
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from personas_sinteticas_quali.application.geracao import coerencia_perfil as cp
from personas_sinteticas_quali.application.geracao import schemas_v3 as sc
from personas_sinteticas_quali.application.geracao.gerador_personas import GeradorPersonas

_RAIZ = Path(__file__).resolve().parents[4]
_LAYER_DIR = _RAIZ / "apps/microservices/layers/aira-persona-domain-layer/python"
_API_MODULO = Path(cp.__file__)


@pytest.fixture
def gerador():
    return GeradorPersonas(camada=SimpleNamespace(model="dummy"))


def _atributos(localizacao, ocupacao=None, bairros=None, genero=None):
    demo = [{"id": "localizacao", "nome": "Localização", "tags": localizacao}]
    if ocupacao:
        demo.append({"id": "ocupacao", "nome": "Ocupação", "tags": ocupacao})
    if bairros:
        demo.append({"id": "bairros", "nome": "Bairros", "tags": bairros})
    if genero:
        demo.append({"id": "genero", "nome": "Gênero", "tags": genero})
    return {
        "tipo_publico": "B2C",
        "categorias": [{"id": "demograficos", "nome": "Demográficos", "atributos": demo}],
    }


# Como a Fase 2 devolveu: 8 SE, 3 S, 3 NE, 1 CO, 1 N, cada um com o bairro da sua cidade.
_LLM = [
    ("São Paulo", "SP", "Moema"), ("Campinas", "SP", "Cambuí"), ("Rio de Janeiro", "RJ", "Tijuca"),
    ("Niterói", "RJ", "Icaraí"), ("Belo Horizonte", "MG", "Savassi"), ("Santos", "SP", "Gonzaga"),
    ("Vitória", "ES", "Praia do Canto"), ("Juiz de Fora", "MG", ""),
    ("Curitiba", "PR", "Batel"), ("Porto Alegre", "RS", "Moinhos de Vento"),
    ("Florianópolis", "SC", "Jurerê"),
    ("Recife", "PE", "Boa Viagem"), ("Salvador", "BA", "Pituba"), ("Fortaleza", "CE", "Meireles"),
    ("Goiânia", "GO", "Setor Marista"), ("Manaus", "AM", "Adrianópolis"),
]


def _perfis_llm():
    return [
        {"nome_completo": f"P{k}", "cidade": c, "estado": uf, "bairro": b}
        for k, (c, uf, b) in enumerate(_LLM)
    ]


_CHIPS_SUDESTE_SUL = [
    "São Paulo", "Campinas", "Rio de Janeiro", "Niterói", "Belo Horizonte",
    "Curitiba", "Porto Alegre", "Vitória", "Santos", "Florianópolis",
]
_BAIRROS_CHIPS = ["Tijuca", "Moema", "Batel", "Moinhos de Vento", "Boa Viagem", "Meireles", "Savassi"]


# --- CL-02..04: localização -------------------------------------------------

def test_troca_de_cidade_nunca_deixa_bairro_de_outra_cidade_nem_uf_antiga(gerador):
    perfis = _perfis_llm()
    gerador._validar_e_corrigir_perfis(perfis, _atributos(_CHIPS_SUDESTE_SUL, bairros=_BAIRROS_CHIPS))

    for p in perfis:
        dono = cp.cidade_do_bairro(p["bairro"])
        assert dono in ("", p["cidade"]), p
        assert p["estado"] == cp.uf_da_cidade(p["cidade"]), p


def test_troca_prefere_chip_livre_e_nao_repete_cidade_enquanto_houver(gerador):
    perfis = _perfis_llm()[:10]  # 10 chips, 10 perfis: dá para não repetir
    perfis[0]["cidade"], perfis[0]["estado"], perfis[0]["bairro"] = "Recife", "PE", "Boa Viagem"
    gerador._validar_e_corrigir_perfis(perfis, _atributos(_CHIPS_SUDESTE_SUL))

    cidades = [p["cidade"] for p in perfis]
    assert len(set(cidades)) == len(cidades)


def test_troca_prefere_a_mesma_regiao_da_cidade_original(gerador):
    perfis = [{"nome_completo": "Ana", "cidade": "Fortaleza", "estado": "CE", "bairro": "Meireles"}]
    gerador._validar_e_corrigir_perfis(perfis, _atributos(["São Paulo", "Salvador", "Curitiba"]))
    assert (perfis[0]["cidade"], perfis[0]["estado"], perfis[0]["bairro"]) == ("Salvador", "BA", "")


def test_bairro_novo_vem_do_chip_da_nova_cidade(gerador):
    perfis = [{"nome_completo": "Ana", "cidade": "Recife", "estado": "PE", "bairro": "Boa Viagem"}]
    gerador._validar_e_corrigir_perfis(
        perfis, _atributos(["Rio de Janeiro"], bairros=["Moema", "Tijuca"])
    )
    assert (perfis[0]["cidade"], perfis[0]["estado"], perfis[0]["bairro"]) == ("Rio de Janeiro", "RJ", "Tijuca")


def test_troca_nao_repete_bairro_ja_usado(gerador):
    perfis = [
        {"nome_completo": "Helena", "cidade": "São Paulo", "estado": "SP", "bairro": "Moema"},
        {"nome_completo": "Neide", "cidade": "Recife", "estado": "PE", "bairro": "Boa Viagem"},
    ]
    gerador._validar_e_corrigir_perfis(perfis, _atributos(["São Paulo"], bairros=["Moema"]))
    assert (perfis[1]["cidade"], perfis[1]["estado"], perfis[1]["bairro"]) == ("São Paulo", "SP", "")


def test_chips_que_cobrem_o_briefing_mantem_as_5_regioes(gerador):
    """CL-01 + correção: com os chips cobrindo o briefing, nada muda e as 5 regiões ficam."""
    perfis = _perfis_llm()
    chips = [c for c, _, _ in _LLM]
    gerador._validar_e_corrigir_perfis(perfis, _atributos(chips, bairros=_BAIRROS_CHIPS))

    assert [(p["cidade"], p["bairro"]) for p in perfis] == [(c, b) for c, _, b in _LLM]
    regioes = {cp.regiao_de(p["cidade"], p["estado"]) for p in perfis}
    assert regioes == {"norte", "nordeste", "centro-oeste", "sudeste", "sul"}


def test_tag_com_uf_e_tag_generica():
    rel = []
    p = {"cidade": "Recife", "estado": "PE"}
    cp.corrigir_localizacao(p, 0, ["Londrina, PR"], [], cp.UsoLocal(), rel, "x")
    assert (p["cidade"], p["estado"]) == ("Londrina", "PR")
    assert "bairro" not in p  # perfil sem bairro e sem chip de bairro: não inventa o campo

    p = {"cidade": "Recife", "estado": "PE", "bairro": "Pina"}
    cp.corrigir_localizacao(p, 0, ["Brasil"], [], cp.UsoLocal(), rel, "x")
    assert p == {"cidade": "Recife", "estado": "PE", "bairro": "Pina"}


def test_cidade_desconhecida_zera_a_uf_antiga():
    p = {"cidade": "Recife", "estado": "PE", "bairro": "Boa Viagem"}
    cp.corrigir_localizacao(p, 0, ["Itapetininga"], [], cp.UsoLocal(), [], "x")
    assert (p["cidade"], p["estado"], p["bairro"]) == ("Itapetininga", "", "")


# --- CL-10/11: cidade aderente, bairro/UF de outra cidade ---------------------
# Grupo "Cliente Bradesco 60+" (hml, 11/11): a Fase 2 devolveu "Campinas / SP /
# Perdizes" e a validação disse "todos os perfis já respeitavam os atributos".

_CHIPS_BRADESCO = [
    "São Paulo", "Rio de Janeiro", "Belo Horizonte", "Campinas", "Santos", "Vitória",
    "Porto Alegre", "Curitiba", "Florianópolis", "Salvador", "Recife", "Fortaleza",
    "Brasília", "Goiânia", "Belém", "Manaus",
]


def test_cidade_do_chip_com_bairro_de_outra_cidade_perde_o_bairro(gerador):
    perfis = [{"nome_completo": "Roberto Azevedo", "cidade": "Campinas", "estado": "SP", "bairro": "Perdizes"}]
    gerador._validar_e_corrigir_perfis(perfis, _atributos(_CHIPS_BRADESCO))
    assert (perfis[0]["cidade"], perfis[0]["estado"], perfis[0]["bairro"]) == ("Campinas", "SP", "")


def test_bairro_trocado_vem_do_chip_da_cidade_e_nao_repete(gerador):
    perfis = [
        {"nome_completo": "Marcos", "cidade": "Campinas", "estado": "SP", "bairro": "Cambuí"},
        {"nome_completo": "Roberto", "cidade": "Campinas", "estado": "SP", "bairro": "Perdizes"},
    ]
    gerador._validar_e_corrigir_perfis(
        perfis, _atributos(_CHIPS_BRADESCO, bairros=["Perdizes", "Cambuí", "Taquaral"])
    )
    assert [p["bairro"] for p in perfis] == ["Cambuí", "Taquaral"]


def test_cidade_do_chip_com_uf_de_outra_cidade_recebe_a_uf_certa(gerador):
    perfis = [{"nome_completo": "Yara", "cidade": "Vitória", "estado": "AM", "bairro": "Adrianópolis"}]
    gerador._validar_e_corrigir_perfis(perfis, _atributos(_CHIPS_BRADESCO))
    assert (perfis[0]["cidade"], perfis[0]["estado"], perfis[0]["bairro"]) == ("Vitória", "ES", "")


def test_cidade_do_chip_coerente_ou_bairro_desconhecido_nao_muda(gerador):
    perfis = [
        {"nome_completo": "A", "cidade": "Campinas", "estado": "SP", "bairro": "Cambuí"},
        {"nome_completo": "B", "cidade": "Brasília", "estado": "DF", "bairro": "Águas Claras"},
        {"nome_completo": "C", "cidade": "Santos", "estado": "São Paulo", "bairro": "Vila Belmiro"},
    ]
    antes = json.loads(json.dumps(perfis))
    gerador._validar_e_corrigir_perfis(perfis, _atributos(_CHIPS_BRADESCO))
    assert perfis == antes


def test_chip_generico_tambem_confere_o_bairro():
    p = {"cidade": "Campinas", "estado": "SP", "bairro": "Perdizes"}
    cp.corrigir_localizacao(p, 0, ["Brasil"], [], cp.UsoLocal(), [], "x")
    assert p == {"cidade": "Campinas", "estado": "SP", "bairro": ""}


# --- CL-05..08: ocupação ----------------------------------------------------

_OCUPACOES = ["Aposentado", "Profissional liberal", "Pequeno empresário", "Servidor público aposentado", "Comerciante aposentado"]


@pytest.mark.parametrize("profissao", ["Aposentada do INSS", "Aposentado", "aposentada", "Servidora pública aposentada"])
def test_aposentada_casa_com_o_chip_e_fica_como_veio(gerador, profissao):
    p = {"nome_completo": "Ana", "genero": "Feminino", "profissao": profissao, "cargo": "Aposentada do INSS"}
    gerador._validar_e_corrigir_perfis([p], _atributos(["Brasil"], ocupacao=_OCUPACOES))
    assert p["profissao"] == profissao


def test_profissao_fora_do_chip_segue_o_cargo_flexionada(gerador):
    p = {"nome_completo": "Ana", "genero": "Feminino", "profissao": "Do lar", "cargo": "Servidora pública aposentada"}
    gerador._validar_e_corrigir_perfis([p], _atributos(["Brasil"], ocupacao=["Comerciante", "Servidor público aposentado"]))
    assert p["profissao"] == "Servidora pública aposentada"


def test_rodizio_flexiona_no_feminino_e_cargo_acompanha():
    rel = []
    p = {"genero": "Feminino", "profissao": "Engenheira", "cargo": "Engenheira civil"}
    cp.corrigir_ocupacao(p, 0, ["Pequeno empresário"], True, rel, "Ana")
    assert p["profissao"] == "Pequena empresária"
    assert p["cargo"] == "Pequena empresária"


def test_rodizio_nao_mexe_em_cargo_que_nao_descrevia_a_profissao():
    p = {"profissao": "Engenheiro", "cargo": "Diretor"}
    cp.corrigir_ocupacao(p, 0, ["Comerciante"], False, [], "João")
    assert (p["profissao"], p["cargo"]) == ("Comerciante", "Diretor")


@pytest.mark.parametrize(
    "masc,fem",
    [
        ("Aposentado", "Aposentada"),
        ("Servidor público aposentado", "Servidora pública aposentada"),
        ("Técnico de seguro", "Técnica de seguro"),
        ("Profissional liberal", "Profissional liberal"),
        ("Do lar", "Do lar"),
        ("Dono de empresa", "Dona de empresa"),
    ],
)
def test_flexionar_feminino(masc, fem):
    assert cp.flexionar_feminino(masc) == fem


def test_b2b_por_substring_ignora_flexao(gerador):
    p = {"nome_completo": "Ana", "cargo": "Diretora financeira"}
    atributos = {
        "tipo_publico": "B2B",
        "categorias": [{"id": "demograficos", "atributos": [{"id": "cargo", "tags": ["Diretor"]}]}],
    }
    gerador._validar_e_corrigir_perfis([p], atributos)
    assert p["cargo"] == "Diretora financeira"


# --- CL-01: Fase 1 ----------------------------------------------------------

def test_schema_da_fase_1_cabe_5_regioes_e_20_cidades():
    campos = sc.LocalizacoesV3.model_fields
    assert "1 a 5 regiões" in campos["regioes"].description
    assert "1 a 20 cidades" in campos["cidades"].description


def test_prompt_da_fase_1_pede_cidades_cobrindo_as_regioes(gerador):
    capturado = {}

    async def _structured(messages, response_model, temperature):
        capturado["user"] = messages[1]["content"]
        raise RuntimeError("sem LLM no teste")

    gerador.camada = SimpleNamespace(model="dummy", _llm=SimpleNamespace(structured=_structured))
    asyncio.run(gerador._gerar_atributos("60+ em todas as regiões", 16, "B2C"))
    assert "cobrir TODAS as regiões citadas" in capturado["user"]
    assert "pelo menos 16 cidades distintas" in capturado["user"]


# --- CL-09: lambda ----------------------------------------------------------

def test_modulo_identico_na_layer():
    assert (_LAYER_DIR / "coerencia_perfil.py").read_text() == _API_MODULO.read_text()


@pytest.fixture(scope="module")
def layer():
    spec = importlib.util.spec_from_file_location("_layer_gerador_cl", _LAYER_DIR / "gerador_personas.py")
    modulo = importlib.util.module_from_spec(spec)
    sys.path.insert(0, str(_LAYER_DIR))
    try:
        spec.loader.exec_module(modulo)
    finally:
        sys.path.remove(str(_LAYER_DIR))
    return modulo


def test_layer_corrige_igual_a_api(gerador, layer):
    atributos = _atributos(
        _CHIPS_SUDESTE_SUL, ocupacao=_OCUPACOES, bairros=_BAIRROS_CHIPS, genero=["Feminino", "Masculino"]
    )
    base = _perfis_llm()
    for k, p in enumerate(base):
        p["genero"] = "Feminino" if k % 2 else "Masculino"
        p["profissao"] = "Aposentada do INSS" if k % 2 else "Médico"
        p["cargo"] = "Aposentada do INSS" if k % 2 else "Médico clínico"

    api = gerador._validar_e_corrigir_perfis(json.loads(json.dumps(base)), json.loads(json.dumps(atributos)))
    lam = layer._validar_e_corrigir_perfis(json.loads(json.dumps(base)), json.loads(json.dumps(atributos)))
    assert api == lam
