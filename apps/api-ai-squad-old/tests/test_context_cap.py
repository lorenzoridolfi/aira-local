"""Truncagem do contexto enviado ao Groq (evita 413 no free tier)."""

import config
from engine.runner import _cap, _cap_context


def test_cap_passthrough_quando_cabe():
    assert _cap("curto", 100) == "curto"
    assert _cap("", 10) == ""


def test_cap_trunca_e_marca():
    out = _cap("x" * 5000, 100)
    assert len(out) < 5000
    assert out.startswith("x")  # preserva o início
    assert "truncado" in out


def test_cap_context_respeita_teto_total():
    # 8 seções grandes → bem acima do teto; deve voltar bounded.
    big = "".join(f"\n## Fase {i}\n" + ("y" * 6000) for i in range(8))
    out = _cap_context(big)
    assert len(out) <= config.ORCH_CONTEXT_MAX_CHARS + 200  # + marcador
    assert "## Fase 0" in out  # início preservado


def test_cap_context_capa_cada_secao():
    # Uma seção gigante única deve ser capada pela regra de seção.
    one = "\n## Única\n" + ("z" * 50000)
    out = _cap_context(one)
    assert len(out) <= config.ORCH_CONTEXT_MAX_CHARS + 200
