"""Estado VIVO de uma sessão, em memória do processo.

Duas coisas moram aqui, e nenhuma delas justifica uma ida ao banco durante a run:

  · **modo HITL** — a thread do worker o consulta a cada gate. Era um `db.db_call`
    por gate, dentro do laço de fases, para ler uma coluna booleana.
  · **último `plan`/`progress`** — o gerador SSE os reemite para quem conecta no meio
    da sessão. Progresso é transitório por decisão de produto (spec, "Out of Scope"):
    não vira linha de tabela, e o que se perde num restart do processo é uma barra de
    progresso, não trabalho.

⚠ QUEM CRIA A ENTRADA É A ROTA, NÃO O WORKER. `create_session` já conhece `body.hitl`
e `approve_gate` relê o modo em contexto async. Se quem registrasse fosse a thread,
existiria uma janela entre "o worker leu o modo do banco" e "o worker o registrou aqui"
em que um `PATCH /hitl` seria aceito, gravado no banco e depois sobrescrito pelo valor
velho. A thread só LÊ; escrever é da rota.

⚠ POR PROCESSO. Mesma premissa do `events.broker` e do `_ConcurrencyGate` de
`routes/sessions.py`: o motor roda single-process. Numa topologia multi-instância isto
vira estado externo (Redis) junto com eles — não antes, e não sozinho.
"""

from __future__ import annotations

import threading
from dataclasses import dataclass, field
from typing import Optional


@dataclass
class _Live:
    hitl: bool = False
    plan: Optional[dict] = field(default=None)
    progress: Optional[dict] = field(default=None)


_lock = threading.Lock()
_sessoes: dict[str, _Live] = {}


def start(sid: str, *, hitl: bool) -> None:
    """Registra a sessão como viva. Chamado pela ROTA, antes de abrir a thread."""
    with _lock:
        _sessoes[sid] = _Live(hitl=hitl)


def set_hitl(sid: str, value: bool) -> None:
    """Troca o modo ao vivo (`PATCH /sessions/{id}/hitl`). Sessão sem entrada é no-op:
    ela já terminou, e o banco — que a rota grava de qualquer jeito — segue sendo a
    fonte para a próxima retomada."""
    with _lock:
        viva = _sessoes.get(sid)
        if viva is not None:
            viva.hitl = value


def get_hitl(sid: str, *, default: bool) -> bool:
    """Modo da sessão. `default` obrigatório e explícito: quem pergunta por uma sessão
    que não está viva tem de declarar o que isso significa para ele, em vez de herdar
    um `False` que parece resposta."""
    with _lock:
        viva = _sessoes.get(sid)
        return viva.hitl if viva is not None else default


def set_plan(sid: str, plan: dict) -> None:
    with _lock:
        viva = _sessoes.get(sid)
        if viva is not None:
            viva.plan = plan


def set_progress(sid: str, progress: dict) -> None:
    """Guarda só o ÚLTIMO: o catch-up manda o estado atual, não um histórico."""
    with _lock:
        viva = _sessoes.get(sid)
        if viva is not None:
            viva.progress = progress


def snapshot(sid: str) -> Optional[dict]:
    """`{"plan": …, "progress": …}` para o catch-up do SSE. `None` quando a sessão não
    está viva — distinto de `{"plan": None}`, que é "viva, ainda sem roteiro"."""
    with _lock:
        viva = _sessoes.get(sid)
        if viva is None:
            return None
        return {"plan": viva.plan, "progress": viva.progress}


def end(sid: str) -> None:
    """Encerra o registro (no `finally` do worker, junto do release da vaga).
    Idempotente: os quatro desfechos de uma run passam por aqui."""
    with _lock:
        _sessoes.pop(sid, None)


def reset() -> None:
    """Zera o registro inteiro. Existe para os testes — o estado é de módulo."""
    with _lock:
        _sessoes.clear()
