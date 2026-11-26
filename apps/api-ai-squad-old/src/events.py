"""
Broker in-process de eventos por sessão — ponte entre a thread que roda a
sessão (publica) e o endpoint SSE (assina). Sem dependência externa.
"""

from __future__ import annotations

import threading
from queue import Queue


class Broker:
    def __init__(self) -> None:
        self._subs: dict[str, list[Queue]] = {}
        self._lock = threading.Lock()

    def subscribe(self, session_id: str) -> Queue:
        q: Queue = Queue()
        with self._lock:
            self._subs.setdefault(session_id, []).append(q)
        return q

    def unsubscribe(self, session_id: str, q: Queue) -> None:
        with self._lock:
            lst = self._subs.get(session_id)
            if lst and q in lst:
                lst.remove(q)
                if not lst:
                    self._subs.pop(session_id, None)

    def publish(self, session_id: str, event: dict) -> None:
        with self._lock:
            subs = list(self._subs.get(session_id, []))
        for q in subs:
            q.put(event)


broker = Broker()
