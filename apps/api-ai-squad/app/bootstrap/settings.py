"""Application settings, read from environment variables and validated at startup.

Secrets may come either directly (``DATABASE_URL``, ``AZURE_OPENAI_API_KEY``...) or as a
pointer to AWS Secrets Manager (``*_SECRET_ARN``). The Azure OpenAI configuration may also
come from the platform's shared JSON secret (``AWS_SECRET_ARN``), as in ``api-ai-squad``.
Pointers are resolved by ``app.bootstrap.secrets.resolve_secrets`` before the container is
built; the settings object only checks that *one of the two* was provided.

No ``.env`` file is read implicitly: a stale ``.env`` in the checkout would silently win
over the real environment. Local runs pass ``--env-file`` explicitly (see the Makefile).
"""

from decimal import Decimal
from enum import StrEnum
from typing import Annotated, Any, Self

from pydantic import (
    AliasChoices,
    BaseModel,
    Field,
    SecretStr,
    ValidationError,
    field_validator,
    model_validator,
)
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

from app.modules.orchestration.domain.run import RunEngineKind


class AppMode(StrEnum):
    API = "api"
    WORKER = "worker"
    ALL = "all"


class LlmProvider(StrEnum):
    AZURE_OPENAI = "azure_openai"
    LITELLM = "litellm"
    FAKE = "fake"


class LlmClient(StrEnum):
    """Which client talks to Azure OpenAI (LG-40): the ``openai`` SDK or LangChain."""

    SDK = "sdk"
    LANGCHAIN = "langchain"


class SearchProvider(StrEnum):
    COHERE = "cohere"
    FAKE = "fake"


class ModelPrice(BaseModel):
    """USD per one million tokens. Covers Azure OpenAI deployments and Cohere models."""

    input_per_million: Decimal = Decimal(0)
    output_per_million: Decimal = Decimal(0)
    cached_input_per_million: Decimal = Decimal(0)


ALL_SCOPES: tuple[str, ...] = ("runs:read", "runs:write", "catalog:admin")
LOCAL_ENV = "local"
# Environments where LLM payloads may be logged on request (never in homolog/prod).
_PAYLOAD_LOGGING_ENVS = frozenset({"local", "dev"})


class InvalidSettingsError(ValueError):
    """Configuration is invalid. The message lists field and reason, never the input values.

    ``pydantic.ValidationError`` keeps the raw input in ``errors()`` even with
    ``hide_input_in_errors``, and for a model-level check that input is the whole
    environment, secrets included. This error is what startup logs instead.
    """


def _sanitize(exc: ValidationError) -> str:
    parts = []
    for error in exc.errors(include_input=False, include_url=False, include_context=False):
        location = ".".join(str(item) for item in error["loc"]) or "settings"
        parts.append(f"{location}: {error['msg']}")
    return "; ".join(parts)


def _default_role_scopes() -> dict[str, list[str]]:
    return {"mjv-admin": list(ALL_SCOPES)}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=None,
        case_sensitive=False,
        extra="ignore",
        # `FOO=` in an env file means "not set", not "empty string".
        env_ignore_empty=True,
        # A ValidationError must never echo a secret back (it ends up in logs).
        hide_input_in_errors=True,
    )

    # ── Application ───────────────────────────────────────────────────────────
    app_name: str = "api-ai-squad-v4"
    env: str = Field(min_length=1)
    app_mode: AppMode = AppMode.ALL
    log_level: str = "INFO"
    cors_origins: Annotated[list[str], NoDecode] = Field(default_factory=list)
    api_host: str = "0.0.0.0"  # noqa: S104 - container binds on all interfaces
    api_port: int = 5804
    max_request_body_bytes: int = Field(default=6 * 1024 * 1024, gt=0)
    max_run_input_bytes: int = Field(default=64 * 1024, gt=0)

    # ── Database ──────────────────────────────────────────────────────────────
    database_url: SecretStr | None = None
    db_secret_arn: str | None = None
    web_search_database_secret_arn: str | None = None
    web_search_entry_queue_url: str | None = None
    db_pool_size: int = Field(default=10, ge=1)
    db_max_overflow: int = Field(default=5, ge=0)
    db_pool_recycle_seconds: int = Field(default=1800, ge=1)
    db_ssl_root_cert: str | None = None

    # ── Redis / ElastiCache ───────────────────────────────────────────────────
    redis_url: SecretStr | None = None
    redis_secret_arn: str | None = None
    redis_tls: bool = True
    redis_cluster_mode: bool = True
    redis_timeout_seconds: float = Field(default=1.0, gt=0)
    redis_breaker_failures: int = Field(default=3, ge=1)
    redis_breaker_cooldown_seconds: float = Field(default=30.0, gt=0)

    # ── Shared platform secret (as in api-ai-squad) ───────────────────────────
    # JSON secret with the platform's config; the Azure OpenAI client is built from it when
    # the AZURE_OPENAI_* variables are not set. AWS_ENDPOINT_URL points boto3 at LocalStack.
    aws_secret_arn: str | None = None
    aws_endpoint_url: str | None = None

    # ── LLM (Azure OpenAI) ────────────────────────────────────────────────────
    llm_provider: LlmProvider = LlmProvider.AZURE_OPENAI
    llm_client: LlmClient = LlmClient.SDK
    azure_openai_endpoint: str | None = None
    azure_openai_api_version: str | None = None
    azure_openai_api_key: SecretStr | None = None
    azure_openai_secret_arn: str | None = None
    azure_openai_orchestrator_deployment: str | None = None
    azure_openai_participant_deployment: str | None = None
    azure_openai_use_responses: bool = True
    orchestrator_reasoning_effort: str | None = None
    participant_reasoning_effort: str | None = None
    llm_max_concurrency: int = Field(default=10, ge=1)
    llm_timeout_seconds: float = Field(default=120.0, gt=0)
    llm_max_retries: int = Field(default=3, ge=0)
    model_pricing: dict[str, ModelPrice] = Field(default_factory=dict)

    # ── LLM (LiteLLM gateway, OpenAI-compatible) ──────────────────────────────
    # Same gateway, key and aliases as api-app/quali; whatever is unset comes from the shared
    # secret (``LITELLM_BASE_URL``, ``LITELLM_API_KEY``, ``LITELLM_CHAT_MODEL``).
    litellm_base_url: str | None = None
    litellm_api_key: SecretStr | None = None
    litellm_orchestrator_model: str | None = None
    litellm_participant_model: str | None = None
    # The gateway's Azure deployment rejects the Responses API (old api-version): Chat
    # Completions by default.
    litellm_use_responses: bool = False
    # Azure ``api-version`` the gateway forwards (sent as ``api_version`` in the body). The
    # proxy turns a Chat Completions call WITH tools into an Azure Responses call, which its
    # model group's old api-version rejects with a 400 — every lens failed so. Unset, it comes
    # from the shared secret (``LITELLM_API_VERSION``, else ``AZURE_OPENAI_API_VERSION``);
    # absent there too = the gateway's own version.
    litellm_api_version: str | None = None
    # Cost ledger (spec LU-09): ``POST {url}/internal/llm-usage`` of the api-app. No default —
    # a ``localhost`` default inside an ECS task is nobody, and the publisher is fail-open, so
    # the ledger went silently empty once (llm-usage-perda-silenciosa). ``API_APP_URL`` is the
    # key the platform already fills per environment; the two others are explicit overrides.
    api_app_internal_url: str | None = Field(
        default=None,
        validation_alias=AliasChoices(
            "api_app_internal_url", "crew_api_app_internal_url", "api_app_url"
        ),
    )
    # Platform model (shared secret ``LLM_MODEL``, e.g. ``gpt-5.4``): the Azure deployment of a
    # model the squad names (the judge's ``quality_gate_judge_model``).
    llm_model: str | None = None
    secret_refresh_seconds: int = Field(default=900, ge=60)

    # ── Search (Cohere) ───────────────────────────────────────────────────────
    search_provider: SearchProvider = SearchProvider.COHERE
    cohere_api_key: SecretStr | None = None
    cohere_secret_arn: str | None = None
    cohere_embed_model: str | None = None
    cohere_rerank_model: str | None = None
    cohere_timeout_seconds: float = Field(default=30.0, gt=0)
    cohere_embed_batch_size: int = Field(default=96, ge=1)
    embedding_dimensions: int = Field(gt=0)

    # ── Engine ────────────────────────────────────────────────────────────────
    worker_max_concurrent_runs: int = Field(default=4, ge=1)
    worker_poll_interval_seconds: float = Field(default=5.0, gt=0)
    lease_ttl_seconds: int = Field(default=120, ge=3)
    recovery_interval_seconds: float = Field(default=30.0, gt=0)
    shutdown_grace_seconds: float = Field(default=60.0, ge=0)
    max_step_attempts: int = Field(default=3, ge=1)
    orchestrator_history_max_chars: int = Field(default=12_000, ge=1)
    dossier_full_context_max_tokens: int = Field(default=30_000, ge=0)
    retrieval_top_k: int = Field(default=8, ge=1)
    dossier_max_bytes: int = Field(default=5_242_880, gt=0)
    default_max_steps: int = Field(default=50, ge=1)
    default_max_total_tokens: int = Field(default=500_000, ge=1)
    default_max_cost_usd: Decimal = Field(default=Decimal("5.00"), gt=0)
    default_max_repeated_delegations: int = Field(default=2, ge=1)
    default_max_delegations_per_step: int = Field(default=5, ge=1)
    default_max_tool_calls: int = Field(default=3, ge=0)
    # D-7/LG-01: engine recorded on each new run (``loop`` until the graph engine's sign-off).
    run_engine_default: RunEngineKind = RunEngineKind.GRAPH

    # ── Session engine (``graph``, design §8; legacy ``v2/config.py`` defaults) ──
    # Lenses of one phase running at once (LangGraph ``max_concurrency``); every model call
    # still takes an ``LlmRateLimiter`` slot.
    session_lens_concurrency: int = Field(default=4, ge=1)
    # on: the lens gets the material catalog and opens it by tool (legacy ``SPAWN_TOOLS``);
    # off: dossier slices and methods are pre-injected in the prompt.
    session_spawn_tools: bool = True
    session_tool_rounds: int = Field(default=4, ge=1)
    # The first tool round is forced (legacy ``SPAWN_TOOLS_FORCE``).
    session_spawn_tools_force: bool = True
    # Phase convocation (CONV-*, decision Q3): before the lenses of a phase, the orchestrator
    # picks the seats (the lens picks its methods, MET-03). Off = every listed seat.
    session_convene: bool = True
    # Model calls of one convocation before it falls back to every seat (1 + 2 retries).
    session_convene_max_attempts: int = Field(default=3, ge=1)
    # Gate question: a phase that pauses (``squad_phase.hitl`` manual/sempre) asks the
    # orchestrator ONE question with 2 to 4 options about what it produced, shown on the gate
    # card. Off = the gate pauses with the fixed review text and no options.
    session_gate_question: bool = True
    # Lens word cap in the prompt, 0 = no cap (legacy ``SPAWN_WORD_CAP``; D-9).
    spawn_word_cap: int = Field(default=0, ge=0)
    # Hard output ceiling of a lens (legacy ``LLM_MAX_TOKENS``, ``SPAWN_TOKEN_HEADROOM``).
    session_llm_max_tokens: int = Field(default=3500, ge=1)
    session_spawn_token_headroom: float = Field(default=1.4, gt=0)
    # Orchestrator calls of the graph engine; unset = the provider default (legacy).
    session_orchestrator_max_output_tokens: int | None = Field(default=None, ge=1)
    prior_direct_max_chars: int = Field(default=8000, ge=1)
    prior_summary_max_chars: int = Field(default=3500, ge=1)
    orch_context_max_chars: int = Field(default=12_000, ge=1)
    orch_section_max_chars: int = Field(default=2800, ge=1)
    dossier_file_max_chars: int = Field(default=45_000, ge=1)
    dossier_agent_max_chars: int = Field(default=100_000, ge=1)
    method_file_max_chars: int = Field(default=6500, ge=1)
    method_agent_max_chars: int = Field(default=9000, ge=1)

    # ── Client corpus (spec ``api-ai-squad-v4-rag-do-cliente``) ──────────────────
    # Bucket of the attachments' originals (``tenants/<tenant>/squad/attachments/…``, D-3).
    # Unset = uploads answer 503 and the rest of the RAG works (RAG-11).
    knowledge_bucket: str | None = None
    knowledge_bucket_region: str | None = None
    # LocalStack/MinIO; unset = ``AWS_ENDPOINT_URL`` (also unset in AWS).
    knowledge_s3_endpoint_url: str | None = None
    # Size of the ORIGINAL file. The upload streams to the bucket out of
    # ``MAX_REQUEST_BODY_BYTES`` (design §3.1), so it may exceed it. The extracted text obeys
    # ``DOSSIER_MAX_BYTES``.
    attachment_max_bytes: int = Field(default=50 * 1024 * 1024, gt=0)
    # Multipart part of that upload: the memory one upload holds; S3 refuses parts under 5 MiB.
    attachment_part_bytes: int = Field(default=8 * 1024 * 1024, ge=5 * 1024 * 1024)
    attachment_url_ttl_seconds: int = Field(default=300, ge=30, le=3600)
    # Map-reduce summary of an attachment (ANX-41): window of one map call, partials merged
    # per reduce call, and the ceiling of the final summary.
    attachment_summary_window_chars: int = Field(default=24_000, ge=1)
    attachment_summary_fanin: int = Field(default=8, ge=2)
    attachment_summary_max_chars: int = Field(default=2000, ge=1)
    # Documents ingested at once per process: bounds the memory and the temporary disk of the
    # attachments' extraction (2 x 50 MiB at most, ANX-43).
    ingestion_concurrency: int = Field(default=2, ge=1)
    # Ceiling of the attachments' context composed into the challenge at session start,
    # split evenly between the summaries (ANX-07). Capped so the block, even in 3-byte UTF-8,
    # fits the ``max_run_input_bytes`` of the run input (64 KiB).
    attachment_context_max_chars: int = Field(default=16_000, ge=1, le=20_000)
    # The attachment events SSE (design §3.7): how often it reads the stored state, and the
    # ceiling after which it gives up with ``failed{timeout}``.
    attachment_events_poll_seconds: float = Field(default=1.0, gt=0)
    attachment_events_max_seconds: float = Field(default=600.0, gt=0)
    # Passages one ``buscar_conhecimento`` call returns and calls one lens may make (0 = the
    # lens does not get the tool).
    knowledge_top_k: int = Field(default=6, ge=1, le=50)
    knowledge_searches_per_lens: int = Field(default=3, ge=0)

    # ── Template deliverable (wave 2, W5; legacy ``v2/config.py`` defaults) ──
    # Output ceiling of every structuring, judge and grounding call (``SYNTH_MAX_TOKENS``).
    deliverable_synth_max_tokens: int = Field(default=4000, ge=1)
    # Caps of the structuring prior and of the judge/grounding bodies
    # (``SYNTH_PRIOR_SECTION_MAX_CHARS`` / ``SYNTH_PRIOR_MAX_CHARS``).
    deliverable_prior_section_max_chars: int = Field(default=5000, ge=1)
    deliverable_prior_max_chars: int = Field(default=24_000, ge=1)
    # Each fragment reads only the phases that feed it (``SYNTH_PRIOR_FOCUS``).
    deliverable_prior_focus: bool = True
    # Quality-gate judge samples (``GATE_SAMPLES``; no database setting, QG-04).
    deliverable_gate_samples: int = Field(default=1, ge=1)
    # Strict JSON Schema on the judge, text contract as fallback (``GATE_JSON_SCHEMA``).
    deliverable_gate_json_schema: bool = True
    # Fragments of one structuring wave at once (the legacy pool of 4).
    deliverable_wave_concurrency: int = Field(default=4, ge=1)
    # Phases the deliverable prior keeps whole (``PRIOR_DIRECT_SYNTHESIS``).
    prior_direct_synthesis: int = Field(default=3, ge=1)

    # ── Auth ──────────────────────────────────────────────────────────────────
    auth_enabled: bool = True
    jwt_issuer: str | None = None
    jwt_audience: str | None = None
    jwks_url: str | None = None
    jwt_public_key: str | None = None
    jwt_algorithms: Annotated[list[str], NoDecode] = Field(default_factory=lambda: ["RS256"])
    role_scopes: dict[str, list[str]] = Field(default_factory=_default_role_scopes)
    default_role_scopes: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["runs:read", "runs:write"]
    )
    # Principal used for every request when AUTH_ENABLED=false (ENV=local only).
    local_auth_sub: str = "local-user"
    local_auth_tenant_id: str = "local-tenant"
    # Display name of that principal (relatório de uso da LLM, D-5).
    local_auth_name: str = "Usuário local"
    jwks_cache_seconds: float = Field(default=600.0, gt=0)
    jwks_timeout_seconds: float = Field(default=3.0, gt=0)

    # ── Observability ─────────────────────────────────────────────────────────
    log_llm_payloads: bool = False
    otel_exporter_otlp_endpoint: str | None = None

    def __init__(self, **values: Any) -> None:
        try:
            super().__init__(**values)
        except ValidationError as exc:
            # `from None`: the chained ValidationError would carry the inputs into tracebacks.
            raise InvalidSettingsError(_sanitize(exc)) from None

    @model_validator(mode="before")
    @classmethod
    def _split_csv_lists(cls, data: object) -> object:
        if not isinstance(data, dict):
            return data
        for key in ("cors_origins", "jwt_algorithms", "default_role_scopes"):
            for candidate in (key, key.upper()):
                value = data.get(candidate)
                if isinstance(value, str):
                    data[candidate] = [item.strip() for item in value.split(",") if item.strip()]
        return data

    @field_validator("llm_provider", mode="before")
    @classmethod
    def _accept_shared_provider_name(cls, value: object) -> object:
        # The platform's shared secret says ``LLM_PROVIDER=azure`` (read by other services too).
        if isinstance(value, str) and value.strip().lower() == "azure":
            return LlmProvider.AZURE_OPENAI
        return value

    @model_validator(mode="after")
    def _check_consistency(self) -> Self:
        errors = [
            *self._auth_errors(),
            *self._database_errors(),
            *self._llm_errors(),
            *self._usage_errors(),
            *self._search_errors(),
            *self._knowledge_errors(),
            *self._observability_errors(),
        ]
        if bool(self.web_search_database_secret_arn) != bool(self.web_search_entry_queue_url):
            errors.append(
                "WEB_SEARCH_DATABASE_SECRET_ARN and WEB_SEARCH_ENTRY_QUEUE_URL must be set together"
            )
        if errors:
            raise ValueError("; ".join(errors))
        return self

    def _auth_errors(self) -> list[str]:
        errors: list[str] = []
        unknown = {
            scope
            for scopes in (*self.role_scopes.values(), self.default_role_scopes)
            for scope in scopes
        } - set(ALL_SCOPES)
        if unknown:
            errors.append(f"unknown scopes in ROLE_SCOPES/DEFAULT_ROLE_SCOPES: {sorted(unknown)}")
        if not self.auth_enabled:
            if self.env != LOCAL_ENV:
                errors.append("AUTH_ENABLED=false is only accepted with ENV=local")
            return errors
        if not self.jwt_issuer or not self.jwt_audience:
            errors.append("JWT_ISSUER and JWT_AUDIENCE are required when AUTH_ENABLED=true")
        if not self.jwks_url and not self.jwt_public_key:
            errors.append("JWKS_URL or JWT_PUBLIC_KEY is required when AUTH_ENABLED=true")
        return errors

    def _knowledge_errors(self) -> list[str]:
        errors: list[str] = []
        if self.knowledge_bucket and not self.knowledge_bucket_region:
            errors.append("KNOWLEDGE_BUCKET requires KNOWLEDGE_BUCKET_REGION")
        return errors

    def _database_errors(self) -> list[str]:
        if self.database_url is None and not self.db_secret_arn:
            return ["DATABASE_URL or DB_SECRET_ARN is required"]
        return []

    def _usage_errors(self) -> list[str]:
        # Every real provider bills (LU-11); only ``fake`` may run without the ledger.
        if (
            self.llm_provider is not LlmProvider.FAKE
            and not (self.api_app_internal_url or "").strip()
        ):
            return [
                "API_APP_INTERNAL_URL or API_APP_URL is required with "
                f"LLM_PROVIDER={self.llm_provider.value} (the api-app's LLM usage ledger)"
            ]
        return []

    def _llm_errors(self) -> list[str]:
        if self.llm_provider is LlmProvider.LITELLM:
            return self._litellm_errors()
        if self.llm_provider is not LlmProvider.AZURE_OPENAI:
            return []
        if self.llm_client is LlmClient.LANGCHAIN and not self.azure_openai_use_responses:
            return ["LLM_CLIENT=langchain requires AZURE_OPENAI_USE_RESPONSES=true"]
        if self.aws_secret_arn:
            # Whatever is missing comes from the shared secret (checked when it is resolved).
            return []
        errors: list[str] = []
        required = {
            "AZURE_OPENAI_ENDPOINT": self.azure_openai_endpoint,
            "AZURE_OPENAI_API_VERSION": self.azure_openai_api_version,
            "AZURE_OPENAI_ORCHESTRATOR_DEPLOYMENT": self.azure_openai_orchestrator_deployment,
            "AZURE_OPENAI_PARTICIPANT_DEPLOYMENT": self.azure_openai_participant_deployment,
        }
        missing = [name for name, value in required.items() if not value]
        if missing:
            errors.append(
                f"LLM_PROVIDER=azure_openai requires {', '.join(missing)} or AWS_SECRET_ARN"
            )
        if self.azure_openai_api_key is None and not self.azure_openai_secret_arn:
            errors.append("AZURE_OPENAI_API_KEY or AZURE_OPENAI_SECRET_ARN is required")
        return errors

    def _litellm_errors(self) -> list[str]:
        if self.llm_client is LlmClient.LANGCHAIN:
            return ["LLM_CLIENT=langchain is only supported with LLM_PROVIDER=azure_openai"]
        if self.aws_secret_arn:
            # Whatever is missing comes from the shared secret (checked when it is resolved).
            return []
        required = {
            "LITELLM_BASE_URL": self.litellm_base_url,
            "LITELLM_API_KEY": self.litellm_api_key,
            "LITELLM_ORCHESTRATOR_MODEL": self.litellm_orchestrator_model,
            "LITELLM_PARTICIPANT_MODEL": self.litellm_participant_model,
        }
        missing = [name for name, value in required.items() if not value]
        if missing:
            return [f"LLM_PROVIDER=litellm requires {', '.join(missing)} or AWS_SECRET_ARN"]
        return []

    def _search_errors(self) -> list[str]:
        if self.search_provider is not SearchProvider.COHERE:
            return []
        errors: list[str] = []
        if not self.cohere_embed_model or not self.cohere_rerank_model:
            errors.append(
                "SEARCH_PROVIDER=cohere requires COHERE_EMBED_MODEL and COHERE_RERANK_MODEL"
            )
        if self.cohere_api_key is None and not self.cohere_secret_arn:
            errors.append("COHERE_API_KEY or COHERE_SECRET_ARN is required")
        return errors

    def _observability_errors(self) -> list[str]:
        if self.log_llm_payloads and self.env not in _PAYLOAD_LOGGING_ENVS:
            return ["LOG_LLM_PAYLOADS=true is only accepted with ENV=local or ENV=dev"]
        return []

    @property
    def is_local(self) -> bool:
        return self.env == LOCAL_ENV

    @property
    def redis_key_prefix(self) -> str:
        return f"{self.app_name}:{self.env}:"
