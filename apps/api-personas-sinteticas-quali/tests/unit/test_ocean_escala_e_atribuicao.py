"""OCEAN: escala pela forma do número (OC-01/02) e atribuição pelo modelo (OC-05..08).

Spec: .specs/features/api-personas-ocean-escala-e-atribuicao/spec.md
"""

import asyncio

import pytest

from personas_sinteticas_quali.application.geracao import camada_psicografica as cp
from personas_sinteticas_quali.application.geracao.schemas_v3 import PersonalidadeEAxiomasV3

_SORTEIO = {"openness": 2, "conscientiousness": 9, "extraversion": 1, "agreeableness": 10, "neuroticism": 8}

_RESPOSTA = {
    "personalidade": {
        "ocean_big_five": {"openness": 4, "conscientiousness": 9, "extraversion": 3,
                           "agreeableness": 6, "neuroticism": 5},
        "estilo_comunicacao": {"tom_base": "seco", "faixa_formalidade": [3, 6], "qualia": ["direto"]},
        "tomada_decisao": {"tolerancia_risco": "Baixa", "nivel_paciencia": "Alta",
                           "estilo": "Maximizador", "racionalidade": "Racional"},
        "valores_schwartz": ["Segurança"],
        "analise_sintese": 'Conscienciosidade (9/10): "confere tudo na calculadora" — planeja.',
    },
    "axiomas": {
        "valores_centrais": ["a"], "anti_valores": ["b"], "declaracao_visao_mundo": "c",
        "principios_eticos": ["d"], "prioridades_vida": ["e"], "dimensao_intima_e_cultural": "f",
        "dimensao_politica": "g", "estilo_de_vida": "h",
    },
}


class _LLM:
    model = "fake"

    def __init__(self, falha=False):
        self.falha = falha
        self.chamadas = []

    async def structured(self, messages, response_model, **kw):
        self.chamadas.append(messages)
        if self.falha:
            raise RuntimeError("LLM fora")
        return response_model.model_validate(_RESPOSTA)


def _perfil():
    return {"nome": "Eduardo", "idade": 52,
            "narrativa": {"status_atual": "Eduardo confere tudo na calculadora."}}


def test_modelo_atribui_ocean_e_grava_origem():
    llm = _LLM()
    saida = asyncio.run(cp.CamadaPsicografica(llm).gerar_personalidade_e_axiomas(_perfil(), _SORTEIO))

    pers = saida["personalidade"]
    assert pers["ocean_big_five"]["conscientiousness"] == 9
    assert pers["ocean_big_five"]["extraversion"] == 3  # do modelo, não o 1 do sorteio
    assert pers["ocean_origem"] == "atribuido_llm_v1"
    assert len(llm.chamadas) == 1  # OC-08: mesma quantidade de chamadas


def test_prompt_nao_leva_sorteio_e_pede_trecho_por_traco():
    llm = _LLM()
    asyncio.run(cp.CamadaPsicografica(llm).gerar_personalidade_e_axiomas(_perfil(), _SORTEIO))

    prompt = "\n".join(m["content"] for m in llm.chamadas[0])
    assert "fatos imutáveis" not in prompt
    assert "Copie os valores" not in prompt
    assert '"agreeableness": 10' not in prompt
    assert "Você ATRIBUI cada traço" in prompt
    assert "confere tudo na calculadora" in prompt  # a narrativa vai no prompt
    for traco in ("Abertura", "Conscienciosidade", "Extroversão", "Amabilidade", "Neuroticismo"):
        assert f'{traco} (n/10): "trecho' in prompt


def test_fallback_mantem_sorteio_e_marca_origem():
    saida = asyncio.run(
        cp.CamadaPsicografica(_LLM(falha=True)).gerar_personalidade_e_axiomas(_perfil(), _SORTEIO)
    )
    assert saida["personalidade"]["ocean_big_five"] == _SORTEIO
    assert saida["personalidade"]["ocean_origem"] == "sorteio"


def test_schema_tem_a_mesma_estrutura():
    """OC-08: só o texto de descrição mudou; campos iguais."""
    campos = PersonalidadeEAxiomasV3.model_fields["personalidade"].annotation.model_fields
    assert set(campos) == {"ocean_big_five", "estilo_comunicacao", "tomada_decisao",
                           "valores_schwartz", "analise_sintese"}


@pytest.mark.parametrize(
    "valor,nivel",
    [(1, "baixo"), ("1", "baixo"), (4, "baixo"), (5, "médio"), (7, "alto"), (10, "alto"),
     (1.0, "alto"), (0.3, "baixo"), (0.5, "médio"), (None, None)],
)
def test_nivel_ocean_pela_forma_do_numero(valor, nivel):
    assert cp._nivel_ocean(valor) == nivel


def test_descricao_ocean_mostra_1_de_10_como_baixo():
    texto = cp._descricao_ocean({"openness": 1, "conscientiousness": 1.0})
    assert "Abertura a experiências: baixo (1/10)" in texto
    assert "Conscienciosidade: alto (1.00)" in texto
