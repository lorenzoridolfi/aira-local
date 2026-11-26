"""The ``mjv-admin`` role and its guard, shared by every module that only MJV may use.

Checked by **role**, never by a configurable scope, so ``ROLE_SCOPES`` cannot open these
operations to another role (AD-1): the admin module (A-2) and the LLM usage report export
(EX-02).
"""

from app.shared.application.principal import Principal
from app.shared.domain.errors import ForbiddenError

MJV_ADMIN_ROLE = "mjv-admin"


def require_mjv_admin(principal: Principal) -> None:
    """``ForbiddenError`` (403) unless the caller has the ``mjv-admin`` role."""
    if MJV_ADMIN_ROLE not in principal.roles:
        raise ForbiddenError(f"requires the {MJV_ADMIN_ROLE} role")
