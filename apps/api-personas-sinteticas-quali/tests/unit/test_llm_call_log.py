"""Unit da gravação do log de chamadas: entrada, recorder e adapter SQL (PRL-01..05)."""

import asyncio
import logging

from personas_sinteticas_quali.adapters.llm.call_log import (
    LlmCallRecorder,
    montar_entrada,
    texto_do_erro,
)
from personas_sinteticas_quali.adapters.persistence.llm_call_log import SqlLlmCallLog
from personas_sinteticas_quali.application.llm_usage_context import (
    OP_PERSONA_SUMMARY,
    generation_usage_scope,
    llm_call_persona,
    llm_call_scope,
    llm_operation_scope,
)
from personas_sinteticas_quali.ports.llm import UNSCOPED, render_prompt

_MSGS = [
    {"role": "system", "content": "Você é um gerador.\n"},
    {"role": "user", "content": "Gere  a persona"},
]


def _entrada(**kw):
    base = dict(request_meta={"mode": "chat"}, latency_ms=12, model="gpt-x", output={"text": "ok"})
    base.update(kw)
    return montar_entrada(_MSGS, **base)


# --- render_prompt / montar_entrada ------------------------------------------


def test_render_prompt_preserva_conteudo_e_ordem():
    assert render_prompt(_MSGS) == "### system\nVocê é um gerador.\n\n\n### user\nGere  a persona"
    assert render_prompt([{"role": "user", "content": [{"type": "text"}]}]) == (
        '### user\n[{"type": "text"}]'
    )


def test_entrada_com_contexto_completo():
    with (
        generation_usage_scope("t1", "u1", "c1"),
        llm_operation_scope(OP_PERSONA_SUMMARY),
        llm_call_scope(user_name="Ana", grupo_id="g1"),
        llm_call_persona("p1", "persona 1/2 · Bia"),
    ):
        entry = _entrada()
    assert (entry.tenant_id, entry.user_id, entry.correlation_id) == ("t1", "u1", "c1")
    assert entry.operation == OP_PERSONA_SUMMARY
    assert entry.purpose == "Resumir a persona — persona 1/2 · Bia"
    assert (entry.user_name, entry.grupo_id, entry.persona_id) == ("Ana", "g1", "p1")
    assert entry.status == "ok" and entry.error is None
    assert entry.input == _MSGS and entry.prompt == render_prompt(_MSGS)
    assert entry.created_at.tzinfo is not None


def test_entrada_sem_contexto_vai_como_unscoped():
    entry = _entrada()
    assert entry.tenant_id == UNSCOPED
    assert entry.operation == "unknown"
    assert entry.purpose == "Chamada unknown"
    assert entry.user_id is None and entry.grupo_id is None


def test_entrada_de_erro_sem_saida_e_com_classe():
    entry = _entrada(exc=ValueError("x" * 900))
    assert entry.status == "error"
    assert entry.output is None
    assert entry.error.startswith("ValueError: ")
    assert len(entry.error) == 500
    assert texto_do_erro(RuntimeError("boom")) == "RuntimeError: boom"


# --- LlmCallRecorder ---------------------------------------------------------


class _LogFake:
    def __init__(self, falhar=False, atraso=0.0):
        self.gravadas = []
        self._falhar = falhar
        self._atraso = atraso

    async def record(self, entry):
        await asyncio.sleep(self._atraso)
        if self._falhar:
            raise RuntimeError("banco fora com segredo no texto")
        self.gravadas.append(entry)


async def test_recorder_agenda_sem_esperar_e_drena():
    log = _LogFake(atraso=0.01)
    recorder = LlmCallRecorder(log)
    recorder.schedule(_entrada())
    recorder.schedule(_entrada())
    assert log.gravadas == []  # agendado, não esperado
    await recorder.drain()
    assert len(log.gravadas) == 2
    await recorder.drain()  # idempotente


async def test_recorder_fail_open_loga_so_o_tipo(caplog):
    recorder = LlmCallRecorder(_LogFake(falhar=True))
    with caplog.at_level(logging.WARNING, logger="personas_sinteticas_quali.llm_call"):
        recorder.schedule(_entrada())
        await recorder.drain()
    assert "llm_call_log_failed error_type=RuntimeError" in caplog.text
    assert "segredo" not in caplog.text


def test_recorder_sem_loop_nao_levanta(caplog):
    recorder = LlmCallRecorder(_LogFake())
    with caplog.at_level(logging.WARNING, logger="personas_sinteticas_quali.llm_call"):
        recorder.schedule(_entrada())  # fora de loop: create_task falha
    assert "llm_call_log_failed" in caplog.text


# --- SqlLlmCallLog -----------------------------------------------------------


class _SessaoFake:
    def __init__(self, registro):
        self._registro = registro

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def execute(self, stmt):
        self._registro["params"] = stmt.compile().params

    async def commit(self):
        self._registro["commit"] = True


async def test_sql_log_saneia_nul_e_commita():
    registro = {}
    log = SqlLlmCallLog(lambda: (lambda: _SessaoFake(registro)))
    entry = montar_entrada(
        [{"role": "user", "content": "a\x00b"}],
        request_meta={"mode": "chat"},
        latency_ms=1,
        model="m",
        output={"text": "x\x00y"},
    )
    await log.record(entry)
    params = registro["params"]
    assert registro["commit"] is True
    assert params["input"] == [{"role": "user", "content": "ab"}]
    assert params["prompt"] == "### user\nab"
    assert params["output"] == {"text": "xy"}
    assert params["status"] == "ok"
