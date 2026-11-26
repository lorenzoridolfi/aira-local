"""
Cancelamento cooperativo de sessão.

O runner roda numa thread daemon e não pode ser morto de fora sem derrubar o
processo inteiro (o que mataria as OUTRAS sessões junto). Então a rota só MARCA
a sessão aqui e o runner checa nos seus pontos de parada — entre fases e antes
de cada membro —, levantando `SessionCancelled`.

Estado em memória de propósito: uma sessão não sobrevive ao restart do processo
(a thread morre junto), então persistir a marca no banco não compraria nada —
`store.reconcile_interrupted()` já cuida das órfãs no boot.
"""

from __future__ import annotations

import threading

_lock = threading.Lock()
_requested: set[str] = set()


class SessionCancelled(Exception):
    """Levantada pelo runner quando o cancelamento foi pedido para a sessão."""


def request(sid: str) -> None:
    """Marca a sessão para parar no próximo ponto de checagem. Idempotente."""
    with _lock:
        _requested.add(sid)


def is_requested(sid: str) -> bool:
    with _lock:
        return sid in _requested


def clear(sid: str) -> None:
    """Remove a marca (ao encerrar a sessão). No-op se não estava marcada."""
    with _lock:
        _requested.discard(sid)
