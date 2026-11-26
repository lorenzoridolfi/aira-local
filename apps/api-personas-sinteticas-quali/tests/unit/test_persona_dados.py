"""Unit de `domain.persona_dados` — normalização e contratos defensivos."""

import json

import pytest

from personas_sinteticas_quali.domain.persona_dados import (
    atributos_comportamentais_frontend,
    atributos_demograficos_frontend,
    atributos_firmograficos_frontend,
    mesmo_texto,
    normalize_ocean,
    perfil_detalhe,
    remapear_comportamentais,
    resumo_fields,
    safe_json_load,
    sem_nul,
    strip_diacritics,
    tem_nul,
)

NUL = "\x00"


# --- normalize_ocean ---------------------------------------------------------

@pytest.mark.parametrize(
    "raw,expected",
    [
        (None, 0.5),
        ("nao-numero", 0.5),
        (0.3, 0.3),
        (1.0, 1.0),
        (8, 0.8),      # int 1-10 (v3)
        (10, 1.0),
        (7, 0.7),
        (5, 0.5),
        # OC-01: a escala sai da forma do número — inteiro 1 é o mínimo (10%),
        # não o 1.0 da escala 0-1 (antes virava 100%).
        (1, 0.1),
        ("1", 0.1),
        ("8", 0.8),
        ("1.0", 1.0),
        (8.0, 0.8),
        (0.0, 0.0),
    ],
)
def test_normalize_ocean(raw, expected):
    assert normalize_ocean(raw) == expected


# --- safe_json_load ----------------------------------------------------------

def test_safe_json_load_variants():
    assert safe_json_load(None) is None
    assert safe_json_load("") is None
    assert safe_json_load("{invalido") is None
    assert safe_json_load('{"a": 1}') == {"a": 1}


# --- resumo_fields -----------------------------------------------------------

def test_resumo_fields_empty_dados_valid_shape():
    r = resumo_fields({}, id_="p1", nome="Ana", criado_em="2026-01-01", grupo="g1")
    assert r["id"] == "p1"
    assert r["nome"] == "Ana"
    assert r["grupo"] == "g1"
    assert r["clusterId"] == "g1"
    assert r["genero"] is None
    assert r["idade"] is None


def test_resumo_fields_prefers_demografia_over_perfil_basico():
    dados = {
        "demografia": {
            "genero": "F",
            "idade": 30,
            "socioeconomico": {"ocupacao": "Designer", "classe_social": "B"},
            "localizacao": {"cidade": "SP"},
        },
        "perfil_basico": {"genero": "M", "profissao": "Outro", "cidade": "RJ"},
    }
    r = resumo_fields(dados, id_="p", nome="X", criado_em="c", grupo=None)
    assert r["genero"] == "F"
    assert r["idade"] == 30
    assert r["ocupacao"] == "Designer"
    assert r["cidade"] == "SP"
    assert r["classe"] == "B"


def test_resumo_fields_fallback_to_perfil_basico():
    dados = {"perfil_basico": {"genero": "M", "profissao": "Dev", "cidade": "RJ"}}
    r = resumo_fields(dados, id_="p", nome="X", criado_em="c", grupo=None)
    assert r["genero"] == "M"
    assert r["profissao"] == "Dev"
    assert r["cidade"] == "RJ"


def test_resumo_fields_reads_identity_core_demographics():
    dados = {
        "identidade_completa": {
            "identity_core": {"demographics": {"genero": "F", "idade": 42}}
        }
    }
    r = resumo_fields(dados, id_="p", nome="X", criado_em="c", grupo=None)
    assert r["genero"] == "F"
    assert r["idade"] == 42


# --- perfil_detalhe ----------------------------------------------------------

def test_perfil_detalhe_empty_returns_valid_shape():
    d = perfil_detalhe({}, id_="p1", nome="Ana", grupo="g1")
    assert d["id"] == "p1"
    assert d["clusterId"] == "g1"
    assert d["nome"] == "Ana"
    assert d["personalidade"]["ocean"] == {
        "openness": 0.5,
        "conscientiousness": 0.5,
        "extraversion": 0.5,
        "agreeableness": 0.5,
        "neuroticism": 0.5,
    }
    assert d["badges"] is None
    assert d["b2b"] is None
    assert d["consumo"] is None
    assert d["comportamento"] is None
    assert d["psicologia"] is None


def test_perfil_detalhe_non_dict_dados_is_defensive():
    d = perfil_detalhe(None, id_="p", nome="", grupo=None)
    assert d["id"] == "p"
    assert d["personalidade"]["ocean"]["openness"] == 0.5


def test_perfil_detalhe_ocean_int_v3_normalized():
    dados = {
        "personalidade": {
            "ocean_big_five": {
                "openness": 8,
                "conscientiousness": 10,
                "extraversion": 5,
                "agreeableness": 2,
                "neuroticism": 6,
            }
        }
    }
    ocean = perfil_detalhe(dados, id_="p", nome="X", grupo=None)["personalidade"]["ocean"]
    assert ocean["openness"] == 0.8
    assert ocean["conscientiousness"] == 1.0
    assert ocean["agreeableness"] == 0.2


def test_perfil_detalhe_badges_from_atributos_comportamentais():
    dados = {
        "atributos_comportamentais": [
            {"id": "a1", "nome": "Hábito", "valor": "Madrugador"},
            {"id": "a2", "nome": "Sem valor"},          # ignorado (sem valor)
            {"valor": "Fitness"},
        ]
    }
    d = perfil_detalhe(dados, id_="p", nome="X", grupo=None)
    assert d["badges"] == ["Madrugador", "Fitness"]


def test_perfil_detalhe_atributos_comportamentais_pairs():
    # Pares {nome, valor} p/ a seção "Dados comportamentais"; itens sem nome OU
    # sem valor são omitidos (Field rótulo:valor precisa dos dois). O `nome`
    # persistido vem com `.title()` ingênuo → normalizado p/ title-case PT-BR
    # (preposições/artigos em minúsculo).
    dados = {
        "atributos_comportamentais": [
            {"id": "a1", "nome": "Frequência De Compra", "valor": "Alta"},
            {"id": "a2", "nome": "Lealdade À Marca", "valor": "compra_frequente"},
            {"id": "a3", "nome": "", "valor": "Ignorado"},  # ignorado (sem nome)
            {"valor": "Fitness"},                            # ignorado (sem nome)
            {"nome": "Sem Valor"},                           # ignorado (sem valor)
        ]
    }
    d = perfil_detalhe(dados, id_="p", nome="X", grupo=None)
    assert d["atributosComportamentais"] == [
        {"nome": "Frequência de Compra", "valor": "Alta"},
        # valor em snake_case → "_" vira espaço + sentence case (só 1ª maiúscula)
        {"nome": "Lealdade à Marca", "valor": "Compra frequente"},
    ]


def test_atributos_comportamentais_frontend_fallback_perfil_basico():
    # Caminho da research: a lista pode chegar aninhada em `perfil_basico`
    # (mesmo lugar que `_agregar_amostra` lê). O helper cai nesse fallback quando
    # o top-level está ausente — garante que a ficha carrega na RespostasView.
    dados = {
        "perfil_basico": {
            "atributos_comportamentais": [
                {"id": "a1", "nome": "Frequência de compra", "valor": "Alta"},
            ]
        }
    }
    assert atributos_comportamentais_frontend(dados) == [
        {"nome": "Frequência de Compra", "valor": "Alta"}
    ]


def test_atributos_comportamentais_frontend_top_level_tem_precedencia():
    # Top-level presente → usado; perfil_basico ignorado (não concatena).
    dados = {
        "atributos_comportamentais": [{"id": "a1", "nome": "Hábito", "valor": "X"}],
        "perfil_basico": {
            "atributos_comportamentais": [{"id": "a2", "nome": "Outro", "valor": "Y"}]
        },
    }
    assert atributos_comportamentais_frontend(dados) == [
        {"nome": "Hábito", "valor": "X"}
    ]


@pytest.mark.parametrize("dados", [{}, None, {"atributos_comportamentais": "nope"}])
def test_atributos_comportamentais_frontend_none_defensivo(dados):
    assert atributos_comportamentais_frontend(dados) is None


def test_titlecase_ptbr_mantem_preposicoes_minusculas():
    from personas_sinteticas_quali.domain.persona_dados import titlecase_ptbr

    # Reproduz o pipeline do gerador: chave snake_case → .title() ingênuo → normaliza.
    assert titlecase_ptbr("frequencia_de_compra".replace("_", " ").title()) == "Frequencia de Compra"
    assert titlecase_ptbr("relacao com a marca") == "Relacao com a Marca"
    assert titlecase_ptbr("De Olho No Preço") == "De Olho no Preço"  # 1ª palavra sempre capitaliza
    assert titlecase_ptbr("") == ""


# --- migração de acentuação (helpers puros) ----------------------------------

def test_strip_diacritics_normaliza_acento_caixa_underscore():
    assert strip_diacritics("Frequência de Compra") == "frequencia de compra"
    assert strip_diacritics("compra_frequente") == "compra frequente"
    assert strip_diacritics("  Média   ") == "media"


def test_mesmo_texto_aceita_so_acento_caixa_underscore():
    # mesma sequência de palavras → aceita (só muda acento/caixa/"_")
    assert mesmo_texto("Frequencia De Compra", "Frequência de compra")
    assert mesmo_texto("compra_frequente", "Compra frequente")
    # palavra trocada/adicionada → rejeita (guarda anti-alucinação)
    assert not mesmo_texto("Frequencia De Compra", "Frequência de Aquisição")
    assert not mesmo_texto("Alta", "Muito Alta")


def test_remapear_comportamentais_aplica_mapa_e_reporta_mudanca():
    atributos = [
        {"id": "a1", "nome": "Frequencia De Compra", "valor": "Alta"},
        {"id": "a2", "nome": "Lealdade A Marca", "valor": "compra_frequente"},
    ]
    mapa = {
        "Frequencia De Compra": "Frequência de compra",
        "compra_frequente": "Compra frequente",
        # "Alta" e "Lealdade A Marca" ausentes do mapa → ficam iguais
    }
    novos, mudou = remapear_comportamentais(atributos, mapa)
    assert mudou is True
    assert novos[0]["nome"] == "Frequência de compra"
    assert novos[0]["valor"] == "Alta"                      # sem match → intacto
    assert novos[1]["nome"] == "Lealdade A Marca"           # sem match → intacto
    assert novos[1]["valor"] == "Compra frequente"
    # pureza: não muta a entrada
    assert atributos[0]["nome"] == "Frequencia De Compra"


def test_remapear_comportamentais_sem_mudanca_e_defensivo():
    atributos = [{"id": "a1", "nome": "Já Certo", "valor": "Alta"}]
    novos, mudou = remapear_comportamentais(atributos, {"Já Certo": "Já Certo"})
    assert mudou is False                                    # mapa idêntico → sem mudança
    assert novos == atributos
    # entrada não-lista → devolve como veio
    assert remapear_comportamentais(None, {}) == (None, False)


def test_perfil_detalhe_atributos_comportamentais_none_when_empty():
    d = perfil_detalhe({}, id_="p", nome="X", grupo=None)
    assert d["atributosComportamentais"] is None


def test_perfil_detalhe_b2b_included_only_when_tipo_b2b_and_has_field():
    dados = {
        "tipo_publico": "B2B",
        "demografia": {"processo_decisao": "colegiado"},
    }
    d = perfil_detalhe(dados, id_="p", nome="X", grupo=None)
    assert d["b2b"] is not None
    assert d["b2b"]["processoDecisao"] == "colegiado"

    # B2B declarado mas sem nenhum campo → None
    d2 = perfil_detalhe({"tipo_publico": "B2B"}, id_="p", nome="X", grupo=None)
    assert d2["b2b"] is None


def test_perfil_detalhe_timeline_camelcase_and_vuln_list_to_str():
    dados = {
        "narrativa": {
            "timeline": [{"ano": 2010, "evento_tipo": "mudança", "descricao": "x", "impacto_emocional": "alto"}],
        },
        "resumo_persona": {"vulnerabilidades_medos": ["medo1", "medo2"], "tensao_central": "t"},
    }
    d = perfil_detalhe(dados, id_="p", nome="X", grupo=None)
    assert d["narrativa"]["timeline"][0] == {
        "ano": 2010,
        "eventoTipo": "mudança",
        "descricao": "x",
        "impacto": "alto",
    }
    assert d["psicologia"]["vulnerabilidadesMedos"] == "medo1; medo2"


def test_perfil_detalhe_conhecimento_topics_to_strings():
    dados = {"conhecimento": {"expert_topics": [{"topico": "IA"}, {"topico": "UX"}]}}
    d = perfil_detalhe(dados, id_="p", nome="X", grupo=None)
    assert d["conhecimento"]["expertTopics"] == ["IA", "UX"]


# --- atributos demográficos/firmográficos customizados -----------------------

def test_perfil_detalhe_atributos_demograficos_custom():
    dados = {
        "atributos_demograficos": [
            {"id": "estado-civil", "nome": "Estado civil personalizado", "valor": "Casado"},
        ]
    }
    d = perfil_detalhe(dados, id_="p", nome="X", grupo=None)
    assert d["atributosDemograficos"] == [
        {"nome": "Estado Civil Personalizado", "valor": "Casado"}
    ]


def test_perfil_detalhe_atributos_firmograficos_custom():
    dados = {
        "atributos_firmograficos": [
            {"id": "faturamento-anual", "nome": "Faturamento anual", "valor": "R$ 10-50M"},
        ]
    }
    d = perfil_detalhe(dados, id_="p", nome="X", grupo=None)
    assert d["atributosFirmograficos"] == [
        {"nome": "Faturamento Anual", "valor": "R$ 10-50M"}  # valor preservado (sem capitalize)
    ]


def test_atributos_demograficos_frontend_filtra_vazios():
    dados = {
        "atributos_demograficos": [
            {"id": "a", "nome": "", "valor": "Casado"},          # sem nome
            {"id": "b", "nome": "Hobby", "valor": ""},           # sem valor
            {"id": "c", "nome": "Hobby favorito", "valor": "Corrida"},
        ]
    }
    assert atributos_demograficos_frontend(dados) == [
        {"nome": "Hobby Favorito", "valor": "Corrida"}
    ]


def test_atributos_firmograficos_frontend_filtra_vazios():
    dados = {
        "atributos_firmograficos": [
            {"id": "a", "nome": "", "valor": "X"},               # sem nome
            {"id": "b", "nome": "Setor", "valor": ""},           # sem valor
            {"id": "c", "nome": "Setor de atuação", "valor": "Varejo"},
        ]
    }
    assert atributos_firmograficos_frontend(dados) == [
        {"nome": "Setor de Atuação", "valor": "Varejo"}
    ]


def test_atributos_demograficos_frontend_dedupe_campo_fixo():
    # Item customizado com nome batendo num campo demográfico fixo → omitido.
    dados = {
        "atributos_demograficos": [
            {"id": "ec", "nome": "Estado Civil", "valor": "Casado"},   # dedupe
            {"id": "hb", "nome": "Hobby favorito", "valor": "Corrida"},
        ]
    }
    assert atributos_demograficos_frontend(dados) == [
        {"nome": "Hobby Favorito", "valor": "Corrida"}
    ]


def test_atributos_firmograficos_frontend_dedupe_campo_fixo():
    # Item customizado batendo num campo B2B fixo → omitido.
    dados = {
        "atributos_firmograficos": [
            {"id": "pd", "nome": "Processo de decisão", "valor": "Colegiado"},  # dedupe
            {"id": "st", "nome": "Setor de atuação", "valor": "Varejo"},
        ]
    }
    assert atributos_firmograficos_frontend(dados) == [
        {"nome": "Setor de Atuação", "valor": "Varejo"}
    ]


@pytest.mark.parametrize("dados", [{}, None, {"atributos_demograficos": "nope"}])
def test_atributos_demograficos_frontend_none_defensivo(dados):
    assert atributos_demograficos_frontend(dados) is None


@pytest.mark.parametrize("dados", [{}, None, {"atributos_firmograficos": "nope"}])
def test_atributos_firmograficos_frontend_none_defensivo(dados):
    assert atributos_firmograficos_frontend(dados) is None


def test_perfil_detalhe_atributos_demo_firmo_absent_are_none():
    d = perfil_detalhe({}, id_="p", nome="X", grupo=None)
    assert d["atributosDemograficos"] is None
    assert d["atributosFirmograficos"] is None


def test_perfil_detalhe_b2b_gate_case_insensitive():
    # tipo_publico minúsculo "b2b" ainda ativa o bloco B2B (gate case-insensitive).
    dados = {
        "tipo_publico": "b2b",
        "demografia": {"processo_decisao": "colegiado"},
    }
    d = perfil_detalhe(dados, id_="p", nome="X", grupo=None)
    assert d["b2b"] is not None
    assert d["b2b"]["processoDecisao"] == "colegiado"

    # Caminho "B2B" maiúsculo continua funcionando.
    d2 = perfil_detalhe(
        {"tipo_publico": "B2B", "demografia": {"processo_decisao": "colegiado"}},
        id_="p", nome="X", grupo=None,
    )
    assert d2["b2b"] is not None


# --- sem_nul -----------------------------------------------------------------
#
# Contexto: o incidente de 19/08/2026 perdeu uma persona com
# `CharacterNotInRepertoireError: invalid byte sequence for encoding "UTF8": 0x00`.
# O NUL entra pelo escape JSON \u0000, que json.loads decodifica em NUL real.

def test_sem_nul_decodificacao_do_escape_json_produz_nul_real():
    """A premissa do helper: é ASSIM que o byte chega, não como NUL cru."""
    assert json.loads(r'{"a": "x\u0000y"}')["a"] == f"x{NUL}y"
    with pytest.raises(json.JSONDecodeError):
        json.loads(f'{{"a": "x{NUL}y"}}')


@pytest.mark.parametrize(
    "entrada,esperado",
    [
        (f"{NUL}inicio", "inicio"),
        (f"mei{NUL}o", "meio"),
        (f"fim{NUL}", "fim"),
        (f"{NUL}{NUL}varios{NUL}{NUL}", "varios"),
        (NUL, ""),
        ("", ""),
    ],
)
def test_sem_nul_remove_de_string(entrada, esperado):
    assert sem_nul(entrada) == esperado


def test_sem_nul_preserva_todo_o_resto_byte_a_byte():
    """RF-03: só \x00 sai. Acento, emoji, controle legítimo e ç continuam."""
    controle = "ação 😀\n\t\r ç — ok \x01\x1f"
    assert sem_nul(controle).encode("utf-8") == controle.encode("utf-8")


def test_sem_nul_sem_ocorrencia_devolve_o_mesmo_objeto():
    """Guarda barata (RNF-03): sem NUL não há cópia."""
    original = "texto limpo"
    assert sem_nul(original) is original


def test_sem_nul_recursivo_em_dict_inclusive_nas_chaves():
    sujo = {f"cha{NUL}ve": {"lista": [f"a{NUL}", 1, None], "ok": "intacto"}}
    assert sem_nul(sujo) == {"chave": {"lista": ["a", 1, None], "ok": "intacto"}}


@pytest.mark.parametrize("container", [list, tuple])
def test_sem_nul_preserva_o_tipo_do_container(container):
    saida = sem_nul(container([f"a{NUL}", f"b{NUL}"]))
    assert type(saida) is container
    assert list(saida) == ["a", "b"]


@pytest.mark.parametrize("valor", [None, 0, 1, -3, 3.14, True, False])
def test_sem_nul_devolve_escalares_por_identidade(valor):
    assert sem_nul(valor) is valor


def test_sem_nul_nao_levanta_para_tipo_arbitrario():
    class Qualquer:
        pass

    obj = Qualquer()
    assert sem_nul(obj) is obj


def test_sem_nul_replica_a_linha_do_incidente():
    """prompt_simulacao é a coluna MediumText que carregou o byte cru."""
    dados = json.loads(r'{"prompt_simulacao": "Voce e Mariana.\u0000 Responda."}')
    assert NUL in dados["prompt_simulacao"]
    assert NUL not in sem_nul(dados)["prompt_simulacao"]


# --- tem_nul -----------------------------------------------------------------

@pytest.mark.parametrize(
    "valor,esperado",
    [
        (f"a{NUL}b", True),
        ("limpo", False),
        ("", False),
        ({"k": {"n": [1, f"x{NUL}"]}}, True),
        ({"k": {"n": [1, "x"]}}, False),
        ({f"cha{NUL}ve": "v"}, True),
        ([("a", f"b{NUL}")], True),
        ([("a", "b")], False),
        (None, False),
        (42, False),
        (True, False),
    ],
)
def test_tem_nul(valor, esperado):
    assert tem_nul(valor) is esperado


def test_tem_nul_e_sem_nul_concordam():
    """Contrato entre os dois: tem_nul é exatamente a pergunta que sem_nul responde."""
    for valor in [f"a{NUL}", "a", {"k": [f"{NUL}"]}, {"k": ["x"]}, (1, None)]:
        assert tem_nul(valor) == (sem_nul(valor) != valor)
