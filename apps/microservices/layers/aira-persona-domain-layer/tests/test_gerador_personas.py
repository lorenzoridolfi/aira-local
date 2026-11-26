"""
Testes de `gerador_personas.gerar_perfis_basicos` — Etapa 2 (perfis
demográficos) portada de
`apps/api-personas-sinteticas-quali/gerador_personas.py::_gerar_perfis_basicos`.

`camada` (`CamadaPsicografica`) é sempre um `MagicMock` — não depende do
`camada_psicografica.py` real do layer (que só traz o motor de LLM, ver
`camada_psicografica.py` deste layer) nem de rede.
"""
from unittest.mock import MagicMock

import pytest

from gerador_personas import (
    AtributoPersonaV3,
    B2BPersonaV3,
    DemografiaIndividualV3,
    ListaPersonasV3,
    NarrativaV3,
    PersonaCountError,
    PersonaIndividualV3,
    _inferir_tipo_publico,
    _validar_e_corrigir_perfis,
    gerar_perfis_basicos,
)


def _persona_v3(nome="Ana Silva", genero="Feminino", idade=30, classe_social="B1") -> PersonaIndividualV3:
    return PersonaIndividualV3(
        demografia=DemografiaIndividualV3(
            nome_completo=nome,
            idade=idade,
            genero=genero,
            cidade="São Paulo",
            estado="SP",
            bairro="Pinheiros",
            profissao="Analista",
            cargo="",
            escolaridade="Superior Completo",
            classe_social=classe_social,
            renda_familiar="R$ 8.000",
            estado_civil="Solteiro",
            tem_filhos=False,
            numero_filhos=0,
        ),
        atributos_comportamentais=[AtributoPersonaV3(chave="frequencia_uso", valor="Diário")],
        narrativa=NarrativaV3(
            frase_axioma="Busco eficiência em tudo que faço.",
            descricao="Profissional dedicada, gosta de tecnologia.",
            ganhos=["produtividade"],
            dores=["falta de tempo"],
            necessidades=["praticidade"],
        ),
        b2b=B2BPersonaV3(
            caracteristicas_empresa="N/A",
            responsabilidades_profissionais="N/A",
            processo_decisao="N/A",
            exposicao_risco="N/A",
            ambicao_evolucao="N/A",
        ),
    )


def _lista(qtd: int) -> ListaPersonasV3:
    return ListaPersonasV3(personas=[_persona_v3(nome=f"Persona {i}") for i in range(qtd)])


def _atributos_b2c():
    return {
        "tipo_publico": "B2C",
        "nome_grupo": "Grupo Teste",
        "resumo_grupo": "Resumo",
        "categorias": [
            {
                "id": "demograficos",
                "nome": "Demográficos",
                "atributos": [
                    {"id": "genero", "nome": "Gênero", "tags": ["Feminino", "Masculino"]},
                ],
            }
        ],
    }


# ──────────────────────────────────────────────────────────────────────
# Cenário 1: sem top-up (LLM devolve exatamente a quantidade solicitada)
# ──────────────────────────────────────────────────────────────────────
def test_perfis_basicos_sem_topup_retorna_quantidade_exata():
    camada = MagicMock()
    camada._llm_structured.return_value = _lista(3)

    perfis = gerar_perfis_basicos(3, _atributos_b2c(), "Contexto do produto", camada=camada)

    assert len(perfis) == 3
    camada._llm_structured.assert_called_once()
    assert perfis[0]["nome_completo"] == "Persona 0"
    assert perfis[0]["frase_axioma"] == "Busco eficiência em tudo que faço."
    assert perfis[0]["contexto_produto_servico"] == "Contexto do produto"
    assert perfis[0]["atributos_definidos"]["nome_grupo"] == "Grupo Teste"
    assert perfis[0]["atributos_comportamentais"] == [
        {"id": "frequencia_uso", "nome": "Frequencia Uso", "valor": "Diário"}
    ]


# ──────────────────────────────────────────────────────────────────────
# Cenário 2: com top-up (1ª chamada devolve menos que o pedido; 2ª completa)
# ──────────────────────────────────────────────────────────────────────
def test_perfis_basicos_com_topup_completa_quantidade():
    camada = MagicMock()
    camada._llm_structured.side_effect = [_lista(3), _lista(2)]

    perfis = gerar_perfis_basicos(5, _atributos_b2c(), None, camada=camada)

    assert len(perfis) == 5
    assert camada._llm_structured.call_count == 2


# ──────────────────────────────────────────────────────────────────────
# Cenário 3: excesso é truncado para a quantidade solicitada
# ──────────────────────────────────────────────────────────────────────
def test_perfis_basicos_trunca_excesso():
    camada = MagicMock()
    camada._llm_structured.return_value = _lista(4)

    perfis = gerar_perfis_basicos(2, _atributos_b2c(), None, camada=camada)

    assert len(perfis) == 2
    camada._llm_structured.assert_called_once()


# ──────────────────────────────────────────────────────────────────────
# Cenário 4: PersonaCountError após esgotar as tentativas de top-up
# ──────────────────────────────────────────────────────────────────────
def test_perfis_basicos_persona_count_error_apos_esgotar_tentativas():
    camada = MagicMock()
    # Sempre devolve 1 persona, não importa quantas foram pedidas — nunca
    # atinge a quantidade solicitada mesmo após as 3 tentativas de top-up.
    camada._llm_structured.return_value = _lista(1)

    with pytest.raises(PersonaCountError):
        gerar_perfis_basicos(5, _atributos_b2c(), None, camada=camada)

    # 1 chamada inicial + 3 tentativas de top-up = 4
    assert camada._llm_structured.call_count == 4


# ──────────────────────────────────────────────────────────────────────
# Dependências diretas: _inferir_tipo_publico / _validar_e_corrigir_perfis
# ──────────────────────────────────────────────────────────────────────
def test_inferir_tipo_publico_b2b_por_estrutura_demografica():
    atributos = {
        "categorias": [
            {
                "id": "demograficos",
                "atributos": [{"id": "setor_atividade", "tags": ["Varejo"]}],
            }
        ]
    }
    assert _inferir_tipo_publico(atributos) == "B2B"


def test_inferir_tipo_publico_b2c_default():
    assert _inferir_tipo_publico({"categorias": []}) == "B2C"
    assert _inferir_tipo_publico(None) == "B2C"


def test_validar_e_corrigir_perfis_corrige_genero_fora_dos_atributos():
    atributos = _atributos_b2c()  # só aceita Feminino/Masculino
    perfis = [{"nome_completo": "P1", "genero": "Não-binário"}]

    corrigidos = _validar_e_corrigir_perfis(perfis, atributos)

    assert corrigidos[0]["genero"] in ("Feminino", "Masculino")


# ──────────────────────────────────────────────────────────────────────
# Briefing na geração (BG-02..05). A paridade do prompt com a API fica em
# apps/api-personas-sinteticas-quali/tests/unit/test_briefing_na_geracao.py.
# ──────────────────────────────────────────────────────────────────────
def test_perfis_basicos_leva_briefing_ao_prompt_e_carimba():
    camada = MagicMock()
    camada._llm_structured.return_value = _lista(2)

    perfis = gerar_perfis_basicos(
        2, _atributos_b2c(), "Contexto", camada=camada,
        perfil_grupo="Briefing do grupo", resumo_grupo="Resumo da Fase 1", nome_grupo="G",
    )

    user = camada._llm_structured.call_args.kwargs["messages"][1]["content"]
    assert "**PERFIL DAS PERSONAS (briefing do grupo):**\nBriefing do grupo" in user
    assert "**RESUMO DO GRUPO:**\nResumo da Fase 1" in user
    assert "**CONTEXTO DO PRODUTO/SERVIÇO:**\nContexto" in user
    for p in perfis:
        assert p["perfil_grupo"] == "Briefing do grupo"
        assert p["resumo_grupo"] == "Resumo da Fase 1"
        assert p["nome_grupo"] == "G"
        assert p["contexto_produto_servico"] == "Contexto"


def test_perfis_basicos_sem_contexto_nao_manda_usar_o_contexto():
    camada = MagicMock()
    camada._llm_structured.return_value = _lista(1)

    perfis = gerar_perfis_basicos(1, _atributos_b2c(), None, camada=camada)

    user = camada._llm_structured.call_args.kwargs["messages"][1]["content"]
    assert "Utilize o Contexto do Produto/Serviço" not in user
    assert "PERFIL DAS PERSONAS" not in user
    assert "perfil_grupo" not in perfis[0]


def test_validar_e_corrigir_aplica_a_cota_sem_a_porcentagem():
    atributos = {"categorias": [{"id": "demograficos", "atributos": [
        {"id": "faixa_etaria", "nome": "Idade",
         "tags": ["60 a 69 anos (56%)", "70 a 79 anos (31%)", "80 anos ou mais (13%)"]},
        {"id": "genero", "nome": "Gênero", "tags": ["Feminino (60%)", "Masculino (40%)"]},
    ]}]}
    perfis = [{"nome_completo": f"P{i}", "idade": 30, "genero": "X"} for i in range(3)]

    _validar_e_corrigir_perfis(perfis, atributos)

    assert [p["idade"] for p in perfis] == [60, 60, 70]
    assert [p["genero"] for p in perfis] == ["Feminino", "Feminino", "Masculino"]


def test_retry_apos_falha_devolve_os_perfis():
    """O retry descartava o resultado (sem `return`) e estourava UnboundLocalError."""
    camada = MagicMock()
    camada._llm_structured.side_effect = [RuntimeError("LLM fora"), _lista(2)]

    perfis = gerar_perfis_basicos(2, _atributos_b2c(), None, camada=camada)

    assert len(perfis) == 2
