"""
Histórico de execução de uma sessão — o que aconteceu, quando e quanto demorou.

Uma execução de `_run_session` produz UM registro, emitido como uma linha JSON no log ao
final (CloudWatch). Não há tabela, não há endpoint: o destino é o log e só.

Forma:
  · fila (`queue.Queue`) + UMA thread consumidora por execução. O caminho quente — que com
    `CREW_MAX_WORKERS > 1` são N threads de spawn escrevendo ao mesmo tempo — só faz `put`
    e segue. Agregação e serialização acontecem fora dele.
  · o registro é emitido em TODOS os desfechos (done, error, pausa em gate, exceção), pelo
    `finally` de quem o criou.

A métrica que dá sentido ao módulo é `parallel_ratio` = soma das durações das chamadas ÷
tempo de parede. Vale ~1.0 quando tudo roda em fila; numa fase de N lentes com N workers
tende a N. É por ela que se prova (ou refuta) que `CREW_MAX_WORKERS` está paralelizando.

⚠ NADA de conteúdo entra aqui. Nem prompt, nem resposta, nem desafio, nem persona, nem
dossiê. Só tamanhos e contagens. O que se mede é a execução, não o que ela escreveu.
Provider e modelo ENTRAM: isto é auditoria, e log é destino legítimo dela (o mesmo
raciocínio que mantém `models_effective` persistido e fora da resposta HTTP).
"""

from __future__ import annotations

import itertools
import json
import logging
import queue
import threading
import time
import uuid
from contextlib import contextmanager
from datetime import datetime
from typing import Any, Optional

import config

# Logger dedicado: dá um filtro estável no CloudWatch Insights sem depender do texto.
logger = logging.getLogger("crew.trace")

# Limite de um evento do CloudWatch Logs é 256 KB. Sem conteúdo, uma sessão de ~30
# chamadas fica na casa dos KB — esta guarda é rede de segurança, não o caso normal.
_MAX_PAYLOAD_BYTES = 200_000
# Espera pela thread coletora no encerramento. Estourar vira warning, nunca travar a
# thread da sessão (que ainda precisa liberar a vaga do gate de concorrência).
_JOIN_TIMEOUT = 5.0
# Mensagem de erro do provider pode ser longa e conter endpoint/deployment. No log é
# aceitável; truncada, para não inflar o evento.
_ERROR_MAX_CHARS = 300

# Fases sintéticas da cauda: o entregável e o quality-gate não são fases da receita, mas
# são chamadas de LLM dentro da sessão e custam tempo. Aparecem como fase própria para
# que o `parallel_ratio` do fan-out de fragmentos seja visível.
PHASE_DELIVERABLE = "__deliverable__"
PHASE_QUALITY_GATE = "__quality_gate__"


def _now_iso() -> str:
    return datetime.now().isoformat(timespec="milliseconds")


def _ms(t0: float) -> int:
    return int((time.perf_counter() - t0) * 1000)


def _trunc_error(exc: BaseException) -> str:
    return f"{type(exc).__name__}: {exc}"[:_ERROR_MAX_CHARS]


def _ratio(sum_ms: int, wall_ms: int) -> Optional[float]:
    """Paralelismo efetivo. Parede zero (chamada instantânea, típico do stub) não vira
    divisão por zero nem um número inventado: vira None."""
    if not wall_ms:
        return None
    return round(sum_ms / wall_ms, 2)


class CallRecord:
    """Handle cedido pelo `RunTrace.call(...)`. O call site preenche os tamanhos e, no
    fail-soft, marca a falha. Só aceita NÚMEROS de caracteres — nunca o texto."""

    def __init__(self, seq: int, kind: str, phase_id: str, phase_name: str, primitive: str,
                 agent_slug: Optional[str], agent_name: Optional[str], role: Optional[str],
                 round_name: Optional[str], provider: Optional[str], model: Optional[str]):
        self.seq = seq
        self.kind = kind
        self.phase_id = phase_id
        self.phase_name = phase_name
        self.primitive = primitive
        self.agent_slug = agent_slug
        self.agent_name = agent_name
        self.role = role
        self.round_name = round_name
        self.provider = provider
        self.model = model
        self.prompt_chars: Optional[int] = None
        self.response_chars: Optional[int] = None
        self.prompt_tokens: Optional[int] = None
        self.completion_tokens: Optional[int] = None
        self.ok = True
        self.error: Optional[str] = None

    def on_usage(self, usage: dict) -> None:
        """Callback para passar ao `provider.complete(on_usage=...)`."""
        self.prompt_tokens = usage.get("prompt_tokens")
        self.completion_tokens = usage.get("completion_tokens")

    def fail(self, exc: BaseException) -> None:
        """Marca a chamada como falha. Existe porque os call sites do runner são
        fail-soft: eles engolem a exceção e devolvem texto de indisponibilidade, então o
        context manager sozinho nunca a veria."""
        self.ok = False
        self.error = _trunc_error(exc)

    def as_dict(self, started_at: str, duration_ms: int) -> dict:
        return {
            "seq": self.seq,
            "kind": self.kind,
            "phase_id": self.phase_id,
            "phase_name": self.phase_name,
            "primitive": self.primitive,
            "agent_slug": self.agent_slug,
            "agent_name": self.agent_name,
            "role": self.role,
            "round": self.round_name,
            "provider": self.provider,
            "model": self.model,
            "started_at": started_at,
            "duration_ms": duration_ms,
            "ok": self.ok,
            "error": self.error,
            "prompt_chars": self.prompt_chars,
            "response_chars": self.response_chars,
            "prompt_tokens": self.prompt_tokens,
            "completion_tokens": self.completion_tokens,
            "thread": threading.current_thread().name,
        }


class RunTrace:
    """Coletor de uma execução. Criado no início de `_run_session`, encerrado no
    `finally` dela."""

    def __init__(self, *, session_id: str, squad_slug: str = "", recipe: str = "",
                 resume: bool = False, interactive: bool = False,
                 resumed_from_phases: int = 0, tenant_id: str = ""):
        self.trace_id = uuid.uuid4().hex[:12]
        self.session_id = session_id
        self._seq = itertools.count(1)
        self._started = time.perf_counter()
        self._envelope = {
            "evt": "run_trace",
            "trace_id": self.trace_id,
            "session_id": session_id,
            # De qual cliente é esta execução. RECEBIDO da rota, e não resolvido aqui: o
            # trace nasce dentro da thread do worker, que não tem `Request` — o tenant já
            # foi decidido na borda, e reabrir essa decisão aqui criaria uma segunda fonte
            # de verdade para a mesma pergunta.
            #
            # ⚠ SÓ O IDENTIFICADOR. Nada de nome de cliente, email ou o texto do desafio:
            # o trace vai para o log, e log é onde vazamento de dado de cliente vira
            # permanente. `test_trace_no_leak.py` afirma isso.
            "tenant_id": tenant_id,
            "squad_slug": squad_slug,
            "recipe": recipe,
            "resume": resume,
            "resumed_from_phases": resumed_from_phases,
            "interactive": interactive,
            "started_at": _now_iso(),
        }
        self._q: queue.Queue = queue.Queue()
        self._calls: list[dict] = []
        self._phases: list[dict] = []
        self._finished = False
        self._lock = threading.Lock()
        self._thread = threading.Thread(
            target=self._consume, name=f"trace-{session_id}", daemon=True
        )
        self._thread.start()

    def describe(self, **fields) -> None:
        """Completa o envelope com o que só se sabe depois de carregar a receita (nome do
        time e da receita). Chamado do início do `run()`, antes de qualquer fase."""
        self._envelope.update({k: v for k, v in fields.items() if v})

    # ── produtor (roda nas threads da sessão e dos spawns) ───────────────────

    def _put(self, item: tuple[str, Any]) -> None:
        """Enfileira sem nunca levantar: telemetria não derruba sessão."""
        try:
            self._q.put_nowait(item)
        except Exception:  # noqa: BLE001
            logger.warning("[trace %s] evento descartado", self.trace_id, exc_info=True)

    @contextmanager
    def call(self, kind: str, *, phase_id: str = "", phase_name: str = "",
             primitive: str = "", agent_slug: Optional[str] = None,
             agent_name: Optional[str] = None, role: Optional[str] = None,
             round_name: Optional[str] = None, provider: Optional[str] = None,
             model: Optional[str] = None):
        """Cronometra UMA chamada de LLM. `kind`: spawn | round-robin | orchestrator |
        synth-fragment | quality-gate."""
        rec = CallRecord(
            next(self._seq), kind, phase_id, phase_name, primitive,
            agent_slug, agent_name, role, round_name, provider, model,
        )
        started_at = _now_iso()
        t0 = time.perf_counter()
        try:
            yield rec
        except BaseException as exc:  # noqa: BLE001 — rede de segurança do call site
            rec.fail(exc)
            raise
        finally:
            self._put(("call", rec.as_dict(started_at, _ms(t0))))

    @contextmanager
    def phase(self, phase_id: str, *, name: str = "", primitive: str = "",
              gate: Optional[str] = None):
        """Cronometra uma fase (tempo de PAREDE — é o denominador do parallel_ratio)."""
        started_at = _now_iso()
        t0 = time.perf_counter()
        rec: dict = {
            "phase_id": phase_id, "name": name, "primitive": primitive, "gate": gate,
            "skipped": False, "started_at": started_at,
        }
        try:
            yield rec
        finally:
            rec["duration_ms"] = _ms(t0)
            self._put(("phase", rec))

    def skipped_phase(self, phase_id: str, name: str = "") -> None:
        """Fase pulada na retomada de gate: entra no histórico como pulada, para o
        registro do segmento não parecer uma receita mais curta do que é."""
        self._put(("phase", {
            "phase_id": phase_id, "name": name, "skipped": True, "duration_ms": 0,
            "started_at": _now_iso(),
        }))

    def finish(self, outcome: str, *, degraded: Optional[bool] = None,
               panel_ok: Optional[int] = None, panel_total: Optional[int] = None,
               models_effective: Optional[dict] = None, error: Optional[str] = None) -> None:
        """Encerra e emite. Idempotente: chamar duas vezes não emite dois registros."""
        with self._lock:
            if self._finished:
                return
            self._finished = True
        self._envelope.update(
            outcome=outcome,
            ended_at=_now_iso(),
            wall_ms=_ms(self._started),
            degraded=degraded,
            panel_ok=panel_ok,
            panel_total=panel_total,
            models_effective=models_effective,
            error=(error or "")[:_ERROR_MAX_CHARS] or None,
            config=_config_snapshot(),
        )
        self._put(("finish", None))
        self._thread.join(timeout=_JOIN_TIMEOUT)
        if self._thread.is_alive():
            logger.warning(
                "[trace %s] coletor não encerrou em %.0fs; histórico da sessão %s perdido",
                self.trace_id, _JOIN_TIMEOUT, self.session_id,
            )

    # ── consumidor (a thread) ───────────────────────────────────────────────

    def _consume(self) -> None:
        while True:
            try:
                kind, payload = self._q.get()
            except Exception:  # noqa: BLE001
                logger.warning("[trace] coletor abortou", exc_info=True)
                return
            if kind == "finish":
                break
            if kind == "call":
                self._calls.append(payload)
            elif kind == "phase":
                self._phases.append(payload)
        try:
            self._emit()
        except Exception:  # noqa: BLE001 — o histórico é o último a poder quebrar algo
            logger.warning("[trace] falha ao emitir o histórico", exc_info=True)

    def _emit(self) -> None:
        by_phase: dict[str, list[dict]] = {}
        for c in self._calls:
            by_phase.setdefault(c["phase_id"], []).append(c)

        phases = []
        for p in self._phases:
            calls = by_phase.get(p["phase_id"], [])
            sum_ms = sum(c["duration_ms"] for c in calls)
            wall = p.get("duration_ms", 0)
            phases.append({
                **p,
                "n_calls": len(calls),
                "sum_call_ms": sum_ms,
                "parallel_ratio": _ratio(sum_ms, wall),
                "n_calls_failed": sum(1 for c in calls if not c["ok"]),
            })

        sum_ms = sum(c["duration_ms"] for c in self._calls)
        wall = self._envelope.get("wall_ms", 0)
        payload = {
            **self._envelope,
            "totals": {
                "n_calls": len(self._calls),
                "n_calls_failed": sum(1 for c in self._calls if not c["ok"]),
                "sum_call_ms": sum_ms,
                "wall_ms": wall,
                "parallel_ratio": _ratio(sum_ms, wall),
                "prompt_tokens": _sum_opt(c["prompt_tokens"] for c in self._calls),
                "completion_tokens": _sum_opt(c["completion_tokens"] for c in self._calls),
            },
            "phases": phases,
            "calls": self._calls,
        }
        line = _dumps(payload)
        if len(line.encode("utf-8")) > _MAX_PAYLOAD_BYTES:
            # Fases e totais são o que responde as perguntas de performance; a lista de
            # chamadas é o detalhe. Perder o detalhe é melhor que perder o evento inteiro.
            payload.pop("calls")
            payload["truncated"] = True
            line = _dumps(payload)
        logger.info(line)


class _NullCall:
    """Handle inerte: aceita tudo, guarda nada."""

    prompt_chars: Optional[int] = None
    response_chars: Optional[int] = None

    def on_usage(self, usage: dict) -> None:
        # No-op deliberado: com o trace desligado o consumo de tokens não é contabilizado.
        # Descartar aqui é o que evita um `if trace` no caminho quente do provider.
        pass

    def fail(self, exc: BaseException) -> None:
        # No-op deliberado: a exceção segue propagando pelo call site normal — este handle
        # só deixaria de registrá-la. Engolir aqui esconderia falha real de LLM.
        pass


class NullTrace:
    """Trace desligado — mesma superfície, nenhum efeito.

    Existe para que os call sites do motor sejam sempre `with trace.call(...)`, sem um
    `if trace is not None` em volta de cada chamada de LLM. Também é o que mantém o
    `CrewRunner` usável fora de uma sessão (a rota de chat) e os testes atuais intactos."""

    @contextmanager
    def call(self, *_a, **_kw):
        yield _NullCall()

    @contextmanager
    def phase(self, *_a, **_kw):
        yield {}

    def describe(self, **_fields) -> None:
        # No-op deliberado: sem trace não há registro para enriquecer com os campos.
        pass

    def skipped_phase(self, *_a, **_kw) -> None:
        # No-op deliberado: fase pulada só interessa ao histórico, que aqui não existe.
        pass

    def finish(self, *_a, **_kw) -> None:
        # No-op deliberado: não há registro para fechar. Precisa existir mesmo assim porque
        # o runner chama `finish` no bloco de saída, sempre — inclusive fora de sessão.
        pass


NULL_TRACE = NullTrace()


def _sum_opt(values) -> Optional[int]:
    """Soma ignorando ausências; devolve None se NINGUÉM contou. Assim um provider sem
    usage aparece como 'não medido' em vez de 'gastou zero token'."""
    nums = [v for v in values if isinstance(v, int)]
    return sum(nums) if nums else None


def _dumps(payload: dict) -> str:
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"), default=str)


def _config_snapshot() -> dict:
    """Config vigente na execução. Sem isto duas medições não são comparáveis — é o que
    transforma o histórico em evidência de um A/B de CREW_MAX_WORKERS."""
    return {
        "max_workers": config.MAX_WORKERS,
        "max_concurrent_sessions": config.MAX_CONCURRENT_SESSIONS,
        "llm_timeout": config.LLM_TIMEOUT,
        "llm_max_retries": config.LLM_MAX_RETRIES,
        "llm_max_tokens": config.LLM_MAX_TOKENS,
        "orch_context_max_chars": config.ORCH_CONTEXT_MAX_CHARS,
        "orch_section_max_chars": config.ORCH_SECTION_MAX_CHARS,
    }
