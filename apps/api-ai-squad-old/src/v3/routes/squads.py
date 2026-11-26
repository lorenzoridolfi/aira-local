"""`/squad/v3/squads`: CRUD da entidade `squad` do acervo compartilhado. Ver `v3/routes/_crud.py`."""

from v3.routes._crud import montar_router
from v3.schemas import SquadCorpo, SquadFicha, SquadResumo

router = montar_router("squad", "squads", SquadCorpo, SquadResumo, SquadFicha)
