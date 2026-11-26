"""
Nenhum caminho cai em provider/modelo default.

Este arquivo existe por causa de uma armadilha concreta: o Ollama não estava em UM
lugar, estava em CINCO. Provar um site e declarar a classe fechada deixaria os outros
quatro vivos, e o sintoma (sessão inteira rodando num modelo que ninguém escolheu,
contra um host que no Fargate não existe) só apareceria 11 minutos depois, como
entregável vazio.

Por isso cada site tem seu próprio teste, nomeado pelo site.
"""

import pytest

import config
import llm.provider as provider_mod
from llm.provider import (
    UnknownProviderError,
    _make_provider,
    _model_for,
    build_provider,
    get_synth_provider,
)


# ── Site 1: _make_provider — o ramo final era Ollama sem `if` ────────────────

def test_make_provider_desconhecido_levanta():
    with pytest.raises(UnknownProviderError):
        _make_provider("provider-inexistente")


def test_make_provider_nao_cai_em_ollama_por_erro_de_grafia():
    """Um typo no secret ('ollamaa') criava um cliente Ollama válido e seguia a sessão."""
    with pytest.raises(UnknownProviderError):
        _make_provider("ollamaa")


# ── Site 2: _model_for — .get(provider, OLLAMA_MODEL) ────────────────────────

def test_model_for_desconhecido_levanta():
    with pytest.raises(UnknownProviderError):
        _model_for("provider-inexistente")


def test_model_for_nao_devolve_modelo_do_ollama_para_outro_provider(monkeypatch):
    monkeypatch.setattr(config, "OLLAMA_MODEL", "qwen3:8b")
    monkeypatch.setattr(config, "AZURE_OPENAI_MODEL", "gpt-5.4")
    assert _model_for("azure") == "gpt-5.4"
    with pytest.raises(UnknownProviderError):
        _model_for("gemini")  # não suportado: erro, não o modelo do ollama


# ── Site 3: build_provider("") — caía no provider global ─────────────────────

@pytest.mark.parametrize("vazio", ["", "   ", None])
def test_build_provider_spec_vazio_levanta(vazio):
    with pytest.raises(ValueError):
        build_provider(vazio)


def test_build_provider_provider_desconhecido_levanta():
    with pytest.raises(UnknownProviderError):
        build_provider("gemini:pro")


# ── Site 6: _client_for — mesmo `else`, e é o caminho do spec COM modelo ─────
# Descoberto pelo teste acima: com modelo explícito, `build_provider` nem passa por
# `_model_for`, então o site 2 não o cobria. É a razão de haver um teste por site.

def test_client_for_desconhecido_levanta():
    with pytest.raises(UnknownProviderError):
        provider_mod._client_for("gemini", timeout=1.0)


# ── Site 4: get_synth_provider — o `else` mandava tudo para o Ollama ─────────

def test_get_synth_provider_desconhecido_levanta(monkeypatch):
    monkeypatch.setattr(config, "SYNTH_PROVIDER", "gemini")
    with pytest.raises(UnknownProviderError):
        get_synth_provider()


def test_get_synth_provider_suporta_azure(monkeypatch):
    """Regressão: `azure` não era tratado e caía no ramo `else`, virando um cliente
    apontado para o Ollama. Apontar a síntese para o Azure no secret NÃO bastava para
    consertar o entregável vazio — a chamada continuava indo para localhost:11434."""
    monkeypatch.setattr(config, "SYNTH_PROVIDER", "azure")
    monkeypatch.setattr(config, "SYNTH_MODEL", "gpt-5.4")
    monkeypatch.setattr(config, "AZURE_OPENAI_API_KEY", "k")
    monkeypatch.setattr(config, "AZURE_OPENAI_ENDPOINT", "https://exemplo.openai.azure.com")
    monkeypatch.setattr(config, "AZURE_OPENAI_API_VERSION", "2024-10-21")

    p = get_synth_provider()
    assert p.model == "gpt-5.4"
    # o cliente aponta para o Azure, não para a base local
    assert "azure" in str(p._client.base_url).lower()


def test_get_synth_provider_suporta_litellm(monkeypatch):
    """A síntese no gateway usa o CREW_SYNTH_MODEL e aponta para LITELLM_BASE_URL —
    não para a OpenAI pública nem para a base local do Ollama."""
    monkeypatch.setattr(config, "SYNTH_PROVIDER", "litellm")
    monkeypatch.setattr(config, "SYNTH_MODEL", "gpt-5.4")
    monkeypatch.setattr(config, "LITELLM_BASE_URL", "https://litellm.exemplo/v1")
    monkeypatch.setattr(config, "LITELLM_API_KEY", "sk-litellm")

    p = get_synth_provider()
    assert p.model == "gpt-5.4"
    assert p.provider_name == "litellm"
    assert str(p._client.base_url).rstrip("/") == "https://litellm.exemplo/v1"


def test_model_for_litellm_e_o_alias_configurado(monkeypatch):
    monkeypatch.setattr(config, "LITELLM_MODEL", "alias-do-gateway")
    assert _model_for("litellm") == "alias-do-gateway"


def test_get_synth_provider_usa_temperatura_configurada(monkeypatch):
    """A temperatura da síntese era o literal 0.2 no código."""
    monkeypatch.setattr(config, "SYNTH_PROVIDER", "ollama")
    monkeypatch.setattr(config, "SYNTH_MODEL", "qwen3:14b")
    monkeypatch.setattr(config, "SYNTH_BASE_URL", "http://localhost:11434/v1")
    monkeypatch.setattr(config, "SYNTH_TEMPERATURE", 0.42)
    assert get_synth_provider().temperature == 0.42


# ── Site 5: active_model — .get(LLM_PROVIDER, LLM_PROVIDER) ──────────────────

def test_active_model_desconhecido_levanta(monkeypatch):
    monkeypatch.setattr(config, "LLM_PROVIDER", "gemini")
    with pytest.raises(config.ConfigError):
        config.active_model()


# ── O FallbackProvider não voltou ────────────────────────────────────────────

def test_fallback_provider_nao_existe():
    """Encadear providers respondia com um modelo que ninguém escolheu, sem registrar
    qual. Se alguém reintroduzir o mecanismo, este teste quebra.

    ⚠️ Os DOIS módulos de config, e não só o de topo — o guard tinha ponto cego. A chave
    `LLM_FALLBACK` voltou no porte da v2, ficou em `v2/config.py` lida por ninguém e com
    um comentário prometendo comportamento removido, e este teste passou verde o tempo
    todo porque olhava só um lado.
    """
    from v2 import config as v2config

    assert not hasattr(provider_mod, "FallbackProvider")
    assert not hasattr(config, "LLM_FALLBACK")
    assert not hasattr(v2config, "LLM_FALLBACK")


# ── R9: não existe catálogo de modelos exposto ───────────────────────────────

def test_available_models_nao_existe_mais():
    """Havia aqui um teste de que o catálogo (`available_models`) não sondava um Ollama
    fora de uso. O catálogo INTEIRO foi removido junto com a rota `GET /squad/models`:
    ele publicava provider e modelo configurados, e `/squad/*` é servido sem auth. Um
    catálogo que não existe não sonda nada — e não vaza nada."""
    import llm.provider as provider_mod

    assert not hasattr(provider_mod, "available_models")
    assert not hasattr(provider_mod, "_configured_providers")
