"""Capacidade do tenant: os tetos de uso definidos pelo mjv-admin no api-app.

A fonte é `public.tenants` — `capacity_limits` (os tetos) e `tools_enabled` (as
ferramentas). O contrato do JSON é o `TenantCapacityLimits` do api-app
(`domain/shared/tenant-capacity.types.ts`): cada teto é um inteiro ≥ 1 ou
`null`, e `null`/ausente vale ilimitado.

Regras (iguais às do accordion "Capacidade"):
- teto só vale com Personas ligada no tenant — desligada, o teto é ignorado;
- o teto de pesquisas quali também exige `pesquisa_quali` ligada (ela mora
  dentro de Personas: Personas desligada desliga a quali junto);
- chave ausente ou coluna NULL em `tools_enabled` vale ligada (D-7 do api-app);
- valor que não é inteiro ≥ 1 vale ilimitado (nunca bloqueia por dado torto).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Optional


@dataclass(frozen=True)
class CapacidadeTenant:
    personas_ligada: bool = True
    grupos_max: Optional[int] = None
    personas_por_grupo_max: Optional[int] = None
    quali_ligada: bool = True
    pesquisas_max: Optional[int] = None


SEM_LIMITES = CapacidadeTenant()


def _teto(valor: Any) -> Optional[int]:
    # `bool` é subclasse de `int` em Python: `True` não pode virar teto 1.
    if isinstance(valor, bool) or not isinstance(valor, int) or valor < 1:
        return None
    return valor


def capacidade_de(tools_enabled: Any, capacity_limits: Any) -> CapacidadeTenant:
    """Monta a capacidade a partir dos dois JSONs crus de `public.tenants`."""
    tools = tools_enabled if isinstance(tools_enabled, dict) else {}
    limites = capacity_limits if isinstance(capacity_limits, dict) else {}
    personas_ligada = tools.get("personas_sinteticas") is not False
    return CapacidadeTenant(
        personas_ligada=personas_ligada,
        grupos_max=_teto(limites.get("personas_grupos_max")),
        personas_por_grupo_max=_teto(limites.get("personas_por_grupo_max")),
        quali_ligada=personas_ligada and tools.get("pesquisa_quali") is not False,
        pesquisas_max=_teto(limites.get("pesquisas_quali_max")),
    )
