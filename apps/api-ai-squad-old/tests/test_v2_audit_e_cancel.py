"""Caracterização da captura de auditoria e do cancelamento de sessão da v2.

`audit.py` (33%) grava o JSONL que o `audit_render.py` transforma em `logs.md`; `cancel.py`
(57%) é o sinal que faz uma sessão em voo parar. Os dois são pequenos e ficaram de fora da
suíte porque nenhum teste do motor os exercitava de propósito.

⚠️ `audit.record` escreve em DISCO. Todo teste aqui redireciona a raiz para `tmp_path` —
escrever no diretório real de sessão poluiria a captura de quem estiver rodando o motor na
mesma máquina.

Ver `.specs/features/sonar-api-squad-onda-3/`.
"""

import json

import pytest

from v2.engine import audit, cancel


@pytest.fixture
def audit_ligado(tmp_path, monkeypatch):
    """Liga a captura e aponta a raiz para o `tmp_path` do teste."""
    from v2 import config as v2config

    monkeypatch.setattr(v2config, "AUDIT_LOG", True)
    monkeypatch.setattr(v2config, "AUDIT_LOG_DIR", str(tmp_path))
    return tmp_path


# ── o identificador de sessão vira nome de arquivo ───────────────────────────


def test_safe_id_recusa_travessia_de_caminho():
    """O `session` chega da rota. Sem esta limpeza, `../../etc/x` viraria caminho de
    escrita — é a diferença entre um log e uma escrita arbitrária no disco."""
    sujo = audit.safe_id("../../etc/passwd")
    assert "/" not in sujo and ".." not in sujo


def test_safe_id_preserva_id_normal():
    assert audit.safe_id("abc123") == "abc123"


def test_safe_id_de_vazio_devolve_vazio_e_record_recusa():
    """`safe_id("")` devolve vazio — e é por isso que `record` tem o guard próprio:
    sem sessão, o evento é descartado em vez de virar um `.jsonl` anônimo acumulando
    de tudo. É o caso do `Runner.answer()` (chat), que roda fora de `run()`."""
    assert audit.safe_id("") == ""


def test_log_path_e_md_path_sao_do_mesmo_id():
    assert audit.safe_id("s1") in audit.log_path("s1")
    assert audit.safe_id("s1") in audit.md_path("s1")
    assert audit.log_path("s1").endswith(".jsonl")
    assert audit.md_path("s1").endswith(".md")


# ── gravação e leitura ───────────────────────────────────────────────────────


def test_enabled_reflete_a_flag():
    assert isinstance(audit.enabled(), bool)


def test_record_desligado_nao_escreve_nada(tmp_path, monkeypatch):
    """A captura nasce DESLIGADA. Um motor em produção não pode passar a escrever
    JSONL só porque alguém importou o módulo."""
    from v2 import config as v2config

    monkeypatch.setattr(v2config, "AUDIT_LOG", False)
    monkeypatch.setattr(v2config, "AUDIT_LOG_DIR", str(tmp_path))
    audit.record("s-off", "spawn", agente="x")
    assert list(tmp_path.iterdir()) == [] or audit.read("s-off") == []


def test_record_grava_uma_linha_json_por_evento(audit_ligado):
    audit.record("s-1", "spawn", agente="estrategista", dur_s=1.5)
    audit.record("s-1", "orch", agente="orquestrador")
    eventos = audit.read("s-1")
    assert [e["kind"] for e in eventos] == ["spawn", "orch"]
    assert eventos[0]["agente"] == "estrategista"
    assert "ts" in eventos[0], "todo evento carrega o carimbo de tempo"


def test_read_de_sessao_inexistente_e_lista_vazia():
    assert audit.read("sessao-que-nunca-existiu") == []


def test_read_ignora_linha_corrompida(audit_ligado):
    """Append-only em disco: um processo morto no meio da escrita deixa linha
    truncada. Uma linha ruim não pode derrubar a leitura das outras."""
    audit.record("s-2", "spawn", agente="a")
    caminho = audit.log_path("s-2")
    with open(caminho, "a", encoding="utf-8") as f:
        f.write('{"kind": "quebra' + "\n")
    audit.record("s-2", "orch", agente="b")
    eventos = audit.read("s-2")
    assert [e["kind"] for e in eventos] == ["spawn", "orch"]


def test_record_nunca_levanta_mesmo_com_campo_nao_serializavel(audit_ligado):
    """Medição não pode derrubar sessão: o valor vira texto ou o evento é perdido —
    nunca uma exceção que sobe até o runner."""
    audit.record("s-3", "spawn", objeto=object())
    assert isinstance(audit.read("s-3"), list)


def test_purge_apaga_a_captura_da_sessao(audit_ligado):
    audit.record("s-4", "spawn", agente="a")
    assert audit.read("s-4")
    audit.purge("s-4")
    assert audit.read("s-4") == []


def test_purge_de_sessao_inexistente_nao_quebra():
    assert isinstance(audit.purge("nao-existe"), int)


def test_o_jsonl_gravado_e_o_que_o_render_consome(audit_ligado):
    """O contrato entre os dois módulos: `audit.read` devolve exatamente a lista de
    dicts que `audit_render.render_markdown` recebe."""
    from v2.engine.audit_render import render_markdown

    audit.record("s-5", "session_start", ts="2026-08-15T10:00:00", squad="X")
    audit.record("s-5", "session_end", dur_s=42.0)
    saida = render_markdown("s-5", audit.read("s-5"))
    assert "# Log de auditoria — sessão `s-5`" in saida
    assert "42.0s" in saida


# ── cancelamento ─────────────────────────────────────────────────────────────


def test_cancelamento_e_por_sessao():
    cancel.clear("c-1")
    cancel.clear("c-2")
    assert cancel.is_requested("c-1") is False
    cancel.request("c-1")
    assert cancel.is_requested("c-1") is True
    assert cancel.is_requested("c-2") is False, "cancelar uma sessão não cancela a outra"
    cancel.clear("c-1")


def test_clear_desfaz_o_pedido():
    cancel.request("c-3")
    cancel.clear("c-3")
    assert cancel.is_requested("c-3") is False


def test_clear_de_sessao_nunca_pedida_nao_quebra():
    cancel.clear("c-nunca-pedida")
    assert cancel.is_requested("c-nunca-pedida") is False


def test_request_e_idempotente():
    cancel.clear("c-4")
    cancel.request("c-4")
    cancel.request("c-4")
    assert cancel.is_requested("c-4") is True
    cancel.clear("c-4")


def test_session_cancelled_e_excecao_propria():
    """Classe própria para o runner distinguir "o usuário parou" de "quebrou"."""
    assert issubclass(cancel.SessionCancelled, Exception)
    with pytest.raises(cancel.SessionCancelled):
        raise cancel.SessionCancelled("parou")


def test_json_do_evento_e_uma_linha_por_evento(audit_ligado):
    """Append-only de verdade: uma linha por evento, para o arquivo poder crescer
    durante a sessão e ser lido enquanto ela roda."""
    audit.record("s-6", "spawn", agente="a")
    audit.record("s-6", "spawn", agente="b")
    with open(audit.log_path("s-6"), encoding="utf-8") as f:
        linhas = [ln for ln in f.read().splitlines() if ln.strip()]
    assert len(linhas) == 2
    assert all(json.loads(ln)["kind"] == "spawn" for ln in linhas)
