"""Caracterização de `gerar_prompt_simulacao` e `enriquecer_persona`.

`gerar_prompt_simulacao` tem 484 linhas e complexidade cognitiva 279 — a maior do
serviço, quase vinte vezes o limite. Ela monta o system prompt que FAZ a persona
falar: cada bloco condicional acrescenta um pedaço (axiomas, âncoras, mapa de
ignorância, hierarquia de mídia…). Um bloco que suma na refatoração não quebra
nada — a persona só passa a responder diferente, e ninguém percebe.

Por isso a comparação é da STRING INTEIRA, em cenários que ligam e desligam cada
bloco: B2C e B2B completos, perfil mínimo, `identidade`/`resumo_persona` ausentes,
listas vazias.

`enriquecer_persona` usa `random`; a semente é fixada para tornar a saída
determinística — sem isso o golden seria ruído.

⚠️ Se um destes falhar depois de uma refatoração, o prompt mudou. Regravar o
golden apaga a prova e a persona muda de voz em silêncio.
"""

import json
import random
from pathlib import Path
from types import SimpleNamespace

import pytest

from personas_sinteticas_quali.application.geracao.camada_psicografica import (
    CamadaPsicografica,
)

GOLDENS = Path(__file__).parent / "goldens"


@pytest.fixture
def camada():
    """Nenhuma das duas funções chama o LLM; o construtor só lê `llm.model`."""
    return CamadaPsicografica(llm=SimpleNamespace(model="dummy"))


def _golden(nome: str, texto: str) -> None:
    caminho = GOLDENS / f"{nome}.txt"
    if not caminho.exists():  # pragma: no cover - só na primeira gravação
        caminho.write_text(texto, encoding="utf-8")
        pytest.fail(f"golden {nome} criado — revise e rode de novo")
    assert texto == caminho.read_text(encoding="utf-8")


# --- entradas ----------------------------------------------------------------

PERFIL_B2C = {
    "nome_completo": "Marina Silva",
    "idade": 34,
    "genero": "Feminino",
    "profissao": "Analista de marketing",
    "cargo": "Pleno",
    "cidade": "Curitiba",
    "bairro": "Batel",
    "estado": "PR",
    "classe_social": "B2",
    "renda_familiar": "R$ 8.000",
    "escolaridade": "Superior completo",
    "estado_civil": "Casada",
    "tem_filhos": True,
    "numero_filhos": 2,
    "ganhos": ["Reconhecimento no trabalho", "Tempo com a família"],
    "dores": ["Falta de tempo", "Sobrecarga mental"],
    "necessidades": ["Praticidade", "Previsibilidade"],
    "tipo_publico": "B2C",
}

PERFIL_B2B = {
    **PERFIL_B2C,
    "tipo_publico": "B2B",
    "setor_atividade": "Indústria de alimentos",
    "porte_empresa": "Média (100-499)",
    "autoridade_decisao": "Decisor",
    "caracteristicas_empresa": "Familiar, em profissionalização",
    "responsabilidades_profissionais": ["Aprovar orçamento", "Selecionar fornecedor"],
    "processo_decisao": "Comitê trimestral",
    "exposicao_risco": "Alta",
    "ambicao_evolucao": "Chegar à diretoria",
}

ENRIQUECIMENTO = {
    "perfil_voz": {
        "fillers": ["né?", "sabe?"],
        "hedgers": ["acho que"],
        "estilo_abstracao": "analitico",
        "comprimento_medio": "medio",
    },
    "ancoras_contexto": {
        "lugares": [{"nome": "Mercado Municipal", "tipo": "compras"}],
        "referencias_pessoais": [{"nome": "Dona Cida", "relacao": "vizinha"}],
        "objetos": [{"nome": "caderno de anotações"}],
    },
    "mapa_ignorancia": {
        "dominios_ignorancia": [{"dominio": "criptomoedas", "nivel": "total"}],
        "crencas_erradas": [{"crenca": "juros compostos são lineares"}],
    },
    "hierarquia_midia": {
        "plataforma_principal": {"nome": "Instagram", "tempo_diario": "1h"},
        "plataformas_secundarias": [{"nome": "WhatsApp"}],
    },
}

IDENTIDADE = {
    "narrative_bio": {
        "timeline": [{"ano": 2015, "evento_tipo": "Educational", "descricao": "Formou-se"}],
        "status_atual": "Estável, buscando crescimento",
        "relacionamentos_importantes": [{"nome": "João", "relacao": "Marido"}],
        "contexto_cultural": {"geracao": "Millennial", "referencias": ["Friends"]},
    },
    "psychometrics": {
        "ocean_big_five": {
            "openness": 0.7,
            "conscientiousness": 0.8,
            "extraversion": 0.4,
            "agreeableness": 0.6,
            "neuroticism": 0.3,
        },
        "estilo_comunicacao": {"tom_base": "direto", "qualia": ["pausada"]},
        "tomada_decisao": {"estilo": "Analítico", "tolerancia_risco": "Média"},
    },
    "axioms": {
        "declaracao_visao_mundo": "Trabalho duro compensa",
        "valores_centrais": ["Honestidade", "Esforço"],
        "anti_valores": ["Desperdício"],
        "visao_politica": "Centro",
        "dimensao_intima": "Reservada",
        "estilo_vida": "Rotineiro",
    },
    "knowledge_domain": {
        "expert_topics": ["Excel", "Métricas de campanha"],
        "ignorant_topics": ["Criptomoedas"],
        "educacao_financeira": "Intermediária",
    },
}

RESUMO_PERSONA = {
    "tensao_central": "Segurança versus ambição",
    "objetivos_motivacoes": "Crescer sem arriscar a estabilidade",
    "vulnerabilidades_medos": ["Perder o emprego"],
    "detalhes_humanizadores": ["Anota tudo à mão"],
    "expressao_comunicacao": "Fala pausado, usa exemplos concretos",
}


@pytest.mark.parametrize(
    "nome,perfil,enriquecimento,tema,identidade,resumo",
    [
        ("sim_b2c_completo", PERFIL_B2C, ENRIQUECIMENTO, "Compras online", IDENTIDADE, RESUMO_PERSONA),
        ("sim_b2b_completo", PERFIL_B2B, ENRIQUECIMENTO, "Fornecedores", IDENTIDADE, RESUMO_PERSONA),
        # Sem identidade: some o bloco inteiro de narrativa/personalidade/axiomas.
        ("sim_sem_identidade", PERFIL_B2C, ENRIQUECIMENTO, "Compras online", None, RESUMO_PERSONA),
        # Sem resumo_persona: some tensão central, objetivos, vulnerabilidades.
        ("sim_sem_resumo", PERFIL_B2C, ENRIQUECIMENTO, "Compras online", IDENTIDADE, None),
        # Sem tema.
        ("sim_sem_tema", PERFIL_B2C, ENRIQUECIMENTO, None, IDENTIDADE, RESUMO_PERSONA),
        # Enriquecimento vazio: some voz, âncoras, ignorância e mídia.
        ("sim_sem_enriquecimento", PERFIL_B2C, {}, "Compras online", IDENTIDADE, RESUMO_PERSONA),
        # Perfil mínimo: todos os defaults.
        ("sim_perfil_minimo", {}, {}, None, None, None),
        # Listas presentes mas vazias — ramo distinto de "chave ausente".
        (
            "sim_listas_vazias",
            {**PERFIL_B2C, "ganhos": [], "dores": [], "necessidades": []},
            {
                "perfil_voz": {"fillers": [], "hedgers": []},
                "ancoras_contexto": {"lugares": [], "referencias_pessoais": [], "objetos": []},
                "mapa_ignorancia": {"dominios_ignorancia": [], "crencas_erradas": []},
                "hierarquia_midia": {},
            },
            "Tema",
            {"narrative_bio": {}, "psychometrics": {}, "axioms": {}, "knowledge_domain": {}},
            {},
        ),
    ],
)
def test_gerar_prompt_simulacao_caracterizacao(
    camada, nome, perfil, enriquecimento, tema, identidade, resumo
):
    saida = camada.gerar_prompt_simulacao(
        perfil, enriquecimento, tema=tema, identidade=identidade, resumo_persona=resumo
    )
    assert isinstance(saida, str)
    _golden(nome, saida)


# --- enriquecer_persona ------------------------------------------------------

@pytest.mark.parametrize(
    "nome,perfil,tema",
    [
        ("enriq_b2c", PERFIL_B2C, "Compras online"),
        ("enriq_b2b", PERFIL_B2B, "Fornecedores"),
        ("enriq_minimo", {}, None),
        # Já tem cidade → `cidade_inferida` deve continuar None.
        ("enriq_com_cidade", {**PERFIL_B2C, "cidade": "Recife"}, "Tema"),
        # Sem cidade → o caminho de inferência é exercitado.
        ("enriq_sem_cidade", {k: v for k, v in PERFIL_B2C.items() if k != "cidade"}, "Tema"),
    ],
)
@pytest.mark.asyncio
async def test_enriquecer_persona_caracterizacao(camada, nome, perfil, tema):
    # Semente fixa: `enriquecer_persona` amostra os marcadores de fala por
    # random.choice. Sem isto o golden mudaria a cada execução.
    random.seed(20260804)
    resultado = await camada.enriquecer_persona(perfil, tema)
    _golden(nome, json.dumps(resultado, ensure_ascii=False, indent=2, sort_keys=True, default=str))
