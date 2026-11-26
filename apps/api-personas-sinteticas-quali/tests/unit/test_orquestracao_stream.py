"""Unit do OrquestracaoStreamService — Redis → eventos SSE (ROLL-08/17).

Os fakes devolvem TUDO como string, fielmente ao que `RedisJobStore.buscar_status`
entrega (hash do Redis decodificado). Modelar `total_personas`/`pendentes` como int
aqui esconderia uma classe inteira de bug de conversão.
"""

import json

from personas_sinteticas_quali.application.orquestracao_stream_service import (
    OrquestracaoStreamService,
)


class _JobStoreRoteirizado:
    """Devolve um snapshot por chamada; o último se repete."""

    def __init__(self, snapshots):
        self._snapshots = list(snapshots)
        self.chamadas = 0

    async def buscar_status(self, job_id):
        self.chamadas += 1
        indice = min(self.chamadas - 1, len(self._snapshots) - 1)
        return self._snapshots[indice]


def _meta(status, total, pendentes, personas, **extra):
    return {
        "status": status,
        "total_personas": str(total),
        "pendentes": str(pendentes),
        "job_id": "j1",
        "personas": personas,
        **extra,
    }


def _persona(status, sub_etapa="", nome="", mensagem_erro=""):
    return {
        "status": status,
        "sub_etapa": sub_etapa,
        "nome": nome,
        "mensagem_erro": mensagem_erro,
        "progresso_percentual": "0",
    }


async def _coletar(store, poll=0):
    svc = OrquestracaoStreamService(store, poll_seconds=poll)
    eventos = []
    async for chunk in svc.stream("j1"):
        assert chunk.startswith("data: ") and chunk.endswith("\n\n")
        eventos.append(json.loads(chunk[len("data: ") :]))
    return eventos


async def test_sequencia_planejado_ate_concluido_emite_terminal():
    store = _JobStoreRoteirizado(
        [
            _meta("planejado", 2, 2, [_persona("pendente"), _persona("pendente")]),
            _meta("planejado", 2, 1, [_persona("em_andamento", "narrativa", "Ana"), _persona("pendente")]),
            _meta("concluido", 2, 0, [_persona("concluido", "prompt", "Ana"), _persona("concluido", "prompt", "Bia")]),
        ]
    )
    eventos = await _coletar(store)
    assert eventos[0]["tipo"] == "progresso"
    assert eventos[-1]["tipo"] == "concluido"
    assert eventos[-1]["quantidade"] == 2
    assert [e["tipo"] for e in eventos].count("concluido") == 1


async def test_progresso_avanca_com_a_sub_etapa():
    """Duas personas, uma avançando: o percentual tem de subir de tick para tick."""
    store = _JobStoreRoteirizado(
        [
            _meta("planejado", 2, 2, [_persona("em_andamento", "voz", "Ana"), _persona("pendente")]),
            _meta("planejado", 2, 2, [_persona("em_andamento", "resumo", "Ana"), _persona("pendente")]),
            _meta("concluido", 2, 0, [_persona("concluido"), _persona("concluido")]),
        ]
    )
    eventos = await _coletar(store)
    progressos = [e for e in eventos if e["tipo"] == "progresso"]
    assert progressos[1]["progresso_percentual"] > progressos[0]["progresso_percentual"]
    # 2 personas × 8 etapas do ETAPAS_PADRAO
    assert progressos[0]["total_etapas"] == 16
    # perfis (2) + 1 sub-etapa concluída de Ana ("voz")
    assert progressos[0]["etapa_global_atual"] == 3


async def test_job_em_erro_emite_evento_erro_com_mensagem():
    store = _JobStoreRoteirizado(
        [_meta("erro", 3, 3, [], mensagem_erro="LLM devolveu 2 de 3 perfis")]
    )
    eventos = await _coletar(store)
    assert eventos == [{"tipo": "erro", "mensagem": "LLM devolveu 2 de 3 perfis"}]


async def test_pendentes_negativo_e_tratado_como_terminal():
    """HINCRBY não tem clamp: uma invocação duplicada leva `pendentes` a negativo.
    Esperar `== 0` prenderia o stream para sempre."""
    store = _JobStoreRoteirizado(
        [_meta("planejado", 1, -1, [_persona("concluido", "prompt", "Ana")])]
    )
    eventos = await _coletar(store)
    assert eventos[-1]["tipo"] == "concluido"


async def test_chave_expirada_no_meio_encerra_com_erro():
    store = _JobStoreRoteirizado(
        [
            _meta("planejado", 2, 2, [_persona("em_andamento", "voz"), _persona("pendente")]),
            None,
        ]
    )
    eventos = await _coletar(store)
    assert eventos[0]["tipo"] == "progresso"
    assert eventos[-1]["tipo"] == "erro"
    assert "expirado" in eventos[-1]["mensagem"].lower()


async def test_sem_sub_etapa_progresso_e_por_persona():
    """Antes de ROLL-16 a lambda não grava `sub_etapa`; o stream degrada sem quebrar."""
    store = _JobStoreRoteirizado(
        [
            _meta("planejado", 4, 2, [
                _persona("concluido", nome="Ana"), _persona("concluido", nome="Bia"),
                _persona("em_andamento"), _persona("pendente"),
            ]),
            _meta("concluido", 4, 0, [_persona("concluido")] * 4),
        ]
    )
    eventos = await _coletar(store)
    progresso = eventos[0]
    # perfis (4) + 2 personas concluídas × 7 sub-etapas = 18 de 32
    assert progresso["etapa_global_atual"] == 18
    assert progresso["total_etapas"] == 32


async def test_terminal_informa_contagem_de_falhas():
    """ROLL-17: sem isto, 7 falhas de 10 somem do relato final."""
    store = _JobStoreRoteirizado(
        [_meta("concluido", 3, 0, [
            _persona("concluido", nome="Ana"),
            _persona("erro", mensagem_erro="RateLimitError: 429"),
            _persona("erro", mensagem_erro="RateLimitError: 429"),
        ])]
    )
    eventos = await _coletar(store)
    terminal = eventos[-1]
    assert terminal["tipo"] == "concluido"
    assert terminal["quantidade"] == 1
    assert terminal["falhas"] == 2
    assert "2 falharam" in terminal["mensagem"]


async def test_estado_inalterado_nao_reemite_evento():
    store = _JobStoreRoteirizado(
        [
            _meta("planejado", 1, 1, [_persona("em_andamento", "voz", "Ana")]),
            _meta("planejado", 1, 1, [_persona("em_andamento", "voz", "Ana")]),
            _meta("concluido", 1, 0, [_persona("concluido", "prompt", "Ana")]),
        ]
    )
    eventos = await _coletar(store)
    progressos = [e for e in eventos if e["tipo"] == "progresso"]
    assert len(progressos) == 2  # o tick repetido não gera evento novo
