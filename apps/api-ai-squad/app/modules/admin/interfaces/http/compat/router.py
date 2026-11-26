"""The whole Studio compatibility layer as one router, mounted by ``app.main`` at the root."""

from fastapi import APIRouter

from app.modules.admin.interfaces.http.compat.audience_router import router as audience_router
from app.modules.admin.interfaces.http.compat.catalog_router import router as catalog_router
from app.modules.admin.interfaces.http.compat.client_layer_router import (
    router as client_layer_router,
)
from app.modules.admin.interfaces.http.compat.participants_router import (
    router as participants_router,
)
from app.modules.admin.interfaces.http.compat.studio_squads_router import (
    router as studio_squads_router,
)
from app.modules.admin.interfaces.http.compat.v3_router import router as v3_router

router = APIRouter()
router.include_router(v3_router)
router.include_router(participants_router)
router.include_router(studio_squads_router)
router.include_router(catalog_router)
router.include_router(audience_router)
router.include_router(client_layer_router)
