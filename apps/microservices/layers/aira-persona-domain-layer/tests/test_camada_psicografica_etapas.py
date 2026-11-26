"""
Testes dos métodos de etapa portados para `CamadaPsicografica` na task T4b
(`perfil_voz`, `criar_narrativa`, `gerar_personalidade_e_axiomas`,
`gerar_conhecimento_e_ignorancia`, `gerar_ancoras_e_hierarquia_midia`,
`gerar_resumo_persona`, `gerar_prompt_simulacao`).

Mesma estratégia de mocking de `test_camada_psicografica.py` (T3): simula o
client `openai` com `MagicMock` no nível de `chat.completions.create` — os
métodos de LLM aqui testados usam `self._llm_structured` de verdade (não
mockado), então o teste também exercita a montagem do prompt/response_format
de cada etapa. `perfil_voz` e `gerar_prompt_simulacao` não usam LLM — são
testados diretamente com dados de entrada e asserts sobre a saída
determinística.

Inclui também um teste de integração com `persona_worker.construir_persona`
usando a `CamadaPsicografica` REAL (não mockada) — só o client OpenAI de
baixo nível é mock — para provar que a classe real agora tem a superfície
completa que `persona_worker` precisa (fecha o gap reportado no README após
T4).
"""
import sys
import types
from unittest.mock import MagicMock

import pytest

from camada_psicografica import CamadaPsicografica


# ──────────────────────────────────────────────────────────────────────
# Helpers de mocking (mesmo padrão de test_camada_psicografica.py)
# ──────────────────────────────────────────────────────────────────────
def _create_completion(content_json):
    msg = MagicMock()
    msg.refusal = None
    msg.parsed = None
    msg.content = content_json
    completion = MagicMock()
    completion.choices = [MagicMock(message=msg)]
    return completion


class _ClientSemResponses:
    """Cliente que NÃO expõe `.responses` (mesmo helper de test_camada_psicografica.py)."""

    def __init__(self, create_return=None, create_side_effect=None):
        self.chat = MagicMock()
        if create_side_effect is not None:
            self.chat.completions.create.side_effect = create_side_effect
        else:
            self.chat.completions.create.return_value = create_return
        self.beta = MagicMock()


# JSONs válidos (campo a campo) para cada response_model V3 usado pelos
# métodos de etapa — usados tanto nos testes unitários quanto no teste de
# integração (via dispatch pelo nome do schema).
_NARRATIVA_JSON = """{
  "timeline": [{"ano": 2010, "evento_tipo": "Professional", "descricao": "Começou a estagiar.",
                "impacto_emotional": "Sentiu orgulho.", "axioma_formado": null}],
  "status_atual": "Trabalha como analista em São Paulo.",
  "relacionamentos_importantes": [{"nome": "Maria", "relacao": "Mãe", "dinamica": "Apoio mútuo"}],
  "contexto_cultural": {"geracao": "Millennial", "referencias": ["Orkut"], "slang_origem": "SP"},
  "arco_na_categoria": [
    {"fase": "passado", "descricao": "Não usava.", "gatilho": "Desconhecia."},
    {"fase": "presente", "descricao": "Usa bastante.", "gatilho": "Necessidade profissional."},
    {"fase": "tendencia", "descricao": "Vai intensificar.", "gatilho": "Nova função no trabalho."}
  ],
  "episodio_marcante_categoria": {"descricao": "Perdeu dados importantes.", "resultado": "Passou a fazer backup.",
                                   "registro_emocional": "negativo", "impacto_no_comportamento": "Ficou mais cautelosa."}
}"""

_PERSONALIDADE_AXIOMAS_JSON = """{
  "personalidade": {
    "ocean_big_five": {"openness": 5, "conscientiousness": 6, "extraversion": 4, "agreeableness": 7, "neuroticism": 3},
    "estilo_comunicacao": {"tom_base": "direto", "faixa_formalidade": [3, 6], "qualia": ["objetiva", "clara"]},
    "tomada_decisao": {"tolerancia_risco": "Média", "nivel_paciencia": "Média", "estilo": "Satisfeito", "racionalidade": "Misto"},
    "valores_schwartz": ["Conformidade", "Segurança"],
    "analise_sintese": "É cautelosa e organizada."
  },
  "axiomas": {
    "valores_centrais": ["honestidade", "esforço"],
    "anti_valores": ["preguiça"],
    "declaracao_visao_mundo": "O trabalho duro compensa.",
    "principios_eticos": ["justiça"],
    "prioridades_vida": ["família", "trabalho"],
    "dimensao_intima_e_cultural": "Participa do grupo da igreja aos domingos.",
    "dimensao_politica": "Foca no que afeta o bairro dela.",
    "estilo_de_vida": "Vida modesta e disciplinada."
  }
}"""

_CONHECIMENTO_IGNORANCIA_JSON = """{
  "conhecimento": {
    "expert_topics": [{"topico": "Excel avançado", "justificativa": "Usa diariamente no trabalho."}],
    "intermediate_topics": [{"topico": "Investimentos", "justificativa": "Aprendeu sozinha."}],
    "learning_velocity": "Média",
    "nivel_consciencia_marca": "Casual",
    "conhecimento_pratico_cotidiano": ["atalho no trânsito", "melhor feira do bairro", "promoção do mercado"],
    "educacao_financeira": "Sabe poupar mas não investe."
  },
  "mapa_ignorancia": {
    "dominios_de_ignorancia": [{"topico": "Criptomoedas", "tipo_ignorancia": "total", "como_reage": "Evita o assunto."}],
    "contradicoes_probables": ["Fala que economiza mas compra por impulso às vezes."],
    "crencas_erradas": [{"crenca": "Poupança é o investimento mais seguro.", "realidade": "Perde para a inflação."}]
  }
}"""

_ANCORAS_MIDIA_JSON = """{
  "ancoras": {
    "lugares_frequentes": [{"nome": "Mercado Central", "contexto": "Compras da semana", "frequencia": "semanal"}],
    "objetos_pessoais": [{"objeto": "Caneca do trabalho", "significado": "Presente da equipe"}],
    "memorias_episodicas": [{"descricao": "Perdeu o ônibus na chuva perto do Mercadão", "periodo": "infância", "emocao_dominante": "frustração"}],
    "referencias_pessoais": [{"tipo": "colega admirada", "influencia": "Inspira organização"}],
    "lugares_invisiveis": ["lavanderia do bairro", "banca de jornal"],
    "mania_domestica_bizarra": "Organiza a geladeira por cor.",
    "habito_nao_examinado": "Sempre confere o troco duas vezes."
  },
  "hierarquia_midia": {
    "plataforma_principal": {"nome": "Instagram", "tempo_diario_estimado": "1h", "contexto_fisico_primario": "ônibus", "conteudo_preferido": ["receitas", "novelas"]},
    "plataformas_secundarias": [{"nome": "Rádio", "tempo_diario_estimado": "30min", "contexto_fisico": "carro", "funcao": "notícias"}],
    "contextos_de_uso": [{"atividade": "cozinhar", "midia_escolhida": "Rádio", "motivo": "mãos ocupadas"}],
    "condicoes_de_fallback": [{"situacao": "sem internet", "alternativa": "TV aberta", "frequencia": "às vezes"}],
    "ausencias_notaveis": ["Twitter/X"],
    "tempo_total_diario_estimado": "2h30"
  }
}"""

_RESUMO_JSON = """{
  "identity": "Ana Silva, analista dedicada que busca equilíbrio entre trabalho e família.",
  "resumo_demografico": "Ana tem 30 anos e mora em São Paulo.",
  "resumo_narrativo": "Sua trajetória é marcada pelo esforço constante.",
  "resumo_personalidade": "É organizada e cautelosa.",
  "resumo_conhecimento": "Domina ferramentas de escritório.",
  "resumo_consumo": "Consome mídia principalmente no trajeto para o trabalho.",
  "resumo_comportamento": "Rotina previsível e disciplinada.",
  "tensao_central": "Deseja estabilidade financeira, mas teme o imprevisto.",
  "vulnerabilidades_medos": "Medo de perder o emprego.",
  "objetivos_motivacoes": "Quer crescer na carreira.",
  "expressao_comunicacao": "Fala de forma direta, usando 'né' e 'então'.",
  "detalhes_humanizadores": "Adora organizar a geladeira por cor."
}"""


def _perfil_acc_minimo(**overrides):
    base = {
        "nome_completo": "Ana Silva",
        "idade": 30,
        "genero": "Feminino",
        "cidade": "São Paulo",
        "estado": "SP",
        "profissao": "Analista",
        "escolaridade": "Superior Completo",
        "classe_social": "B1",
        "frase_axioma": "O combinado não sai caro.",
        "estado_civil": "Solteira",
        "tem_filhos": False,
        "numero_filhos": 0,
    }
    base.update(overrides)
    return base


# ──────────────────────────────────────────────────────────────────────
# perfil_voz — sem LLM, determinístico
# ──────────────────────────────────────────────────────────────────────
def test_perfil_voz_retorna_pacote_linguistico_determinístico():
    cam = CamadaPsicografica(client=MagicMock(), model="gpt-4o")

    voz = cam.perfil_voz(idade=30, genero="Feminino", escolaridade="Superior Completo", classe_social="B1")

    assert voz["faixa_etaria"] == "jovem"
    assert voz["genero_norm"] == "F"
    assert voz["escolaridade_norm"] == "superior"
    assert voz["classe_social"] == "B1"
    assert isinstance(voz["fillers"], list) and voz["fillers"]
    assert isinstance(voz["hedgers"], list) and voz["hedgers"]
    assert "estilo" in voz["abstracao"]


def test_perfil_voz_fallback_para_perfil_desconhecido():
    cam = CamadaPsicografica(client=MagicMock(), model="gpt-4o")

    # Combinação sem entrada exata em _FILLERS/_HEDGERS ainda deve retornar algo coerente
    voz = cam.perfil_voz(idade=70, genero="Não-binário", escolaridade="Fundamental")

    assert voz["faixa_etaria"] == "senior"
    assert voz["genero_norm"] == "NB"
    assert voz["fillers"]
    assert voz["hedgers"]


# ──────────────────────────────────────────────────────────────────────
# criar_narrativa — LLM, temperature=0.7, response_model=RespostaTimelineV3
# ──────────────────────────────────────────────────────────────────────
def test_criar_narrativa_usa_temperature_0_7_e_retorna_dict_fiel_ao_schema():
    client = _ClientSemResponses(_create_completion(_NARRATIVA_JSON))
    cam = CamadaPsicografica(client=client, model="gpt-4o")

    resultado = cam.criar_narrativa(_perfil_acc_minimo(), {}, completar_campos=True)

    assert resultado["status_atual"] == "Trabalha como analista em São Paulo."
    assert len(resultado["arco_na_categoria"]) == 3
    assert resultado["episodio_marcante_categoria"]["registro_emocional"] == "negativo"
    kwargs = client.chat.completions.create.call_args.kwargs
    assert kwargs["temperature"] == 0.7


def test_criar_narrativa_fallback_quando_llm_falha_persistentemente():
    client = _ClientSemResponses(create_side_effect=RuntimeError("llm indisponível"))
    cam = CamadaPsicografica(client=client, model="gpt-4o")

    resultado = cam.criar_narrativa(_perfil_acc_minimo(), {}, completar_campos=True)

    # fallback determinístico do original — não propaga exceção
    assert "Ana Silva" in resultado["status_atual"]
    assert resultado["timeline"] == []


# ──────────────────────────────────────────────────────────────────────
# gerar_personalidade_e_axiomas — LLM, temperature=0.4
# ──────────────────────────────────────────────────────────────────────
def test_gerar_personalidade_e_axiomas_usa_temperature_0_4_e_retorna_dois_blocos():
    client = _ClientSemResponses(_create_completion(_PERSONALIDADE_AXIOMAS_JSON))
    cam = CamadaPsicografica(client=client, model="gpt-4o")
    big_five = {"openness": 5, "conscientiousness": 6, "extraversion": 4, "agreeableness": 7, "neuroticism": 3}

    resultado = cam.gerar_personalidade_e_axiomas(_perfil_acc_minimo(), big_five)

    assert resultado["personalidade"]["estilo_comunicacao"]["tom_base"] == "direto"
    assert resultado["axiomas"]["valores_centrais"] == ["honestidade", "esforço"]
    kwargs = client.chat.completions.create.call_args.kwargs
    assert kwargs["temperature"] == 0.4



def test_gerar_personalidade_e_axiomas_modelo_atribui_ocean_e_grava_origem():
    """OC-05/07: o sorteio não vai no prompt; o modelo atribui e cita trecho."""
    client = _ClientSemResponses(_create_completion(_PERSONALIDADE_AXIOMAS_JSON))
    cam = CamadaPsicografica(client=client, model="gpt-4o")
    sorteio = {"openness": 2, "conscientiousness": 9, "extraversion": 1, "agreeableness": 10, "neuroticism": 8}

    resultado = cam.gerar_personalidade_e_axiomas(_perfil_acc_minimo(), sorteio)

    # vale o que o modelo devolveu, não o sorteio
    assert resultado["personalidade"]["ocean_big_five"]["conscientiousness"] == 6
    assert resultado["personalidade"]["ocean_origem"] == "atribuido_llm_v1"
    mensagens = client.chat.completions.create.call_args.kwargs["messages"]
    prompt = "\n".join(m["content"] for m in mensagens)
    assert "fatos imutáveis" not in prompt
    assert "Copie os valores" not in prompt
    assert '"conscientiousness": 9' not in prompt
    assert "Você ATRIBUI cada traço" in prompt
    assert 'Conscienciosidade (n/10): "trecho"' in prompt


def test_gerar_personalidade_e_axiomas_fallback_usa_sorteio_e_marca_origem():
    client = _ClientSemResponses(create_side_effect=RuntimeError("LLM fora"))
    cam = CamadaPsicografica(client=client, model="gpt-4o")
    sorteio = {"openness": 2, "conscientiousness": 9, "extraversion": 1, "agreeableness": 10, "neuroticism": 8}

    resultado = cam.gerar_personalidade_e_axiomas(_perfil_acc_minimo(), sorteio)

    assert resultado["personalidade"]["ocean_big_five"] == sorteio
    assert resultado["personalidade"]["ocean_origem"] == "sorteio"


@pytest.mark.parametrize(
    "valor,esperado",
    [(1, True), ("1", True), (10, True), (8.0, True), (1.0, False), (0.3, False), ("1.0", False)],
)
def test_ocean_escala_10_pela_forma_do_numero(valor, esperado):
    """OC-03: inteiro é escala 1-10; vírgula até 1 é escala 0-1."""
    from camada_psicografica import _ocean_escala_10

    assert _ocean_escala_10(valor) is esperado

# ──────────────────────────────────────────────────────────────────────
# gerar_conhecimento_e_ignorancia — LLM, temperature=0.5
# ──────────────────────────────────────────────────────────────────────
def test_gerar_conhecimento_e_ignorancia_usa_temperature_0_5_e_retorna_dois_blocos():
    client = _ClientSemResponses(_create_completion(_CONHECIMENTO_IGNORANCIA_JSON))
    cam = CamadaPsicografica(client=client, model="gpt-4o")

    resultado = cam.gerar_conhecimento_e_ignorancia(_perfil_acc_minimo())

    assert resultado["conhecimento"]["expert_topics"][0]["topico"] == "Excel avançado"
    assert len(resultado["conhecimento"]["conhecimento_pratico_cotidiano"]) == 3
    assert resultado["mapa_ignorancia"]["crencas_erradas"][0]["crenca"].startswith("Poupança")
    kwargs = client.chat.completions.create.call_args.kwargs
    assert kwargs["temperature"] == 0.5


# ──────────────────────────────────────────────────────────────────────
# gerar_ancoras_e_hierarquia_midia — LLM, temperature=0.8
# ──────────────────────────────────────────────────────────────────────
def test_gerar_ancoras_e_hierarquia_midia_usa_temperature_0_8_e_retorna_dois_blocos():
    client = _ClientSemResponses(_create_completion(_ANCORAS_MIDIA_JSON))
    cam = CamadaPsicografica(client=client, model="gpt-4o")

    resultado = cam.gerar_ancoras_e_hierarquia_midia(_perfil_acc_minimo())

    assert resultado["ancoras"]["lugares_invisiveis"] == ["lavanderia do bairro", "banca de jornal"]
    assert resultado["hierarquia_midia"]["plataforma_principal"]["nome"] == "Instagram"
    kwargs = client.chat.completions.create.call_args.kwargs
    assert kwargs["temperature"] == 0.8


# ──────────────────────────────────────────────────────────────────────
# gerar_resumo_persona — LLM, temperature=0.5, response_model=GerarResumoV3
# ──────────────────────────────────────────────────────────────────────
def test_gerar_resumo_persona_usa_temperature_0_5_e_retorna_dossie():
    client = _ClientSemResponses(_create_completion(_RESUMO_JSON))
    cam = CamadaPsicografica(client=client, model="gpt-4o")

    resultado = cam.gerar_resumo_persona(_perfil_acc_minimo(), {"psychometrics": {}}, {"perfil_voz": {}})

    assert resultado["tensao_central"].startswith("Deseja estabilidade")
    kwargs = client.chat.completions.create.call_args.kwargs
    assert kwargs["temperature"] == 0.5


def test_gerar_resumo_persona_fallback_quando_llm_falha():
    client = _ClientSemResponses(create_side_effect=RuntimeError("indisponível"))
    cam = CamadaPsicografica(client=client, model="gpt-4o")

    resultado = cam.gerar_resumo_persona(_perfil_acc_minimo(), {}, {})

    assert "Ana Silva" in resultado["identity"]


# ──────────────────────────────────────────────────────────────────────
# gerar_prompt_simulacao — sem LLM, monta system prompt a partir dos dados
# ──────────────────────────────────────────────────────────────────────
def test_gerar_prompt_simulacao_monta_prompt_com_dados_da_persona():
    cam = CamadaPsicografica(client=MagicMock(), model="gpt-4o")
    perfil = _perfil_acc_minimo(ganhos=["economia"], dores=["falta de tempo"], necessidades=["praticidade"])
    enriquecimento = {
        "perfil_voz": {"fillers": ["né"], "hedgers": ["acho que"], "abstracao": {"descricao": "direto", "exemplo": "Uso porque funciona."}},
        "ancoras_contexto": {"lugares_frequentes": [], "objetos_pessoais": [], "memorias_episodicas": [], "referencias_pessoais": []},
        "mapa_ignorancia": {},
        "hierarquia_midia": {},
    }
    identidade = {"narrative_bio": {"status_atual": "Trabalha em SP."}, "psychometrics": {}, "axioms": {}, "knowledge_domain": {}}

    prompt = cam.gerar_prompt_simulacao(perfil, enriquecimento, tema="finanças pessoais", identidade=identidade, resumo_persona=None)

    assert "Você é Ana Silva" in prompt
    assert "O combinado não sai caro" in prompt
    assert "NUNCA diga que é uma IA" in prompt
    assert "economia" in prompt
    assert "falta de tempo" in prompt


def test_gerar_prompt_simulacao_ocean_inteiro_1_e_baixo_e_float_1_e_alto():
    """OC-03: o inteiro 1 é o mínimo da escala 1-10, não o máximo da 0-1."""
    cam = CamadaPsicografica(client=MagicMock(), model="gpt-4o")
    enriquecimento = {"perfil_voz": {}, "ancoras_contexto": {}, "mapa_ignorancia": {}, "hierarquia_midia": {}}
    identidade = {
        "narrative_bio": {},
        "psychometrics": {"ocean_big_five": {"openness": 1, "conscientiousness": 1.0}},
        "axioms": {},
        "knowledge_domain": {},
    }

    prompt = cam.gerar_prompt_simulacao(_perfil_acc_minimo(), enriquecimento, identidade=identidade)

    assert "Abertura a experiências: baixo (1/10)" in prompt
    assert "Conscienciosidade: alto (1.00)" in prompt


# ──────────────────────────────────────────────────────────────────────
# Integração com persona_worker.construir_persona usando a CamadaPsicografica
# REAL (não mockada) — só o client OpenAI de baixo nível é mock. Prova que a
# classe real tem a superfície completa que persona_worker precisa (fecha o
# gap reportado no README após T4).
# ──────────────────────────────────────────────────────────────────────
_RESPOSTAS_POR_SCHEMA = {
    "RespostaTimelineV3": _NARRATIVA_JSON,
    "PersonalidadeEAxiomasV3": _PERSONALIDADE_AXIOMAS_JSON,
    "AnaliseConhecimentoEIgnoranciaV3": _CONHECIMENTO_IGNORANCIA_JSON,
    "AncorasEHierarquiaMidiaV3": _ANCORAS_MIDIA_JSON,
    "GerarResumoV3": _RESUMO_JSON,
}


def _dispatch_por_schema(**kwargs):
    """side_effect de client.chat.completions.create: identifica o response_model
    pedido (via response_format.json_schema.name) e devolve o JSON canônico
    correspondente — permite exercitar as 5 chamadas de LLM reais de
    `construir_persona` com um único client mockado."""
    response_format = kwargs.get("response_format")
    nome_schema = None
    if isinstance(response_format, dict):
        nome_schema = response_format.get("json_schema", {}).get("name")
    conteudo = _RESPOSTAS_POR_SCHEMA.get(nome_schema)
    if conteudo is None:
        raise AssertionError(f"schema inesperado solicitado ao client mock: {nome_schema!r}")
    return _create_completion(conteudo)


def test_persona_worker_construir_persona_com_camada_real_sem_attributeerror():
    """Integração: persona_worker.construir_persona + CamadaPsicografica REAL
    (só o client OpenAI é mock) — reproduz o cenário de produção que faltava
    após T4 (AttributeError nos métodos de etapa)."""
    # Garante import "limpo" do módulo real camada_psicografica (não o fake
    # que outros testes de persona_worker injetam em sys.modules).
    sys.modules.pop("camada_psicografica", None)

    client = _ClientSemResponses(create_side_effect=_dispatch_por_schema)
    camada_real = CamadaPsicografica(client=client, model="gpt-4o")

    from persona_worker import construir_persona

    perfil = {
        "nome_completo": "Ana Silva",
        "idade": 30,
        "genero": "Feminino",
        "escolaridade": "Superior Completo",
        "classe_social": "B1",
        "descricao": "Descrição contextual.",
        "nome_grupo": "Grupo Teste",
        "resumo_grupo": "Resumo do grupo",
        "contexto_produto_servico": "App de finanças",
        "ganhos": ["economia"],
        "dores": ["falta de controle"],
        "necessidades": ["clareza"],
        "tipo_publico": "B2C",
        "atributos_comportamentais": [{"id": "freq", "nome": "Freq", "valor": "Diário"}],
        "atributos_definidos": {"tipo_publico": "B2C"},
    }

    dados = construir_persona(perfil, "Grupo Teste", "grupo-1", "user-1", "App de finanças", camada=camada_real)

    # Não levantou AttributeError (os 7 métodos existem de fato na classe real)
    assert dados["narrativa"]["status_atual"] == "Trabalha como analista em São Paulo."
    assert dados["personalidade"]["estilo_comunicacao"]["tom_base"] == "direto"
    assert dados["axiomas"]["valores_centrais"] == ["honestidade", "esforço"]
    assert dados["conhecimento"]["expert_topics"][0]["topico"] == "Excel avançado"
    assert dados["mapa_ignorancia"]["crencas_erradas"][0]["crenca"].startswith("Poupança")
    assert dados["calibracao"]["ancoras_contexto"]["lugares_invisiveis"] == ["lavanderia do bairro", "banca de jornal"]
    assert dados["resumo_persona"]["tensao_central"].startswith("Deseja estabilidade")
    assert "Você é Ana Silva" in dados["prompt_simulacao"]
    assert dados["identidade_completa"]["metadata"]["model_base"] == "gpt-4o"
    # 5 chamadas LLM reais (narrativa, personalidade+axiomas, conhecimento+ignorância,
    # âncoras+mídia, resumo) via o mesmo client mockado
    assert client.chat.completions.create.call_count == 5
