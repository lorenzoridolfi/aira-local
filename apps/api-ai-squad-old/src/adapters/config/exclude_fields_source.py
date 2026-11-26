"""Wrapper de *settings source* que remove campos do que a fonte envolvida entrega.

Existe para uma coisa só: tirar `database_url` do alcance de `env`/`.env`, de modo que
a URL do banco venha EXCLUSIVAMENTE do AWS Secret Manager (SQDB-01). Sem isto, um
`DATABASE_URL` exportado no shell (ou esquecido num `.env`) faz o serviço conectar em
outro banco sem sinal nenhum.

Por que um wrapper e não `validation_alias`. O caminho óbvio — dar ao campo um alias
que o ambiente não usa — quebra a precedência do secret, e o motivo está documentado
em `config.py`: o `AwsSecretSource` entrega a chave pelo NOME do campo (lowercased), o
env entregaria pelo ALIAS, as duas coexistiriam no merge e o alias venceria — o secret
seria silenciosamente ignorado. Filtrar a saída da fonte de env resolve o problema no
lugar certo, sem tocar em como o campo é nomeado.

O filtro é case-insensitive porque `env`/`dotenv` podem emitir a chave como
`DATABASE_URL` ou `database_url` dependendo de `case_sensitive` e de qual fonte é.
"""

from __future__ import annotations

from typing import Any

from pydantic.fields import FieldInfo
from pydantic_settings import PydanticBaseSettingsSource


class ExcludeFieldsSource(PydanticBaseSettingsSource):
    """Delega para `inner` e descarta as chaves em `excluded` (case-insensitive)."""

    def __init__(
        self,
        settings_cls: type,
        inner: PydanticBaseSettingsSource,
        excluded: frozenset[str],
    ) -> None:
        super().__init__(settings_cls)
        self._inner = inner
        self._excluded = frozenset(name.lower() for name in excluded)

    def get_field_value(self, field: FieldInfo, field_name: str) -> tuple[Any, str, bool]:
        # Contrato da base: a resolução real é agregada em __call__.
        return None, field_name, False

    def __call__(self) -> dict[str, Any]:
        return {
            key: value
            for key, value in (self._inner() or {}).items()
            if str(key).lower() not in self._excluded
        }
