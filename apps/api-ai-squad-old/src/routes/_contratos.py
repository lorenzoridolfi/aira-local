"""Base comum dos modelos de CORPO das rotas do Estúdio.

Uma classe só, e ela existe por uma razão que não é organização de arquivo: `extra="forbid"`
é uma decisão de contrato, e decisão de contrato escrita duas vezes vira duas decisões
diferentes no primeiro ajuste.

Nasceu privada em `routes/studio.py` (23/09/2026, CRUD de squad) e subiu para cá quando a
segunda família de rotas do Estúdio apareceu — o CRUD de dossiês (`studio-dossies-crud`).
A de agentes (`studio-agentes-crud`) usa a mesma; quem chegasse primeiro criava o arquivo
(decisão D-8 das duas specs).
"""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict


class Corpo(BaseModel):
    """Chave desconhecida no corpo é **erro**, como no corpus.

    O `extra="forbid"` é a mesma disciplina do `ManifestDoc`, e pelo mesmo motivo: um
    campo novo que o servidor ainda não conhece tem de QUEBRAR o pedido, não sumir em
    silêncio. Sumir em silêncio é como um front que já manda `archived` acha que arquivou
    algo, e descobre semanas depois que nunca arquivou.

    Na prática isto também é a metade de baixo do carimbo de dono: os corpos que herdam
    daqui não declaram `tenant_id`, `created_by` nem `origin`, e com `forbid` mandá-los é
    422 — o servidor não tem como ser convencido a aceitar um dono escolhido por quem
    chama. A metade de cima é o escritor, que lê esses três de argumento.
    """

    model_config = ConfigDict(extra="forbid")
