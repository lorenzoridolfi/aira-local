"""Registro em memória do estado vivo da sessão — PREF-05, PROG-07.

Duas coisas moram aqui e nenhuma delas justifica ir ao banco durante a run:

  · o modo HITL, que a thread lê a cada gate (era um `db_call` por gate);
  · o último `plan`/`progress`, que o gerador SSE usa no catch-up de quem conecta no
    meio (progresso é transitório por decisão — não vira linha em tabela).

⚠ Quem CRIA a entrada é a rota, não o worker. Isso fecha a corrida em que um
`PATCH /hitl` chega entre "o worker leu o modo" e "o worker registrou o modo": a thread
só lê. O teste `test_patch_entre_start_e_leitura_da_thread_nao_se_perde` é essa garantia.
"""

from __future__ import annotations

import threading

import pytest

import session_live


@pytest.fixture(autouse=True)
def limpa_registro():
    """Estado de módulo: cada teste começa e termina sem resíduo."""
    session_live.reset()
    yield
    session_live.reset()


def test_modo_vem_do_registro_e_o_default_cobre_sessao_desconhecida():
    assert session_live.get_hitl("nunca-vista", default=False) is False
    assert session_live.get_hitl("nunca-vista", default=True) is True

    session_live.start("ab12", hitl=True)
    assert session_live.get_hitl("ab12", default=False) is True


def test_patch_troca_o_modo_ao_vivo():
    """`PATCH /hitl` com a sessão rodando: vale a partir do próximo gate."""
    session_live.start("ab12", hitl=False)
    session_live.set_hitl("ab12", True)
    assert session_live.get_hitl("ab12", default=False) is True


def test_patch_entre_start_e_leitura_da_thread_nao_se_perde():
    """A corrida que motivou o desenho: a rota registra ANTES da thread existir, então
    um PATCH que chegue enquanto o worker ainda está subindo já está no registro quando
    a thread finalmente lê. Se quem registrasse fosse o worker, este update sumiria."""
    session_live.start("ab12", hitl=False)   # rota, antes de abrir a thread
    session_live.set_hitl("ab12", True)      # PATCH chega enquanto o worker sobe
    # thread lê só agora
    assert session_live.get_hitl("ab12", default=False) is True


def test_patch_em_sessao_sem_entrada_nao_levanta():
    """Sessão já encerrada: o PATCH ainda grava no banco (fora daqui) e aqui é no-op."""
    session_live.set_hitl("fantasma", True)
    assert session_live.get_hitl("fantasma", default=False) is False


def test_snapshot_devolve_plan_e_progress_para_o_catch_up():
    session_live.start("ab12", hitl=False)
    assert session_live.snapshot("ab12") == {"plan": None, "progress": None}

    plano = {"session_id": "ab12", "total": 2, "phases": []}
    andamento = {"phase_id": "1", "index": 1, "total": 2, "status": "running"}
    session_live.set_plan("ab12", plano)
    session_live.set_progress("ab12", andamento)

    snap = session_live.snapshot("ab12")
    assert snap == {"plan": plano, "progress": andamento}


def test_snapshot_de_sessao_desconhecida_e_none():
    """O catch-up precisa distinguir 'sem progresso ainda' de 'sessão não está viva'."""
    assert session_live.snapshot("fantasma") is None


def test_progress_guarda_apenas_o_ULTIMO():
    """O catch-up manda um progresso, não um histórico."""
    session_live.start("ab12", hitl=False)
    session_live.set_progress("ab12", {"index": 1})
    session_live.set_progress("ab12", {"index": 2})
    assert session_live.snapshot("ab12")["progress"] == {"index": 2}


def test_end_limpa_e_e_idempotente():
    session_live.start("ab12", hitl=True)
    session_live.end("ab12")
    assert session_live.snapshot("ab12") is None
    assert session_live.get_hitl("ab12", default=False) is False
    session_live.end("ab12")  # segunda vez não pode levantar
    session_live.end("nunca-vista")


def test_sessoes_nao_se_misturam():
    session_live.start("aaa", hitl=True)
    session_live.start("bbb", hitl=False)
    session_live.set_progress("aaa", {"index": 7})

    assert session_live.get_hitl("aaa", default=False) is True
    assert session_live.get_hitl("bbb", default=True) is False
    assert session_live.snapshot("bbb")["progress"] is None

    session_live.end("aaa")
    assert session_live.snapshot("bbb") is not None, "encerrar uma não pode derrubar a outra"


def test_escrita_e_leitura_concorrentes_nao_corrompem():
    """O worker escreve progresso enquanto o gerador SSE lê o snapshot e o PATCH troca o
    modo. Três threads, sem lock do lado do chamador: o módulo tem de bastar."""
    session_live.start("ab12", hitl=False)
    erros: list[BaseException] = []

    def escreve():
        try:
            for i in range(500):
                session_live.set_progress("ab12", {"index": i})
        except BaseException as exc:  # noqa: BLE001 — o teste é justamente pegar qualquer uma
            erros.append(exc)

    def le():
        try:
            for _ in range(500):
                snap = session_live.snapshot("ab12")
                assert snap is None or "progress" in snap
        except BaseException as exc:  # noqa: BLE001
            erros.append(exc)

    def alterna():
        try:
            for i in range(500):
                session_live.set_hitl("ab12", i % 2 == 0)
        except BaseException as exc:  # noqa: BLE001
            erros.append(exc)

    threads = [threading.Thread(target=f) for f in (escreve, le, alterna)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert not erros, f"acesso concorrente levantou: {erros}"
    assert session_live.snapshot("ab12")["progress"] == {"index": 499}
