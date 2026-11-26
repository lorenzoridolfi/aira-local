"""`/squad/v3/agents`: CRUD da entidade `expert` do acervo compartilhado. Ver `v3/routes/_crud.py`."""

from v3.routes._crud import montar_router
from v3.schemas import AgentCorpo, AgentFicha, AgentResumo

router = montar_router("expert", "agents", AgentCorpo, AgentResumo, AgentFicha)
