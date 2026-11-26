"""O prompt de simulação lê o que o schema v3 grava.

Os goldens de `test_prompt_simulacao_caracterizacao` usam a grafia anterior à v3.
Aqui a identidade tem as chaves que `RespostaTimelineV3`, `AnaliseConhecimentoV3` e
`ItemIgnoranciaV3` produzem hoje, para que um campo gerado e nunca lido não passe
despercebido: o episódio marcante ficou fora do prompt de toda persona v3 porque o
bloco procurava `o_que_aconteceu`.
"""

from types import SimpleNamespace

import pytest

from personas_sinteticas_quali.application.geracao.camada_psicografica import (
    CamadaPsicografica,
)

PERFIL = {
    "nome_completo": "Joana Prado",
    "idade": 41,
    "genero": "Feminino",
    "profissao": "Técnica de enfermagem",
    "cidade": "Recife",
    "estado": "PE",
}

IDENTIDADE_V3 = {
    "narrative_bio": {
        "timeline": [
            {
                "ano": 2009,
                "evento_tipo": "Life-Changing",
                "descricao": "Perdeu o emprego no Hospital da Restauração",
                "impacto_emotional": "Medo de ficar sem renda de novo",
                "axioma_formado": "Dinheiro guardado é paz",
            }
        ],
        "status_atual": "Plantonista em dois hospitais",
        "relacionamentos_importantes": [],
        "contexto_cultural": {
            "geracao": "Millennial",
            "referencias": ["Chico Science"],
            "slang_origem": "arretado",
        },
        "arco_na_categoria": [
            {"fase": "passado", "descricao": "Pagava tudo em dinheiro", "gatilho": "Assalto em 2012"},
        ],
        "episodio_marcante_categoria": {
            "descricao": "O cartão foi recusado na farmácia Pague Menos",
            "resultado": "Voltou para casa sem o remédio da mãe",
            "registro_emocional": "negativo",
            "impacto_no_comportamento": "Sempre leva dinheiro vivo de reserva",
        },
    },
    "knowledge_domain": {
        "expert_topics": [
            {"topico": "Escala de plantão", "justificativa": "Organiza a da equipe há seis anos"},
        ],
    },
}

ENRIQUECIMENTO = {
    "mapa_ignorancia": {
        "dominios_de_ignorancia": [
            {"topico": "Cashback", "tipo_ignorancia": "distorcida", "como_reage": "Diz que é golpe"},
        ],
    },
}


@pytest.fixture
def prompt():
    camada = CamadaPsicografica(llm=SimpleNamespace(model="dummy"))
    return camada.gerar_prompt_simulacao(PERFIL, ENRIQUECIMENTO, identidade=IDENTIDADE_V3)


def test_episodio_marcante_v3_entra_no_prompt(prompt):
    assert "O cartão foi recusado na farmácia Pague Menos" in prompt
    assert "Voltou para casa sem o remédio da mãe" in prompt
    assert "Sempre leva dinheiro vivo de reserva" in prompt


def test_timeline_leva_impacto_e_axioma(prompt):
    assert "Medo de ficar sem renda de novo" in prompt
    assert "Dinheiro guardado é paz" in prompt


def test_arco_leva_o_gatilho(prompt):
    assert "Assalto em 2012" in prompt


def test_expressao_regional_entra(prompt):
    assert "arretado" in prompt


def test_dominio_leva_a_justificativa(prompt):
    assert "Organiza a da equipe há seis anos" in prompt


def test_ignorancia_distorcida_diz_que_sabe_errado(prompt):
    assert "Cashback (acha que sabe, mas sabe errado) → Diz que é golpe" in prompt


def test_episodio_na_grafia_antiga_continua_lido():
    """Persona gravada antes da v3 ainda tem `o_que_aconteceu`."""
    identidade = {
        "narrative_bio": {
            "status_atual": "x",
            "episodio_marcante_categoria": {
                "o_que_aconteceu": "Brigou com o gerente do banco",
                "impacto_no_comportamento": "Trocou de banco",
            },
        }
    }
    camada = CamadaPsicografica(llm=SimpleNamespace(model="dummy"))
    prompt = camada.gerar_prompt_simulacao(PERFIL, {}, identidade=identidade)
    assert "Brigou com o gerente do banco → Trocou de banco" in prompt

