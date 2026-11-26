"""Dependência FastAPI da Capacidade: o `CapacidadeService` já amarrado ao request.

As rotas de criação de grupo, de geração de personas e de pesquisa quali pedem
só isto e chamam `await capacidade.novo_grupo()`,
`await capacidade.personas_no_grupo(...)`, `await capacidade.nova_pesquisa()` ou
`await capacidade.inicio_pesquisa(...)`.

O tenant NÃO passa pelo `get_resolved_tenant_id`: MJV ignora os tetos, e para
quem não é MJV o tenant efetivo é o próprio `x-tenant-id` (o mesmo ramo do
`_resolve_tenant_id`). Assim a dependência não acrescenta consulta, 401 nem 403
às rotas — sem tenant no header, não há teto a aplicar.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

from fastapi import Depends, Request

from personas_sinteticas_quali.adapters.http.auth import get_is_mjv
from personas_sinteticas_quali.application.capacidade_service import CapacidadeService
from personas_sinteticas_quali.dependencies import get_capacidade_service


@dataclass(frozen=True)
class CapacidadeDoRequest:
    svc: CapacidadeService
    tenant_id: str
    is_mjv: bool

    async def novo_grupo(self) -> None:
        if not self.tenant_id:
            return
        await self.svc.verificar_novo_grupo(self.tenant_id, is_mjv=self.is_mjv)

    async def personas_no_grupo(self, grupo_id: Optional[str], quantidade: int) -> None:
        if not self.tenant_id:
            return
        await self.svc.verificar_personas_no_grupo(
            self.tenant_id, grupo_id, quantidade, is_mjv=self.is_mjv
        )

    async def nova_pesquisa(self) -> None:
        if not self.tenant_id:
            return
        await self.svc.verificar_nova_pesquisa(self.tenant_id, is_mjv=self.is_mjv)

    async def inicio_pesquisa(self, entrevista_id: Optional[str]) -> None:
        if not self.tenant_id:
            return
        await self.svc.verificar_inicio_pesquisa(
            self.tenant_id, entrevista_id or "", is_mjv=self.is_mjv
        )


async def get_capacidade(
    request: Request,
    is_mjv: bool = Depends(get_is_mjv),
    svc: CapacidadeService = Depends(get_capacidade_service),
) -> CapacidadeDoRequest:
    tenant_id = "" if is_mjv else (request.headers.get("x-tenant-id") or "").strip()
    return CapacidadeDoRequest(svc=svc, tenant_id=tenant_id, is_mjv=is_mjv)
