"""Unit de `personas_sinteticas_quali.config` — precedência secret/env, validação e helpers.

Isolamento: cada teste desabilita o .env (`_env_file=None`) e a fixture
`clean_env` remove as variáveis relevantes do ambiente antes de rodar.
"""

import pytest
from pydantic import ValidationError

from personas_sinteticas_quali import config
from personas_sinteticas_quali.config import Settings

_ENV_KEYS = [
    "AWS_SECRET_ARN", "AWS_SECRET_NAME", "AWS_REGION", "AWS_ENDPOINT_URL",
    "API_HOST", "API_PORT", "INTERVIEW_MAX_WORKERS", "PERSONAS_CONCURRENCY",
    "DATABASE_URL", "OPENAI_API_KEY", "AZURE_OPENAI_ENDPOINT",
    "AZURE_OPENAI_API_KEY", "AZURE_OPENAI_API_VERSION", "LLM_PROVIDER",
    "LLM_MODEL", "REDIS_HOST", "REDIS_PORT", "REDIS_URL", "SQS_ORCHESTRATION_QUEUE_URL",
    "INTERNAL_ORCHESTRATION_TOKEN", "SSE_TICKET_SECRET",
    "SSE_TICKET_TTL_SECONDS", "SSE_HEARTBEAT_INTERVAL_SECONDS", "JWT_SECRET_PERSONAS",
    "PESQUISA_SETUP_TTL_SECONDS", "API_APP_URL", "API_APP_INTERNAL_URL",
    "LITELLM_BASE_URL", "LITELLM_API_KEY", "LITELLM_CHAT_MODEL",
]

_PG_URL = "postgresql://user:secretpw@db.host:5432/aira"
_API_APP_URL = "http://api-app.test:3001"


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for k in _ENV_KEYS:
        monkeypatch.delenv(k, raising=False)
    # O destino do ledger de consumo não tem default (ver `_validate_usage_sink_url`):
    # sem ele TODO `Settings(...)` levanta. Os testes que exercitam justamente a
    # ausência removem a variável de novo.
    monkeypatch.setenv("API_APP_URL", _API_APP_URL)


# --- Branch env / .env -------------------------------------------------------

def test_env_branch_resolves_and_defaults(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", _PG_URL)
    s = Settings(_env_file=None)

    assert s.database_url == _PG_URL
    assert s.db_backend == "postgresql"
    assert s.llm_provider == "openai"
    assert s.llm_model == "gpt-5.4"
    assert s.azure_openai_api_version == "2024-10-21"
    assert s.redis_host == "localhost"
    assert s.redis_port == 6379
    assert s.sse_ticket_ttl_seconds == 45
    assert s.sse_heartbeat_interval_seconds == 20
    assert s.pesquisa_setup_ttl_seconds == 604800
    assert s.config_source_log == "environment / .env"


def test_env_overrides_defaults(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", _PG_URL)
    monkeypatch.setenv("LLM_PROVIDER", "azure")
    monkeypatch.setenv("REDIS_PORT", "6380")
    monkeypatch.setenv("SSE_TICKET_TTL_SECONDS", "90")
    monkeypatch.setenv("PESQUISA_SETUP_TTL_SECONDS", "3600")
    s = Settings(_env_file=None)
    assert s.llm_provider == "azure"
    assert s.redis_port == 6380
    assert s.sse_ticket_ttl_seconds == 90
    assert s.pesquisa_setup_ttl_seconds == 3600


def test_litellm_vazio_por_default_e_lido_do_env(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", _PG_URL)
    s = Settings(_env_file=None)
    assert s.litellm_base_url == "" and s.litellm_api_key == ""

    monkeypatch.setenv("LLM_PROVIDER", "litellm")
    monkeypatch.setenv("LITELLM_BASE_URL", "https://litellm.test/v1")
    monkeypatch.setenv("LITELLM_API_KEY", "sk-litellm")
    s = Settings(_env_file=None)
    assert s.llm_provider == "litellm"
    assert s.litellm_base_url == "https://litellm.test/v1"
    assert s.litellm_api_key == "sk-litellm"


# --- Validação de DATABASE_URL ----------------------------------------------

def test_invalid_db_prefix_raises(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "mysql://u:p@h/db")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_empty_db_url_raises():
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_postgres_short_prefix_accepted(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgres://u:p@h:5432/db")
    s = Settings(_env_file=None)
    assert s.db_backend == "postgresql"


# --- Branch AWS Secret Manager ----------------------------------------------

def test_secret_branch_takes_precedence_over_env(monkeypatch):
    monkeypatch.setenv("AWS_SECRET_ARN", "arn:aws:secretsmanager:...:dev/aira/app")
    monkeypatch.setenv("DATABASE_URL", "postgresql://env:env@env-host/db")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-env")

    def fake_loader(name, region, endpoint=""):
        return {
            "DATABASE_URL": _PG_URL,
            "OPENAI_API_KEY": "sk-secret",
            "REDIS_HOST": "redis-secret",
            "GOOGLE_CLIENT_ID": "ignored-extra-key",
        }

    monkeypatch.setattr(config, "_load_aws_secret", fake_loader)
    s = Settings(_env_file=None)

    assert s.database_url == _PG_URL          # secret vence env
    assert s.openai_api_key == "sk-secret"    # secret vence env
    assert s.redis_host == "redis-secret"
    assert "dev/aira/app" in s.config_source_log


def test_secret_fetch_triggered_by_dotenv_arn(monkeypatch, tmp_path):
    """Regressão: AWS_SECRET_ARN vindo do .env (não de os.environ) dispara o fetch.

    O pydantic-settings não exporta o .env para os.environ; a ARN de bootstrap
    precisa ser resolvida pelas próprias fontes env/dotenv.
    """
    env_file = tmp_path / ".env"
    env_file.write_text(
        "AWS_SECRET_ARN=arn:aws:secretsmanager:...:local/aira/app\n"
        "AWS_ENDPOINT_URL=http://localhost:4566\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(
        config,
        "_load_aws_secret",
        lambda *a, **k: {
            "DATABASE_URL": _PG_URL,
            "OPENAI_API_KEY": "sk-secret",
            "AWS_SECRET_ARN": "arn-do-secret-NAO-usar",  # bootstrap não é sobrescrito
        },
    )
    s = Settings(_env_file=str(env_file))
    assert s.database_url == _PG_URL
    assert s.openai_api_key == "sk-secret"
    assert "local/aira/app" in s.config_source_log  # ARN veio do .env, não do secret


def test_aws_secret_name_fallback(monkeypatch):
    monkeypatch.setenv("AWS_SECRET_NAME", "local/aira/app")
    monkeypatch.setattr(
        config, "_load_aws_secret", lambda *a, **k: {"DATABASE_URL": _PG_URL}
    )
    s = Settings(_env_file=None)
    assert s.aws_secret_arn == "local/aira/app"
    assert "local/aira/app" in s.config_source_log


def test_arn_precedence_over_name(monkeypatch):
    monkeypatch.setenv("AWS_SECRET_ARN", "arn-wins")
    monkeypatch.setenv("AWS_SECRET_NAME", "name-loses")
    monkeypatch.setattr(
        config, "_load_aws_secret", lambda *a, **k: {"DATABASE_URL": _PG_URL}
    )
    s = Settings(_env_file=None)
    assert s.aws_secret_arn == "arn-wins"


# --- Sanitização de PERSONAS_CONCURRENCY ------------------------------------

# ⚠️ `None` e `"abc"` NÃO caem no mesmo valor, e isso é do código, não do teste:
#   - sem env, o validador `mode="before"` nem é chamado — vale o default do campo
#     (`personas_concurrency: int = 5`);
#   - com valor inválido, o validador roda e devolve o seu próprio fallback, `3`.
# Os dois números divergem em `config.py` (campo=5, fallback=3). Enquanto divergirem, o
# teste registra o comportamento real.
@pytest.mark.parametrize(
    "raw,expected",
    [(None, 5), ("3", 3), ("5", 5), ("0", 1), ("-2", 1), ("abc", 3)],
)
def test_personas_concurrency_sanitization(monkeypatch, raw, expected):
    monkeypatch.setenv("DATABASE_URL", _PG_URL)
    if raw is not None:
        monkeypatch.setenv("PERSONAS_CONCURRENCY", raw)
    s = Settings(_env_file=None)
    assert s.personas_concurrency == expected


# --- SSE ticket secret -------------------------------------------------------

def test_sse_ticket_secret_fallback_para_jwt_personas(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", _PG_URL)
    monkeypatch.setenv("JWT_SECRET_PERSONAS", "segredo-jwt")
    s = Settings(_env_file=None)
    assert s.sse_ticket_secret == "segredo-jwt"  # sem SSE_TICKET_SECRET → cai no JWT


def test_sse_ticket_secret_explicito_vence_fallback(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", _PG_URL)
    monkeypatch.setenv("SSE_TICKET_SECRET", "dedicado")
    monkeypatch.setenv("JWT_SECRET_PERSONAS", "segredo-jwt")
    s = Settings(_env_file=None)
    assert s.sse_ticket_secret == "dedicado"


# --- Redis (REDIS_URL vs REDIS_HOST/PORT) ------------------------------------

def test_redis_url_deriva_host_port(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", _PG_URL)
    monkeypatch.setenv("REDIS_URL", "redis://cache.internal:6380")
    s = Settings(_env_file=None)
    assert s.redis_host == "cache.internal"
    assert s.redis_port == 6380


def test_redis_url_vence_host_port_explicitos(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", _PG_URL)
    monkeypatch.setenv("REDIS_HOST", "localhost")
    monkeypatch.setenv("REDIS_PORT", "1111")
    monkeypatch.setenv("REDIS_URL", "redis://url-host:2222")
    s = Settings(_env_file=None)
    assert s.redis_host == "url-host"
    assert s.redis_port == 2222


def test_sem_redis_url_mantem_host_port(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", _PG_URL)
    monkeypatch.setenv("REDIS_HOST", "redis-explicito")
    s = Settings(_env_file=None)
    assert s.redis_host == "redis-explicito"
    assert s.redis_port == 6379


# --- Helpers de URL ----------------------------------------------------------

def test_async_and_sync_url_helpers(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", _PG_URL)
    s = Settings(_env_file=None)
    assert s.async_database_url == "postgresql+asyncpg://user:secretpw@db.host:5432/aira"
    assert s.sync_database_url == "postgresql+psycopg2://user:secretpw@db.host:5432/aira"


def test_url_helpers_normalize_short_scheme(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgres://u:p@h:5432/db")
    s = Settings(_env_file=None)
    assert s.async_database_url == "postgresql+asyncpg://u:p@h:5432/db"
    assert s.sync_database_url == "postgresql+psycopg2://u:p@h:5432/db"


# --- Segurança do log --------------------------------------------------------

def test_password_omitted_from_backend_log(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", _PG_URL)
    s = Settings(_env_file=None)
    log = s.database_backend_log
    assert "secretpw" not in log
    assert "db.host" in log
    assert "/aira" in log


def test_envs_da_orquestracao_nao_sao_bootstrap():
    """Campo de bootstrap NUNCA é sobrescrito pelo secret (config.py:_BOOTSTRAP_FIELDS).

    Se `sqs_orchestration_queue_url` entrasse nessa lista, o valor do Secret Manager
    seria ignorado e a fila ficaria eternamente vazia em produção — o mesmo sintoma
    que ROLL-06 passou a acusar com 503.
    """
    from personas_sinteticas_quali.config import _BOOTSTRAP_FIELDS

    assert "sqs_orchestration_queue_url" not in _BOOTSTRAP_FIELDS
    assert "internal_orchestration_token" not in _BOOTSTRAP_FIELDS
