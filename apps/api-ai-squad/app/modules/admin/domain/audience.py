"""Squad audience (spec ``api-ai-squad-v4-squad-audience``, D-1/D-6/D-7/D-10).

Who sees and runs a squad is NOT its library (a squad has none since ``v4_0004``): it is
``all_clients`` ("Geral") or the list of customers associated with it (``squad_tenant``). No
list and no ``all_clients`` is "Interno": MJV only. ``personalizar`` (D-7) does not change who
sees the squad; it travels with the audience because the Studio reads both in one map.
"""

from collections.abc import Iterable
from dataclasses import dataclass, field

from app.shared.domain.errors import ValidationError


@dataclass(frozen=True, slots=True)
class SquadAudience:
    tenant_ids: frozenset[str] = field(default_factory=frozenset)
    all_clients: bool = False
    personalizar: bool = False

    @property
    def sorted_tenant_ids(self) -> list[str]:
        """The customers in a stable order (the HTTP body)."""
        return sorted(self.tenant_ids)

    @property
    def is_internal(self) -> bool:
        return not self.all_clients and not self.tenant_ids


def normalize_tenant_ids(tenant_ids: Iterable[str]) -> frozenset[str]:
    """Trimmed, de-duplicated customer ids (AUD-05). A blank id → ``ValidationError`` (422)."""
    cleaned: set[str] = set()
    for raw in tenant_ids:
        tenant_id = raw.strip()
        if not tenant_id:
            raise ValidationError("tenantIds must not contain blank ids")
        cleaned.add(tenant_id)
    return frozenset(cleaned)


def squad_visible(
    *, all_clients: bool, tenant_ids: Iterable[str], tenant_id: str, unscoped: bool
) -> bool:
    """D-10: "MJV sem cliente" (``unscoped``) sees every squad; anyone else only a squad that
    is ``all_clients`` or associated with its effective tenant. Archived squads are the
    caller's concern (they are never visible)."""
    return unscoped or all_clients or tenant_id in set(tenant_ids)
