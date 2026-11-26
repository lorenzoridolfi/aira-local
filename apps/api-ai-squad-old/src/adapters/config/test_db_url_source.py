"""Fonte de `database_url` para a suíte de integração — `AI_SQUAD_TEST_DB` (SQDB-04).

Desde que a URL do banco passou a vir SÓ do Secret Manager (SQDB-01), os testes de
integração ficaram sem caminho: eles precisam de um banco descartável local (o fixture
`prepared_db` faz `DROP SCHEMA crew CASCADE`) e não podem depender de AWS. Injetar
`DATABASE_URL` no ambiente deixou de funcionar — de propósito.

O escape hatch é uma variável com nome PRÓPRIO, `AI_SQUAD_TEST_DB` — o mesmo nome que a
suíte já usava (`tests/integration/conftest.py`). Isso é deliberado: um leitor do
`config.py` vê imediatamente que aquele ramo é caminho de teste, o que não aconteceria
se `DATABASE_URL` continuasse aceito "só um pouquinho".

Precedência: a fonte entra ABAIXO do `AwsSecretSource`. Onde há secret, o secret manda —
esta fonte nunca sequestra um ambiente de produção configurado. Ela só tem efeito quando
o ponteiro do secret está ausente/zerado, que é exatamente como a suíte `-m pg` roda.

A guarda anti-RDS continua sendo responsabilidade do conftest (`guard_not_rds`): esta
fonte não valida para onde a URL aponta, só de onde ela vem.
"""

from __future__ import annotations

import os
from typing import Any

from pydantic.fields import FieldInfo
from pydantic_settings import PydanticBaseSettingsSource

ENV_VAR = "AI_SQUAD_TEST_DB"


class TestDbUrlSource(PydanticBaseSettingsSource):
    """Devolve `{"database_url": <AI_SQUAD_TEST_DB>}` quando a env existe; senão `{}`."""

    def get_field_value(self, field: FieldInfo, field_name: str) -> tuple[Any, str, bool]:
        # Contrato da base: a resolução real é agregada em __call__.
        return None, field_name, False

    def __call__(self) -> dict[str, Any]:
        url = os.getenv(ENV_VAR, "")
        return {"database_url": url} if url else {}
