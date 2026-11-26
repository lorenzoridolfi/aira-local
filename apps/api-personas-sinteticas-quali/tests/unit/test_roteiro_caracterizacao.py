"""Caracterização de `parse_roteiro` e `montar_prompt_persona`.

Congela a saída COMPLETA das duas funções antes da refatoração que reduz a
complexidade cognitiva (`python:S3776`). Os testes de `test_roteiro.py` verificam
propriedades (contém tal trecho, tem tal tamanho); aqui a comparação é da string
inteira, byte a byte — é o que distingue "refatorei" de "reescrevi".

⚠️ Se um destes falhar depois de uma refatoração, o código mudou de comportamento.
Regravar o golden apaga a única prova que a refatoração tem.

Os goldens vivem em `tests/unit/goldens/` e são gerados por
`_regravar_goldens()` — que existe para a PRIMEIRA gravação e para quando uma
mudança de comportamento for deliberada e revisada, nunca para "consertar" um
teste vermelho.
"""

from pathlib import Path

import pytest

from personas_sinteticas_quali.application.roteiro import (
    montar_prompt_persona,
    parse_roteiro,
)

GOLDENS = Path(__file__).parent / "goldens"


def _golden(nome: str, atual: str) -> None:
    caminho = GOLDENS / f"{nome}.txt"
    if not caminho.exists():  # pragma: no cover - só na primeira gravação
        GOLDENS.mkdir(exist_ok=True)
        caminho.write_text(atual, encoding="utf-8")
        pytest.fail(f"golden {nome} criado — revise e rode de novo")
    assert atual == caminho.read_text(encoding="utf-8")


# --- parse_roteiro -----------------------------------------------------------

ROTEIRO_MARKDOWN = """# Abertura
1. Como você começou?
2) O que te motivou?

## Uso do produto
Com que frequência você usa?
Linha que não é pergunta
3. Você recomendaria?

BLOCO: Encerramento
Alguma coisa a acrescentar?
"""

ROTEIRO_SEM_BLOCO = """Você usa o produto?
Com que frequência?
"""

ROTEIRO_TEMA_E_ACENTO = """TEMA: Percepção de marca
O que vem à cabeça?

TEMA：Preço
Acha caro?
"""


@pytest.mark.parametrize(
    "nome,texto",
    [
        ("parse_markdown", ROTEIRO_MARKDOWN),
        ("parse_sem_bloco", ROTEIRO_SEM_BLOCO),
        ("parse_tema_acento", ROTEIRO_TEMA_E_ACENTO),
        ("parse_vazio", ""),
        ("parse_so_espacos", "   \n\n   \n"),
        # Título de bloco que só tem espaço: o regex casa, mas `.strip()` esvazia.
        # O bloco corrente vira "" — comportamento sutil, e o tipo de coisa que uma
        # refatoração troca por engano ao usar "se o título for falsy, ignore".
        ("parse_bloco_titulo_vazio", "#  \nÉ bom?\n"),
        ("parse_numerada_sem_interrogacao", "1. Fale sobre seu dia\n2) Conte uma rotina\n"),
    ],
)
def test_parse_roteiro_caracterizacao(nome, texto):
    _golden(nome, repr(parse_roteiro(texto)))


# --- montar_prompt_persona ---------------------------------------------------

PERGUNTAS = [
    {"bloco": "Abertura", "pergunta": "Como você começou?"},
    {"bloco": "Uso", "pergunta": "Com que frequência usa?"},
]

PERSONA_CALIBRADA = {
    "prompt_simulacao": "Você é Marina, 34 anos. " + "Contexto calibrado. " * 10,
}

PERSONA_COMPLETA = {
    "demografia": {
        "genero": "Feminino",
        "idade": 34,
        "localizacao": {"cidade": "Curitiba", "bairro": "Batel", "estado": "PR"},
        "socioeconomico": {
            "ocupacao": "Analista",
            "cargo": "Pleno",
            "nivel_educacional": "Superior",
            "renda_familiar": "R$ 8.000",
            "classe_social": "B2",
        },
        "contexto_familiar": {"estado_civil": "Casada", "tem_filhos": True, "numero_filhos": 2},
    },
    "narrativa": {
        "timeline": [
            {"ano": 2015, "descricao": "Formou-se", "evento_tipo": "Educational"},
            {"ano": 2020, "descricao": "Mudou de cidade", "evento_tipo": "Personal"},
        ],
        "eventos_chave": ["Primeiro emprego", "Casamento"],
        "status_atual": "Estável, buscando crescimento",
        "contexto_cultural": {"geracao": "Millennial", "referencias": ["Friends", "Legião"]},
    },
    "personalidade": {
        "ocean_big_five": {
            "openness": 0.7,
            "conscientiousness": 0.8,
            "extraversion": 0.4,
            "agreeableness": 0.6,
            "neuroticism": 0.3,
        },
        "estilo_comunicacao": {"tom_base": "direto"},
        "tomada_decisao": {"estilo": "Analítico", "tolerancia_risco": "Média", "racionalidade": "Alta"},
        "valores_schwartz": ["Segurança", "Realização"],
    },
    "axiomas": {
        "valores_centrais": ["Honestidade"],
        "anti_valores": ["Desperdício"],
        "declaracao_visao_mundo": "Trabalho duro compensa",
        "prioridades_vida": ["Família", "Carreira"],
    },
    "conhecimento": {
        "expert_topics": ["Excel"],
        "ignorant_topics": ["Criptomoedas"],
    },
    "descricao_contextual": "Sempre carrega um caderno de anotações",
}

PERSONA_VIA_IDENTITY_CORE = {
    "identidade_completa": {
        "identity_core": {
            "demographics": {"genero": "Masculino", "idade": 51},
            "narrative_bio": {"status_atual": "Aposentado"},
            "psychometrics": {"estilo_comunicacao": {"tom_base": "pausado"}},
            "axioms": {"declaracao_visao_mundo": "Devagar se vai longe"},
            "knowledge_domain": {"expert_topics": ["Marcenaria"]},
        }
    },
    "perfil_basico": {"descricao": "Fala pouco, observa muito"},
}


@pytest.mark.parametrize(
    "nome,persona,perguntas",
    [
        ("prompt_calibrado", PERSONA_CALIBRADA, PERGUNTAS),
        ("prompt_completo", PERSONA_COMPLETA, PERGUNTAS),
        ("prompt_identity_core", PERSONA_VIA_IDENTITY_CORE, PERGUNTAS),
        ("prompt_minimo", {}, PERGUNTAS),
        ("prompt_sem_perguntas", PERSONA_COMPLETA, []),
        # `prompt_simulacao` curto demais (<=100 chars) NÃO ativa o caminho calibrado.
        ("prompt_simulacao_curto", {"prompt_simulacao": "curto"}, PERGUNTAS),
        # Listas vazias e None: exercitam os dois ramos de fmt_list/fmt_timeline.
        (
            "prompt_listas_vazias",
            {
                "narrativa": {"timeline": [], "eventos_chave": None},
                "personalidade": {"valores_schwartz": []},
                "axiomas": {"valores_centrais": None},
                "conhecimento": {"expert_topics": []},
            },
            PERGUNTAS,
        ),
        # Timeline com mais de 6 eventos: prova o corte em [:6].
        (
            "prompt_timeline_longa",
            {
                "narrativa": {
                    "timeline": [
                        {"ano": 2000 + i, "descricao": f"Evento {i}", "evento_tipo": "Personal"}
                        for i in range(9)
                    ]
                }
            },
            PERGUNTAS,
        ),
        # Timeline com itens que não são dict: cai no `linhas` vazio.
        ("prompt_timeline_invalida", {"narrativa": {"timeline": ["texto solto"]}}, PERGUNTAS),
    ],
)
def test_montar_prompt_persona_caracterizacao(nome, persona, perguntas):
    _golden(nome, montar_prompt_persona(persona, perguntas))
