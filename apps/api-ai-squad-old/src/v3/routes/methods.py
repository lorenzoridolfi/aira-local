"""`/squad/v3/methods`: CRUD da entidade `method` do acervo compartilhado. Ver `v3/routes/_crud.py`."""

from v3.routes._crud import montar_router
from v3.schemas import MethodCorpo, MethodFicha, MethodResumo

router = montar_router("method", "methods", MethodCorpo, MethodResumo, MethodFicha)
