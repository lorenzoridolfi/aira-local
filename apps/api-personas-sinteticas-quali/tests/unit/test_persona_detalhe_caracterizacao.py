"""Caracterização de `perfil_detalhe` (domain/persona_dados.py).

Congela o DTO completo antes da refatoração que reduz a complexidade cognitiva de
83 para o limite de 15 (`python:S3776`). A função tem 217 linhas e alimenta a ficha
da persona no front — um campo que mude de `None` para `""` (ou some do dict) não
quebra teste nenhum aqui dentro, mas apaga uma seção da tela lá.

Por isso a comparação é do JSON inteiro, com as chaves ordenadas: qualquer chave
perdida, renomeada ou com valor diferente reprova.

⚠️ Estes goldens NÃO devem ser regravados para acomodar uma refatoração. Se um
falhar, o comportamento mudou.
"""

import json
from pathlib import Path

import pytest

from personas_sinteticas_quali.domain.persona_dados import perfil_detalhe

GOLDENS = Path(__file__).parent / "goldens"

ARGS = {"id_": "p-1", "nome": "Marina Silva", "grupo": "g-9"}


def _golden(nome: str, obj) -> None:
    caminho = GOLDENS / f"{nome}.json"
    atual = json.dumps(obj, ensure_ascii=False, indent=2, sort_keys=True)
    if not caminho.exists():  # pragma: no cover - só na primeira gravação
        caminho.write_text(atual, encoding="utf-8")
        pytest.fail(f"golden {nome} criado — revise e rode de novo")
    assert atual == caminho.read_text(encoding="utf-8")


# --- fixtures de entrada -----------------------------------------------------

B2C_COMPLETO = {
    "tipo_publico": "B2C",
    "demografia": {
        "idade": 34,
        "genero": "Feminino",
        "socioeconomico": {
            "ocupacao": "Analista",
            "cargo": "Pleno",
            "classe_social": "B2",
            "escolaridade": "Superior",
            "renda_familiar": "R$ 8.000",
        },
        "localizacao": {"cidade": "Curitiba", "bairro": "Batel"},
        "contexto_familiar": {"estado_civil": "Casada", "numero_filhos": 2},
        "ganhos": ["Reconhecimento"],
        "dores": ["Falta de tempo"],
        "necessidades": ["Praticidade"],
    },
    "perfil_basico": {"nome_completo": "Marina S.", "frase_axioma": "Sem atalhos"},
    "narrativa": {
        "resumo": "Cresceu no interior",
        "status_atual": "Estável",
        "timeline": [
            {"ano": 2015, "evento_tipo": "Educational", "descricao": "Formou-se", "impacto_emocional": "alto"},
            "item invalido que deve ser descartado",
        ],
        "relacionamentos_importantes": [
            {"nome": "João", "relacao": "Marido", "dinamica": "Parceria"},
            42,
        ],
        "contexto_cultural": {"geracao": "Millennial", "referencias": ["Friends"]},
    },
    "personalidade": {
        "ocean_big_five": {"openness": 7, "conscientiousness": 0.8},
        "estilo_comunicacao": {"tom_base": "direto", "qualia": ["pausada"]},
        "tomada_decisao": {"estilo": "Analítico", "tolerancia_risco": "Média", "racionalidade": "Alta"},
        "valores_schwartz": ["Segurança"],
    },
    "axiomas": {
        "declaracao_visao_mundo": "Trabalho compensa",
        "valores_centrais": ["Honestidade"],
        "anti_valores": ["Desperdício"],
    },
    "conhecimento": {"expert_topics": ["Excel"], "ignorant_topics": ["Cripto"], "learning_velocity": "Média"},
    "resumo_persona": {
        "resumo_narrativo": "Pragmática",
        "tensao_central": "Segurança x ambição",
        "objetivos_motivacoes": "Crescer sem arriscar",
        "vulnerabilidades_medos": ["Perder o emprego", "Ficar para trás"],
        "detalhes_humanizadores": ["Anota tudo à mão"],
        "resumo_consumo": "Compara preços",
        "resumo_comportamento": "Planeja",
    },
    "atributos_comportamentais": [{"id": "a1", "nome": "Perfil", "valor": "Planejadora"}, {"nome": "x"}],
}

B2B_COMPLETO = {
    "tipo_publico": "b2b",  # minúsculo: o gate é case-insensitive, e já quebrou por isso
    "demografia": {
        "idade": 45,
        "caracteristicas_empresa": "Indústria média",
        "responsabilidades_profissionais": ["Aprovar orçamento", "Definir fornecedor"],
        "processo_decisao": "Comitê",
        "exposicao_risco": "Alta",
        "ambicao_evolucao": "Diretoria",
    },
    "perfil_basico": {"nome_completo": "Carlos M."},
    "resumo_persona": {},
}

B2B_SEM_CAMPOS = {"tipo_publico": "B2B", "demografia": {}, "perfil_basico": {}}

VIA_IDENTITY_CORE = {
    "identidade_completa": {
        "identity_core": {
            "demographics": {"idade": 51, "genero": "Masculino"},
            "narrative_bio": {"resumo": "Aposentado"},
            "psychometrics": {"estilo_comunicacao": {"tom_base": "pausado"}},
            "axioms": {"declaracao_visao_mundo": "Devagar se vai longe"},
            "knowledge_domain": {"expert_topics": ["Marcenaria"]},
        }
    }
}

VULN_E_DH_COMO_STRING = {
    "resumo_persona": {
        "vulnerabilidades_medos": "Medo de errar",
        "detalhes_humanizadores": "Coleciona canetas",
    }
}

VULN_E_DH_TIPO_INESPERADO = {
    # int não é lista nem str → os dois viram None. Ramo `else` das duas cadeias.
    "resumo_persona": {"vulnerabilidades_medos": 42, "detalhes_humanizadores": 7}
}

RESP_PROF_COMO_STRING = {
    "tipo_publico": "B2B",
    "demografia": {"responsabilidades_profissionais": "Aprova tudo sozinho"},
}


@pytest.mark.parametrize(
    "nome,dados",
    [
        ("detalhe_b2c_completo", B2C_COMPLETO),
        ("detalhe_b2b_completo", B2B_COMPLETO),
        ("detalhe_b2b_sem_campos", B2B_SEM_CAMPOS),
        ("detalhe_identity_core", VIA_IDENTITY_CORE),
        ("detalhe_vuln_dh_string", VULN_E_DH_COMO_STRING),
        ("detalhe_vuln_dh_tipo_inesperado", VULN_E_DH_TIPO_INESPERADO),
        ("detalhe_resp_prof_string", RESP_PROF_COMO_STRING),
        ("detalhe_vazio", {}),
        # `dados` não-dict: a docstring promete shape válido mesmo assim.
        ("detalhe_dados_nao_dict", "isto não é um dict"),
        # `demografia` presente mas não-dict: ramo `if not isinstance(demo, dict)`.
        ("detalhe_demografia_nao_dict", {"demografia": ["lista"]}),
    ],
)
def test_perfil_detalhe_caracterizacao(nome, dados):
    _golden(nome, perfil_detalhe(dados, **ARGS))
