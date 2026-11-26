"""Identifier types.

Entities created by this service use UUID v7 (time ordered). Entities that already exist in
the ``ai_crew`` schema keep their ``BIGINT`` identity keys (decision C-1) and are typed as
``int`` in each module's domain.
"""

from uuid import UUID

type EntityId = UUID
