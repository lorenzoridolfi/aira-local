"""Unidade do `DATABASE_URL` no `Settings` de serviço (migração RDS).

Cobre: de ONDE a URL pode vir (só do AWS Secret Manager + o escape hatch de teste),
o fail-loud quando não vem de lugar nenhum, as propriedades por driver
(`async_database_url`/`sync_database_url`), a recusa de backend não-Postgres, e o log
de backend sem senha. Portado/adaptado do `api-ai-squad-legacy`.

⚠ Isolação do `.env`: `config.py` roda `load_dotenv(.env, override=False)` no import,
o que injeta `AWS_SECRET_ARN`/`AWS_ENDPOINT_URL`/`DATABASE_URL` do `.env` do app em
`os.environ`. A fixture autouse `_clean_db_env` limpa essas chaves para o teste ser
determinístico (senão o `AwsSecretSource` buscaria o secret do LocalStack). `_env_file
=None` isola do arquivo `.env`.

Nota sobre `_resolved()`: a validação mora em `require_valid_database_url`, FORA do
pydantic, chamada por `get_settings()`. Construir `Settings(...)` cru NÃO valida — por
isso os casos de rejeição passam por `_resolved`, que reproduz o boot. O porquê de a
validação estar fora do pydantic está na própria função (o `ValidationError` ecoa o
dict das sources, que contém a credencial do secret).
"""

import pytest

from config import DatabaseUrlError, Settings, require_valid_database_url

_URL = "postgresql://aira:s3nh4@db.internal:6432/aira"

# Chaves que o `load_dotenv` do config.py injeta e que envenenariam o teste.
_POISON = (
    "AWS_SECRET_ARN",
    "AWS_SECRET_NAME",
    "AWS_ENDPOINT_URL",
    "AWS_REGION",
    "DATABASE_URL",
    "CREW_DB_SCHEMA",
    "AI_SQUAD_TEST_DB",
)


@pytest.fixture(autouse=True)
def _clean_db_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """Remove do ambiente tudo que decide de onde a URL vem — cada teste seta só o
    que precisa. Sem isto, o `.env` local do app vazaria para dentro do teste."""
    for key in _POISON:
        monkeypatch.delenv(key, raising=False)


def _settings(**kwargs: object) -> Settings:
    return Settings(_env_file=None, **kwargs)  # type: ignore[arg-type]


def _resolved(**kwargs: object) -> Settings:
    """Constrói e valida, como `get_settings()` faz no boot."""
    settings = _settings(**kwargs)
    require_valid_database_url(settings.database_url)
    return settings


def test_there_is_no_default_database_url() -> None:
    """Nenhum endereço de banco embutido. Sem fonte, o boot morre."""
    assert _settings().database_url == ""
    with pytest.raises(DatabaseUrlError):
        _resolved()


def test_env_database_url_is_ignored(monkeypatch: pytest.MonkeyPatch) -> None:
    """`DATABASE_URL` no ambiente NÃO alimenta o campo (ExcludeFieldsSource).

    Um env solto (shell, `.env` esquecido, task definition antiga) é ignorado em vez
    de mandar o serviço para outro banco em silêncio."""
    monkeypatch.setenv("DATABASE_URL", _URL)
    assert _settings().database_url == ""
    with pytest.raises(DatabaseUrlError):
        _resolved()


def test_missing_url_error_names_the_secret_pointer() -> None:
    """A mensagem diz a causa (falta o secret) e a correção (o ARN)."""
    with pytest.raises(DatabaseUrlError) as exc:
        _resolved()
    message = str(exc.value)
    assert "AWS_SECRET_ARN" in message
    assert "DATABASE_URL" in message


def test_non_postgres_error_does_not_leak_the_secret_value(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Secret malformado (backend errado) não pode despejar a senha no log de boot.

    Exercita o caminho REAL (valor vindo do `AwsSecretSource`), que é onde o vazamento
    acontecia: o `ValidationError` do pydantic anexaria o merge das sources — inclusive
    o secret. Foi por isso que a validação saiu do pydantic."""
    monkeypatch.setenv("AWS_SECRET_ARN", "arn:aws:secretsmanager:us-east-1:1:secret:dev")
    monkeypatch.setattr(
        "adapters.config.aws_secret_source._load_aws_secret",
        lambda *a, **k: {"DATABASE_URL": "mysql://user:s3cr3t@host/db"},
    )
    with pytest.raises(DatabaseUrlError) as exc:
        _resolved()
    assert "s3cr3t" not in str(exc.value)


def test_async_url_uses_asyncpg() -> None:
    s = _settings(database_url=_URL)
    assert s.async_database_url == "postgresql+asyncpg://aira:s3nh4@db.internal:6432/aira"


def test_sync_url_has_no_driver() -> None:
    # Alembic (psycopg2) usa a URL libpq crua.
    s = _settings(database_url=_URL)
    assert s.sync_database_url == "postgresql://aira:s3nh4@db.internal:6432/aira"


def test_short_postgres_scheme_is_normalized() -> None:
    s = _settings(database_url="postgres://aira:s3nh4@db.internal:5432/aira")
    assert s.async_database_url.startswith("postgresql+asyncpg://")
    assert s.sync_database_url.startswith("postgresql://")


def test_async_url_is_idempotent_when_already_asyncpg() -> None:
    s = _settings(database_url="postgresql+asyncpg://aira:s3nh4@db.internal:6432/aira")
    assert s.async_database_url == "postgresql+asyncpg://aira:s3nh4@db.internal:6432/aira"
    assert s.sync_database_url == "postgresql://aira:s3nh4@db.internal:6432/aira"


def test_non_postgres_url_is_rejected() -> None:
    with pytest.raises(DatabaseUrlError) as exc:
        _resolved(database_url="mysql://user:pw@host/db")
    assert "DATABASE_URL" in str(exc.value)


def test_sqlite_url_is_rejected() -> None:
    with pytest.raises(DatabaseUrlError):
        _resolved(database_url="sqlite:///crew.db")


def test_backend_log_hides_password() -> None:
    log = _settings(database_url=_URL).database_backend_log
    assert "s3nh4" not in log
    assert "db.internal:6432/aira" in log
    assert "schema=crew" in log


def test_database_url_comes_from_aws_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    """O secret é a fonte de produção e vence o env, que aliás nem é lido."""
    monkeypatch.setenv("AWS_SECRET_ARN", "arn:aws:secretsmanager:us-east-1:1:secret:dev")
    monkeypatch.setenv("DATABASE_URL", "postgresql://env:env@localhost:5432/env")
    monkeypatch.setattr(
        "adapters.config.aws_secret_source._load_aws_secret",
        lambda *a, **k: {"DATABASE_URL": _URL},
    )
    assert _settings().database_url == _URL


# --- Escape hatch de teste: AI_SQUAD_TEST_DB (para a suíte `-m pg`) -----------
_TEST_DB_URL = "postgresql://aira:aira@localhost:5432/aira_ai_squad_test"


def test_secret_beats_the_test_db_escape_hatch(monkeypatch: pytest.MonkeyPatch) -> None:
    """Um ambiente com secret configurado nunca é sequestrado por `AI_SQUAD_TEST_DB`."""
    monkeypatch.setenv("AWS_SECRET_ARN", "arn:aws:secretsmanager:us-east-1:1:secret:dev")
    monkeypatch.setenv("AI_SQUAD_TEST_DB", _TEST_DB_URL)
    monkeypatch.setattr(
        "adapters.config.aws_secret_source._load_aws_secret",
        lambda *a, **k: {"DATABASE_URL": _URL},
    )
    assert _settings().database_url == _URL


def test_test_db_escape_hatch_feeds_url_when_no_secret(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Sem secret, `AI_SQUAD_TEST_DB` alimenta a URL (banco descartável do `-m pg`)."""
    monkeypatch.setenv("AI_SQUAD_TEST_DB", _TEST_DB_URL)
    assert _settings().database_url == _TEST_DB_URL


def test_env_database_url_never_wins_even_with_test_db(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Nem com `AI_SQUAD_TEST_DB` presente o `DATABASE_URL` do env volta a valer."""
    monkeypatch.setenv("AI_SQUAD_TEST_DB", _TEST_DB_URL)
    monkeypatch.setenv("DATABASE_URL", "postgresql://env:env@localhost:5432/env")
    assert _settings().database_url == _TEST_DB_URL
