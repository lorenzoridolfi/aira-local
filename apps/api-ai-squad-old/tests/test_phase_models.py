"""Override de modelo por fase: parsing do spec + resolução no runner (offline)."""

import pytest

import config
from engine.runner import CrewRunner
from llm.provider import OpenAICompatProvider, StubProvider, build_provider


def test_build_provider_stub():
    assert isinstance(build_provider("stub"), StubProvider)


def test_build_provider_spec_vazio_levanta():
    """Spec vazio caía no provider global e a sessão rodava num modelo que o chamador
    não pediu. Agora é erro: quem chama precisa dizer o que quer."""
    for vazio in ("", "   ", None):
        with pytest.raises(ValueError):
            build_provider(vazio)


def test_build_provider_parses_model_with_colon():
    # o modelo do ollama tem ':' (llama3.2:3b) — split no PRIMEIRO ':'.
    p = build_provider("ollama:llama3.2:3b")
    assert isinstance(p, OpenAICompatProvider)
    assert p.model == "llama3.2:3b"


def test_build_provider_provider_only_uses_configured_model(monkeypatch):
    """Só o provider, sem modelo → o modelo CONFIGURADO daquele provider (não o de
    outro provider qualquer)."""
    monkeypatch.setattr(config, "OLLAMA_MODEL", "qwen3:8b")
    p = build_provider("ollama")
    assert isinstance(p, OpenAICompatProvider)
    assert p.model == "qwen3:8b"


def test_provider_for_override_default_and_cache():
    base = StubProvider()
    r = CrewRunner(provider=base, phase_models={"1": "ollama:llama3.2:3b"})
    # fase com override → provider do spec, modelo certo
    p1 = r._provider_for("1")
    assert isinstance(p1, OpenAICompatProvider) and p1.model == "llama3.2:3b"
    # cache: segunda chamada devolve a MESMA instância (não reconstrói o client)
    assert r._provider_for("1") is p1
    # fase sem override → cai no default injetado
    assert r._provider_for("2") is base


def test_synth_model_override_builds_provider():
    r = CrewRunner(provider=StubProvider(), synth_model="ollama:glm4")
    # O override explícito da sessão vence o provider de síntese configurado.
    assert isinstance(r.synth_provider, OpenAICompatProvider)
    assert r.synth_provider.model == "glm4"


def test_provider_for_spec_invalido_levanta():
    """Fase com spec inválido NÃO cai mais no provider default. Antes, o usuário pedia
    um modelo, recebia outro, e nem a resposta nem o stream registravam a troca."""
    r = CrewRunner(provider=StubProvider(), phase_models={"1": "provider-que-nao-existe:x"})
    with pytest.raises(Exception):
        r._provider_for("1")
    # a fase SEM override continua no provider injetado (isso não é substituição)
    assert isinstance(r._provider_for("2"), StubProvider)
