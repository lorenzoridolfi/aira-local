"""`/squad/v3/dossiers`: CRUD da entidade `dossier` do acervo compartilhado. Ver `v3/routes/_crud.py`."""

from v3.routes._crud import montar_router
from v3.schemas import DossierCorpo, DossierFicha, DossierResumo

router = montar_router("dossier", "dossiers", DossierCorpo, DossierResumo, DossierFicha)
