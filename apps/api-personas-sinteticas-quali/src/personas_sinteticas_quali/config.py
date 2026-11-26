"""Configuração centralizada (pydantic-settings).

Porta o `config.py` do serviço original preservando os NOMES de env (drop-in) e
a precedência:

    AWS Secret Manager (quando AWS_SECRET_ARN/AWS_SECRET_NAME está setado)
        > variáveis de ambiente / .env

Apenas as variáveis de *bootstrap* (AWS_*, API_*, *_WORKERS, PERSONAS_CONCURRENCY)
são sempre lidas do ambiente; as demais vêm do secret quando ele existe.
"""

from __future__ import annotations

import json
import logging
import os
from functools import lru_cache
from typing import Any
from urllib.parse import urlparse

from pydantic import AliasChoices, Field, field_validator, model_validator
from pydantic_settings import (
    BaseSettings,
    PydanticBaseSettingsSource,
    SettingsConfigDict,
)

_logger = logging.getLogger(__name__)


def _load_aws_secret(name: str, region: str, endpoint_url: str = "") -> dict[str, Any]:
    """Busca e desserializa um segredo JSON do AWS Secret Manager."""
    try:
        import boto3
    except ImportError as e:  # pragma: no cover - ambiente sem boto3
        raise ImportError(
            "boto3 é necessário quando AWS_SECRET_ARN está definido. "
            "Execute: pip install boto3"
        ) from e
    kwargs: dict[str, Any] = {"region_name": region}
    if endpoint_url:
        kwargs["endpoint_url"] = endpoint_url
    client = boto3.client("secretsmanager", **kwargs)
    try:
        response = client.get_secret_value(SecretId=name)
    except Exception as e:
        raise RuntimeError(
            f"Falha ao buscar secret '{name}' no AWS Secret Manager: {e}"
        ) from e
    return json.loads(response["SecretString"])


# Campos de bootstrap: sempre do ambiente/.env, nunca sobrescritos pelo secret.
_BOOTSTRAP_FIELDS = frozenset(
    {
        "aws_secret_arn",
        "aws_secret_name",
        "aws_region",
        "aws_endpoint_url",
        "api_host",
        "api_port",
        "interview_max_workers",
        "personas_concurrency",
    }
)


class _AwsSecretSource(PydanticBaseSettingsSource):
    """Fonte de settings que injeta as chaves do AWS Secret Manager.

    Só age quando AWS_SECRET_ARN (ou AWS_SECRET_NAME) está resolvido pelas fontes
    de bootstrap (env OU .env); caso contrário devolve `{}` e a resolução cai para
    env/.env. As chaves do secret (UPPERCASE) são mapeadas para os campos
    (lowercase), exceto as de bootstrap (essas continuam vindo do ambiente/.env).

    Importante: o pydantic-settings NÃO exporta o .env para os.environ; por isso
    a ARN de bootstrap é resolvida chamando as próprias fontes env/dotenv (com
    fallback para os.environ, quando a var vem exportada do processo).
    """

    def __init__(self, settings_cls, env_source, dotenv_source) -> None:
        super().__init__(settings_cls)
        self._env_source = env_source
        self._dotenv_source = dotenv_source

    def get_field_value(self, field, field_name):  # noqa: D102 - contrato da base
        return None, field_name, False

    def _bootstrap(self) -> dict[str, Any]:
        # Normaliza as chaves para lowercase: as fontes env/dotenv devolvem as
        # chaves com o case original das variáveis (ex.: "AWS_SECRET_ARN").
        data: dict[str, Any] = {}
        for src in (self._dotenv_source, self._env_source):  # env vence dotenv
            try:
                for k, v in (src() or {}).items():
                    data[str(k).lower()] = v
            except Exception:  # pragma: no cover - fonte indisponível
                pass
        return data

    def __call__(self) -> dict[str, Any]:
        boot = self._bootstrap()
        arn = (
            boot.get("aws_secret_arn")
            or boot.get("aws_secret_name")
            or os.getenv("AWS_SECRET_ARN")
            or os.getenv("AWS_SECRET_NAME")
            or ""
        )
        if not arn:
            return {}
        region = boot.get("aws_region") or os.getenv("AWS_REGION") or "us-east-1"
        endpoint = boot.get("aws_endpoint_url") or os.getenv("AWS_ENDPOINT_URL") or ""
        secret = _load_aws_secret(arn, region, endpoint)
        return {
            k: v
            for k, v in ((str(x).lower(), y) for x, y in secret.items())
            if k not in _BOOTSTRAP_FIELDS
        }


class Settings(BaseSettings):
    """Configuracao validada do servico de personas."""

    model_config = SettingsConfigDict(
        env_file=".env", extra="ignore", case_sensitive=False
    )

    # --- Bootstrap (sempre do ambiente) ---
    aws_secret_arn: str = Field(
        default="",
        validation_alias=AliasChoices("AWS_SECRET_ARN", "AWS_SECRET_NAME"),
    )
    aws_region: str = "us-east-1"
    aws_endpoint_url: str = ""
    api_host: str = "0.0.0.0"
    api_port: int = 5802
    interview_max_workers: int = 10
    # Grau de concorrência da geração de personas; sanitizado para >= 1.
    personas_concurrency: int = 5

    # --- Banco ---
    database_url: str = ""

    # --- LLM (OpenAI / Azure / LiteLLM) ---
    openai_api_key: str = ""
    azure_openai_endpoint: str = ""
    azure_openai_api_key: str = ""
    azure_openai_api_version: str = "2024-10-21"
    # Gateway LiteLLM (OpenAI-compatível) — mesmas chaves do api-app no secret.
    # Com LLM_PROVIDER=litellm o modelo é o alias LITELLM_CHAT_MODEL (o mesmo do
    # api-app, ex.: `aira-gpt-5.4`); vazio cai no LLM_MODEL.
    litellm_base_url: str = ""
    litellm_api_key: str = ""
    litellm_chat_model: str = ""
    llm_provider: str = "openai"
    llm_model: str = "gpt-5.4"
    # Destino do ledger de consumo (POST /internal/llm-usage no api-app). NÃO tem
    # default: em ECS cada serviço é uma FargateService própria, então um default
    # `localhost:3001` publicaria dentro do PRÓPRIO container — e a publicação é
    # fail-open, logo o evento sumiria sem derrubar nada. Foi assim que o ledger
    # ficou onze dias parado enquanto a geração rodava.
    # `API_APP_URL` é a chave que a plataforma já popula por ambiente (é dela que o
    # api-gateway tira o mesmo upstream); `API_APP_INTERNAL_URL` só existe para o dia
    # em que a rota interna divergir da que o gateway usa.
    # ⚠️ Os quatro nomes são necessários. `validation_alias` DESLIGA o nome do campo
    # como chave de entrada, e o `_AwsSecretSource` entrega as chaves do secret já em
    # minúsculas — só a variante uppercase casaria o env, e o secret (que é de onde
    # vem toda env em runtime) não casaria nada. A precedência é a ordem da tupla.
    api_app_internal_url: str = Field(
        default="",
        validation_alias=AliasChoices(
            "API_APP_INTERNAL_URL",
            "api_app_internal_url",
            "API_APP_URL",
            "api_app_url",
        ),
    )
    # Chamada LLM sem contexto de medicao vira erro em vez de log. Ligado na
    # suite de testes (tests/conftest.py); desligado em producao.
    llm_usage_strict: bool = False

    # --- Redis ---
    # Aceita REDIS_HOST/REDIS_PORT explícitos ou REDIS_URL (padrão do resto da
    # plataforma). Quando REDIS_URL vem preenchido, tem precedência e popula
    # host/port em _derive_redis_from_url — evita cair no default localhost
    # quando o secret só traz REDIS_URL.
    redis_host: str = "localhost"
    redis_port: int = 6379
    redis_url: str = ""

    # --- Orquestração assíncrona ---
    sqs_orchestration_queue_url: str = ""
    internal_orchestration_token: str = ""
    # TTL do ticket do SSE do job assíncrono. MUITO maior que o de gerar-direto
    # porque aqui o ticket é REUTILIZÁVEL: o job roda nas lambdas e o cliente
    # pode reconectar quantas vezes precisar dentro da janela (ROLL-09).
    orquestracao_ticket_ttl_seconds: int = 1800
    # Intervalo de polling do estado do job no Redis. As lambdas escrevem com
    # HSET simples (sem pub/sub), então o stream lê em intervalo fixo.
    orquestracao_stream_poll_seconds: float = 2.0

    # --- SSE ---
    sse_ticket_secret: str = ""
    sse_ticket_ttl_seconds: int = 45
    sse_heartbeat_interval_seconds: int = 20
    # TTL próprio do ticket de gerar-direto (uso único). Maior que o do stream de
    # grupos para dar folga a testes manuais; só é checado no connect do EventSource.
    gerar_direto_ticket_ttl_seconds: int = 120

    # --- Sessão de setup da pesquisa qualitativa ---
    # TTL da chave `pesquisa_setup:{id}`, que liga o custo do roteiro ao da pesquisa.
    # NÃO é prazo de uso do id: o ciclo normal termina em DEL explícito (fim da
    # pesquisa ou descarte da review). Os 7 dias são rede de segurança para quando
    # nenhum dos dois chega — aba fechada, processo derrubado — evitando chave
    # imortal sem impor prazo a um setup que pode ficar aberto de um dia para o
    # outro. Ver `.specs/features/quali-correlation-id-unico/context.md` (D-05).
    pesquisa_setup_ttl_seconds: int = 604800

    # Fallback do segredo do ticket SSE: alguns secrets (ex.: local/aira/app do
    # LocalStack) não trazem SSE_TICKET_SECRET, mas trazem JWT_SECRET_PERSONAS —
    # ambos são segredos HS256 escopados a personas.
    jwt_secret_personas: str = ""

    @field_validator("personas_concurrency", mode="before")
    @classmethod
    def _sanitize_concurrency(cls, v: Any) -> int:
        try:
            return max(1, int(v))
        except (TypeError, ValueError):
            return 3

    @model_validator(mode="after")
    def _validate_database_backend(self) -> "Settings":
        if not (
            self.database_url.startswith("postgresql")
            or self.database_url.startswith("postgres")
        ):
            raise ValueError(
                f"DATABASE_URL com prefixo não suportado: "
                f"'{self.database_url[:30]}...'. Use 'postgresql://...'"
            )
        # Fallback do segredo do ticket SSE quando o secret não traz SSE_TICKET_SECRET.
        if not self.sse_ticket_secret and self.jwt_secret_personas:
            self.sse_ticket_secret = self.jwt_secret_personas
        return self

    @model_validator(mode="after")
    def _validate_usage_sink_url(self) -> "Settings":
        # Falha no BOOT, não na primeira geração: a publicação de consumo é
        # fail-open por desenho (medir custo não pode derrubar geração), então uma
        # URL errada não produz sintoma nenhum — só um log que ninguém lê.
        if not self.api_app_internal_url.strip():
            raise ValueError(
                "Endpoint interno do api-app não configurado: defina API_APP_URL "
                "(ou API_APP_INTERNAL_URL, que tem precedência) no secret do "
                "ambiente. Sem ela o ledger llm_usage_events não recebe evento."
            )
        return self

    @model_validator(mode="after")
    def _derive_redis_from_url(self) -> "Settings":
        # Alinha com o resto da plataforma: quando REDIS_URL está setado, deriva
        # host/port dele (precedência sobre REDIS_HOST/REDIS_PORT). Sem isso, um
        # secret que só expõe REDIS_URL faria o cliente cair no default
        # localhost:6379 (Connection refused).
        if self.redis_url:
            parsed = urlparse(self.redis_url)
            if parsed.hostname:
                self.redis_host = parsed.hostname
            if parsed.port:
                self.redis_port = parsed.port
        return self

    # --- Propriedades derivadas ---

    @property
    def litellm_model(self) -> str:
        """Alias usado no gateway: LITELLM_CHAT_MODEL, senão LLM_MODEL.

        LLM_MODEL é compartilhado com os providers diretos (deployment `gpt-5.4` do
        Azure), que o gateway recusa — daí a env própria.
        """
        return self.litellm_chat_model or self.llm_model

    @property
    def db_backend(self) -> str:
        return "postgresql"

    @property
    def database_backend_log(self) -> str:
        """Descrição do backend SEM expor senha (host:port/path)."""
        p = urlparse(self.database_url)
        return f"postgresql ({p.hostname}:{p.port or 5432}{p.path})"

    @property
    def config_source_log(self) -> str:
        if self.aws_secret_arn:
            return f"AWS Secret Manager (secret: {self.aws_secret_arn})"
        return "environment / .env"

    @property
    def async_database_url(self) -> str:
        """URL com driver asyncpg (usada pela engine async do app)."""
        return _with_driver(self.database_url, "asyncpg")

    @property
    def sync_database_url(self) -> str:
        """URL com driver psycopg2 explícito (usada pelo Alembic).

        Explícito porque o SQLAlchemy 2.1 trocou o driver default de `postgresql://`
        para o psycopg 3, que não é dependência deste serviço.
        """
        return _with_driver(self.database_url, "psycopg2")

    @classmethod
    def settings_customise_sources(
        cls,
        settings_cls,
        init_settings,
        env_settings,
        dotenv_settings,
        file_secret_settings,
    ):
        # Prioridade (maior → menor): init > AWS Secret > env > .env.
        # Quando o secret existe, ele fornece todas as chaves não-bootstrap e
        # vence env/.env, reproduzindo o "todas as variáveis vêm do secret".
        return (
            init_settings,
            _AwsSecretSource(settings_cls, env_settings, dotenv_settings),
            env_settings,
            dotenv_settings,
            file_secret_settings,
        )


def _with_driver(url: str, driver: str) -> str:
    """Normaliza o scheme para postgresql[+driver]://..."""
    _, sep, rest = url.partition("://")
    if not sep:
        return url
    return f"postgresql+{driver}{sep}{rest}" if driver else f"postgresql{sep}{rest}"


@lru_cache
def get_settings() -> Settings:
    return Settings()
