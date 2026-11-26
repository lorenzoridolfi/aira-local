"""Session run: how the web front's ``client_key`` becomes run idempotency (SRUN-05, SRUN-06).

The legacy ``POST /squad/v2/sessions`` reused a session only while it was ALIVE; once it ended,
the same key started a new one. The v4 ``Idempotency-Key`` is stored in the UNIQUE
``orch_run.client_request_id`` and returns the run forever, even finished. So every session run
gets its own key, ``session:<sha256(client_key)>:<nonce>``, and the reuse is a lookup of the
ACTIVE runs by the prefix without the nonce.

The digest keeps the key inside the 255 chars of the ``Idempotency-Key`` whatever the length of
the challenge the front puts in ``client_key`` (``"<squad>::<challenge>"``).
"""

import hashlib

_NAMESPACE = "session"


def session_key_prefix(client_key: str) -> str:
    """The ``Idempotency-Key`` prefix shared by every run started with ``client_key``."""
    digest = hashlib.sha256(client_key.encode("utf-8")).hexdigest()
    return f"{_NAMESPACE}:{digest}:"


def session_idempotency_key(client_key: str, nonce: str) -> str:
    """The ``Idempotency-Key`` of one run started with ``client_key``."""
    return f"{session_key_prefix(client_key)}{nonce}"
