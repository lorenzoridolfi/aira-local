"""Unit de `application.geracao.progress` — pesos e cálculo de progresso."""

from personas_sinteticas_quali.application.geracao.progress import (
    ETAPAS_ARQUIVO,
    ETAPAS_PADRAO,
    _ETAPAS_SEM_PERFIS,
    calcular_progresso,
    evento_concluido,
)


def test_pesos_somam_esperado():
    assert sum(p for _, _, p in ETAPAS_PADRAO) == 100
    assert sum(p for _, _, p in ETAPAS_ARQUIVO) == 100
    assert sum(p for _, _, p in _ETAPAS_SEM_PERFIS) == 92  # 100 - peso de "perfis" (8)


def test_progresso_inicial_zero():
    ev = calcular_progresso(0, 2, "perfis")
    assert ev["tipo"] == "progresso"
    assert ev["etapa"] == "perfis"
    assert ev["progresso_percentual"] == 0.0
    assert ev["total_sub_etapas"] == len(ETAPAS_PADRAO)


def test_progresso_monotonico_e_teto():
    p1 = calcular_progresso(0, 2, "voz")["progresso_percentual"]
    p2 = calcular_progresso(1, 2, "voz")["progresso_percentual"]
    assert p2 > p1
    # além do fim → teto 99.9
    ev = calcular_progresso(2, 2, "prompt")
    assert ev["progresso_percentual"] == 99.9


def test_sub_etapa_desconhecida_fallback():
    ev = calcular_progresso(0, 2, "inexistente")
    assert ev["sub_etapa_atual"] == 0
    assert ev["sub_etapa_label"] == "inexistente"


def test_modo_arquivo_e_skip_perfis():
    assert calcular_progresso(0, 1, "narrativa", modo_arquivo=True)["total_sub_etapas"] == len(ETAPAS_ARQUIVO)
    assert calcular_progresso(0, 1, "voz", skip_perfis=True)["total_sub_etapas"] == len(_ETAPAS_SEM_PERFIS)


def test_evento_concluido():
    ev = evento_concluido([{"id": "1"}, {"id": "2"}], 2)
    assert ev["tipo"] == "concluido"
    assert ev["progresso_percentual"] == 100
    assert ev["quantidade"] == 2
    assert len(ev["personas"]) == 2
