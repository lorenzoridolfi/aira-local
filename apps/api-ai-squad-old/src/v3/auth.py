"""O portão de escrita da v3: só `mjv-admin` (D-4).

Esconder o botão na interface não é barreira. `library-curadoria-somente-mjv-admin`
registrou que o gate era só de UI porque não havia rota de escrita a proteger; aqui há.
"""

from __future__ import annotations

from fastapi import Depends, HTTPException, Request

from tenant import MJV_ADMIN_ROLE, get_current_user_id


async def exigir_mjv_admin(request: Request, sub: str = Depends(get_current_user_id)) -> str:
    """O `sub` do chamador, se ele for `mjv-admin`. 401 sem `x-user-sub`, 403 sem o papel.

    `x-app-roles` é CSV, lido do mesmo jeito que `tenant._resolve_tenant_id` o lê.
    """
    papeis = {p.strip() for p in request.headers.get("x-app-roles", "").split(",") if p.strip()}
    if MJV_ADMIN_ROLE not in papeis:
        raise HTTPException(status_code=403, detail="requer mjv-admin")
    return sub
