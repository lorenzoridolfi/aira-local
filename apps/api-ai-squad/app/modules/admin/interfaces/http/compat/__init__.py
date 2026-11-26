"""Compatibility layer for the Squad Studio (decision A-7): the contract of ``apps/api-ai-squad``.

The web Studio (``/canvas/studio/squads``) still calls ``/squad/v1/*`` and ``/squad/studio/*``
of the old service, and the gateway forwards ``/squad/*`` unchanged. These routes speak that
contract (bare lists, ``acao`` in Portuguese, the v3 409 bodies) over the admin use cases; no
business rule lives here. They are mounted without the ``/api/v1`` prefix and kept out of the
OpenAPI document: they are a bridge for one client, not part of the v4 API.
"""
