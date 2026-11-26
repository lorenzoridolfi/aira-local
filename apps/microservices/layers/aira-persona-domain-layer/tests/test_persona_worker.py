"""
Testes de `persona_worker.construir_persona` — construção de 1 persona
completa (5 chamadas LLM), portada de
`apps/api-personas-sinteticas-quali/services/persona.py::_worker_persona`
(sem fila/thread/persistência — ver docstring de `persona_worker.py`).

`camada` é sempre um `MagicMock` puro (sem `spec=CamadaPsicografica`): o
`camada_psicografica.py` real deste layer (portado pela task T3) só contém o
motor de LLM (`_llm_structured`/`_llm_chat`) — os métodos de alto nível
usados aqui (`criar_narrativa`, `gerar_personalidade_e_axiomas`, etc.) ainda
não existem nele (ver README/CONCERNS reportados na T4). Por isso mockamos a
interface pública inteira, como orientado pela task.

`camada_psicografica.generate_psychological_profile`/`_MOTIVACOES`/
`RandomizationUtil` são importados dentro de `construir_persona` (import
lazy, igual ao `_worker_persona` original) — o fixture `_fake_camada_psicografica_module`
injeta um módulo falso em `sys.modules["camada_psicografica"]` antes de cada
teste, então o teste não depende do arquivo real (nem do seu conteúdo).
"""
from unittest.mock import MagicMock
import sys
import types

import pytest

from persona_worker import construir_persona


@pytest.fixture(autouse=True)
def _fake_camada_psicografica_module(monkeypatch):
    """Substitui `camada_psicografica` em sys.modules por um módulo falso
    com apenas os 3 símbolos que `construir_persona` importa lazily."""
    fake = types.ModuleType("camada_psicografica")

    class _RandomizationUtil:
        @staticmethod
        def randomize_list_field(field_list):
            return field_list[0] if field_list else ""

    fake.RandomizationUtil = _RandomizationUtil
    fake._MOTIVACOES = {"competencia": "Alta competência e eficácia."}

    def _generate_psychological_profile():
        return {"personality": {"openness": 5, "conscientiousness": 5, "extraversion": 5,
                                 "agreeableness": 5, "neuroticism": 5}}

    fake.generate_psychological_profile = _generate_psychological_profile

    monkeypatch.setitem(sys.modules, "camada_psicografica", fake)
    yield


def _perfil_basico():
    return {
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


def _camada_mock(*, resumo_ok=True, prompt_ok=True):
    camada = MagicMock()
    camada.model = "gpt-4o"
    camada.perfil_voz.return_value = {"fillers": ["né"]}
    camada.criar_narrativa.return_value = {
        "status_atual": "Empregada",
        "arco_na_categoria": [{"fase": "presente", "descricao": "usa o app"}],
        "episodio_marcante_categoria": {"descricao": "Abriu conta digital"},
    }
    camada.gerar_personalidade_e_axiomas.return_value = {
        "personalidade": {"estilo_comunicacao": {"tom_base": "direto"}},
        "axiomas": {"valores_centrais": ["honestidade"]},
    }
    camada.gerar_conhecimento_e_ignorancia.return_value = {
        "conhecimento": {"expert_topics": ["finanças pessoais"]},
        "mapa_ignorancia": {"dominios_de_ignorancia": []},
    }
    camada.gerar_ancoras_e_hierarquia_midia.return_value = {
        "ancoras": {"lugares_frequentes": []},
        "hierarquia_midia": {"plataforma_principal": {}},
    }
    if resumo_ok:
        camada.gerar_resumo_persona.return_value = {"identity": "Persona resumida"}
    else:
        camada.gerar_resumo_persona.side_effect = RuntimeError("resumo indisponível")
    if prompt_ok:
        camada.gerar_prompt_simulacao.return_value = "Você é Ana Silva..."
    else:
        camada.gerar_prompt_simulacao.side_effect = RuntimeError("prompt indisponível")
    return camada


# ──────────────────────────────────────────────────────────────────────
# Construção completa — sucesso
# ──────────────────────────────────────────────────────────────────────
def test_construir_persona_sucesso_completo():
    camada = _camada_mock()

    dados = construir_persona(
        _perfil_basico(), "Grupo Teste", "grupo-1", "user-1", "App de finanças", camada=camada,
    )

    assert dados["narrativa"]["status_atual"] == "Empregada"
    assert dados["personalidade"]["estilo_comunicacao"]["tom_base"] == "direto"
    assert dados["axiomas"]["valores_centrais"] == ["honestidade"]
    assert dados["conhecimento"]["expert_topics"] == ["finanças pessoais"]
    assert dados["mapa_ignorancia"] == {"dominios_de_ignorancia": []}
    assert dados["calibracao"]["ancoras_contexto"] == {"lugares_frequentes": []}
    assert dados["nome_grupo"] == "Grupo Teste"
    assert dados["contexto_produto_servico"] == "App de finanças"
    assert dados["motivacao_jtbd"] == {"chave": "competencia", "descricao": "Alta competência e eficácia."}
    assert dados["arco_na_categoria"] == [{"fase": "presente", "descricao": "usa o app"}]
    assert dados["episodio_marcante_categoria"] == {"descricao": "Abriu conta digital"}
    assert dados["resumo_persona"] == {"identity": "Persona resumida"}
    assert dados["prompt_simulacao"] == "Você é Ana Silva..."
    assert dados["identidade_completa"]["metadata"]["model_base"] == "gpt-4o"
    # PC-13: o prompt de simulação não leva `tema` (o assunto chega na entrevista)
    camada.gerar_prompt_simulacao.assert_called_once()
    assert "tema" not in camada.gerar_prompt_simulacao.call_args.kwargs


# ──────────────────────────────────────────────────────────────────────
# Etapas obrigatórias — falha propaga (não é engolida)
# ──────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize(
    "metodo_obrigatorio",
    ["criar_narrativa", "gerar_personalidade_e_axiomas", "gerar_conhecimento_e_ignorancia",
     "gerar_ancoras_e_hierarquia_midia"],
)
def test_construir_persona_falha_etapa_obrigatoria_propaga(metodo_obrigatorio):
    camada = _camada_mock()
    getattr(camada, metodo_obrigatorio).side_effect = RuntimeError(f"{metodo_obrigatorio} falhou")

    with pytest.raises(RuntimeError, match=f"{metodo_obrigatorio} falhou"):
        construir_persona(_perfil_basico(), "Grupo", "g1", "u1", "contexto", camada=camada)


# ──────────────────────────────────────────────────────────────────────
# Etapas opcionais — falha tolerada (segue sem o campo)
# ──────────────────────────────────────────────────────────────────────
def test_construir_persona_falha_resumo_tolerada():
    camada = _camada_mock(resumo_ok=False)

    dados = construir_persona(_perfil_basico(), "Grupo", "g1", "u1", "contexto", camada=camada)

    assert "resumo_persona" not in dados
    # demais campos obrigatórios seguem presentes
    assert dados["narrativa"]["status_atual"] == "Empregada"


def test_construir_persona_falha_prompt_simulacao_tolerada():
    camada = _camada_mock(prompt_ok=False)

    dados = construir_persona(_perfil_basico(), "Grupo", "g1", "u1", "contexto", camada=camada)

    assert "prompt_simulacao" not in dados
    assert dados["conhecimento"]["expert_topics"] == ["finanças pessoais"]


def test_construir_persona_falha_perfil_voz_tolerada():
    camada = _camada_mock()
    camada.perfil_voz.side_effect = RuntimeError("voz indisponível")

    dados = construir_persona(_perfil_basico(), "Grupo", "g1", "u1", "contexto", camada=camada)

    # não propaga (etapa sem LLM, tolerada) e segue com perfil_voz vazio
    assert dados["calibracao"]["perfil_voz"] == {}


# ──────────────────────────────────────────────────────────────────────
# PC-13 — o worker não passa `tema` ao prompt de simulação
# ──────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("instrucoes", ["Pesquisa sobre crédito consignado", None])
def test_prompt_de_simulacao_sem_tema(instrucoes):
    """`instrucoes` e `contexto_produto` descrevem o PÚBLICO; como `tema` viravam
    "pesquisa qualitativa sobre <perfil>" no prompt gravado (PC-13). A pesquisa ainda
    não existe na geração: o assunto chega na entrevista, que remonta o prompt na API.
    """
    camada = _camada_mock()

    construir_persona(
        _perfil_basico(), "Grupo Teste", "grupo-1", "user-1", "App de finanças",
        camada=camada, instrucoes=instrucoes,
    )

    kwargs = camada.gerar_prompt_simulacao.call_args.kwargs
    assert "tema" not in kwargs
    assert all("App de finanças" not in str(a) for a in camada.gerar_prompt_simulacao.call_args.args[2:])


# ──────────────────────────────────────────────────────────────────────
# ROLL-15 — callback de progresso por etapa
# ──────────────────────────────────────────────────────────────────────
# Mesmas chaves de ETAPAS_PADRAO (progress.py da api-personas) menos "perfis".
# Divergir daqui quebra o cálculo de progresso do SSE do job EM SILÊNCIO.
_CHAVES_ESPERADAS = [
    "voz", "narrativa", "personalidade_axiomas",
    "conhecimento_ignorancia", "ancoras_midia", "resumo", "prompt",
]


def test_on_etapa_recebe_as_sete_chaves_na_ordem():
    camada = _camada_mock()
    vistas = []

    construir_persona(
        _perfil_basico(), "Grupo Teste", "grupo-1", "user-1", "App de finanças",
        camada=camada, on_etapa=vistas.append,
    )

    assert vistas == _CHAVES_ESPERADAS


def test_sem_on_etapa_comportamento_inalterado():
    """A ausência do callback não pode mudar nada — é o que protege os testes antigos."""
    camada_com = _camada_mock()
    camada_sem = _camada_mock()

    dados_com = construir_persona(
        _perfil_basico(), "G", "g1", "u1", "ctx", camada=camada_com, on_etapa=lambda _c: None,
    )
    dados_sem = construir_persona(_perfil_basico(), "G", "g1", "u1", "ctx", camada=camada_sem)

    dados_com["identidade_completa"]["metadata"]["last_updated"] = "x"
    dados_sem["identidade_completa"]["metadata"]["last_updated"] = "x"
    assert dados_com == dados_sem


def test_callback_que_levanta_nao_derruba_a_persona():
    """Perder a barra de progresso é aceitável; perder a persona construída não."""
    camada = _camada_mock()

    def _explode(_chave):
        raise RuntimeError("Redis fora do ar")

    dados = construir_persona(
        _perfil_basico(), "G", "g1", "u1", "ctx", camada=camada, on_etapa=_explode,
    )

    assert dados["prompt_simulacao"] == "Você é Ana Silva..."


def test_on_etapa_notifica_mesmo_quando_a_etapa_opcional_falha():
    """`resumo` falhando não pode travar a barra: a etapa terminou (mal), e a
    próxima persona-etapa precisa continuar contando."""
    camada = _camada_mock(resumo_ok=False)
    vistas = []

    construir_persona(
        _perfil_basico(), "G", "g1", "u1", "ctx", camada=camada, on_etapa=vistas.append,
    )

    assert "resumo" in vistas and vistas == _CHAVES_ESPERADAS
