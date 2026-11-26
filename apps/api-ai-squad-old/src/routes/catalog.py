"""Rotas de LEITURA do catálogo aira-squad (Experts, Squads e satélites).

Substituem os mocks do front (`apps/web/src/mocks/aira-squad-mock-data.ts`). Montadas
sob o prefixo `/squad` (em `main.py`), logo os paths externos ficam `/squad/catalog/*`
e `/squad/capabilities/*`. As rotas YAML antigas (`/squad/squads`) permanecem intactas
para a lab UI/motor — o catálogo rico vive em namespace próprio (design D1).

Só GET nesta onda. Catálogo é público (sem identidade); a capability exige `x-user-sub`.
Sem persistência (banco fora) → **503** (nunca degradar em silêncio), coerente com o
resto do serviço.
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Header, HTTPException, Query
from fastapi.responses import Response

import catalog_profiles
import catalog_squads
import store_catalog
from routes._guard import guard as _guard

router = APIRouter()


# ── Experts ──────────────────────────────────────────────────────────────────


@router.get("/catalog/experts")
async def list_experts():
    """Todos os experts do catálogo (com skills), no shape do front."""
    return await _guard(store_catalog.list_experts())


# ── Perfis (spec library-perfis-do-crew-data) ───────────────────────────────
#
# Os agentes do CORPUS (`crew_data/library/agents`), não os do seed acima — alimenta
# só a aba Perfis da biblioteca. `/catalog/experts` continua intocada (Times/Canvas/
# Triagem seguem nela). Público, como as demais rotas de catálogo.
#
# ⚠ Não adicione campo a este payload sem revisar `tests/test_nao_vaza_llm.py`:
# `crew_agents.model`/`.persona` estão a uma camada de distância e `/squad/*` não tem
# auth (regra prio 10 do ALB desvia do gateway).


@router.get("/catalog/profiles")
async def list_profiles():
    """Perfis da biblioteca: agentes do corpus mesclados com a vitrine, quando existe."""
    return await _guard(catalog_profiles.list_profiles())


@router.get("/catalog/experts/{expert_id}")
async def get_expert(expert_id: str):
    expert = await _guard(store_catalog.get_expert(expert_id))
    if expert is None:
        raise HTTPException(status_code=404, detail=f"expert '{expert_id}' não encontrado")
    return expert


# ── Squads ───────────────────────────────────────────────────────────────────


@router.get("/catalog/squads")
async def list_squads(status: Literal["live", "preview", "all"] = Query("live")):
    """Squads do catálogo por disponibilidade (default `live`), com membros e engineSlug."""
    return await _guard(store_catalog.list_squads(status))


@router.get("/catalog/squads/{squad_id}")
async def get_squad(squad_id: str):
    squad = await _guard(store_catalog.get_squad(squad_id))
    if squad is None:
        raise HTTPException(status_code=404, detail=f"squad '{squad_id}' não encontrado")
    return squad


# ── Squads da biblioteca (spec library-squads-somente-do-crew-data) ─────────
#
# Os times do CORPUS EM ARQUIVO (`crew_data/squads/`), não os do seed — alimenta só a aba
# Squads da biblioteca. `/catalog/squads` continua intocada (Canvas/Triagem/Atividades
# seguem nela). Pública, como as demais rotas de catálogo.
#
# ⚠ ÚNICA rota de catálogo SEM `_guard`, e não é esquecimento: ela não lê o banco em modo
# nenhum (nem o corpus, nem a vitrine — ver o módulo `catalog_squads`), então não há
# `OperationalError` a traduzir em 503. Manter a guarda insinuaria uma dependência de
# persistência que a rota não tem. Pasta ausente ou manifesto inválido levantam `CorpusError`
# nomeando o caminho resolvido.
#
# ⚠ Não adicione campo a este payload sem revisar `tests/test_nao_vaza_llm.py`: o manifesto
# carrega `context`/`posture`/`quality_gate` (texto que vira prompt) e os agentes têm
# `model`/`persona` a uma camada de distância. `/squad/*` não tem auth (regra prio 10 do ALB
# desvia do gateway).


@router.get("/catalog/library-squads")
async def list_library_squads():
    """Squads da biblioteca: os manifestos de `crew_data/squads/`, com os leads sintéticos
    em `orchestrators`."""
    return await catalog_squads.list_library_squads()


# ── Satélites ────────────────────────────────────────────────────────────────


@router.get("/catalog/suggestion")
async def get_suggestion():
    """Sugestão proativa ativa (HubSuggestion) ou 204 quando não há."""
    suggestion = await _guard(store_catalog.get_active_suggestion())
    if suggestion is None:
        return Response(status_code=204)
    return suggestion


@router.get("/catalog/triage-script")
async def get_triage_script():
    """Templates de narração da triagem: {analysis, match, finalize, checkpoint}."""
    return await _guard(store_catalog.get_triage_script())


@router.get("/capabilities/squad-editing")
async def squad_editing_capability(x_user_sub: str | None = Header(default=None)):
    """Capability de editar squad do dono autenticado. Exige `x-user-sub` (401 sem)."""
    if not x_user_sub:
        raise HTTPException(status_code=401, detail="identidade ausente (x-user-sub)")
    granted = await _guard(store_catalog.get_edit_grant(x_user_sub))
    return {"granted": granted}
