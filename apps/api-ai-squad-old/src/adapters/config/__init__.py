"""Fontes de configuração (pydantic-settings) portadas 1:1 do api-ai-squad-legacy.

Injetam a `DATABASE_URL` no boot:
- `AwsSecretSource` — secret JSON do AWS Secret Manager (única fonte da URL);
- `ExcludeFieldsSource` — remove `database_url` do alcance de env/`.env`;
- `TestDbUrlSource` — escape hatch `AI_SQUAD_TEST_DB` para a suíte `-m pg`.
"""

from adapters.config.aws_secret_source import AwsSecretSource, _load_aws_secret
from adapters.config.exclude_fields_source import ExcludeFieldsSource
from adapters.config.test_db_url_source import TestDbUrlSource

__all__ = [
    "AwsSecretSource",
    "_load_aws_secret",
    "ExcludeFieldsSource",
    "TestDbUrlSource",
]
