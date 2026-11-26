"""
Config do Crew Engine — envs de INFRA/LLM (prefixo `CREW_`) continuam lidas direto
do ambiente / .env como constantes de módulo.

A partir da migração para RDS, o BANCO é a exceção: chega por `Settings`/`get_settings()`,
e a `DATABASE_URL` é resolvida EXCLUSIVAMENTE do AWS Secret Manager (ver
`settings_customise_sources`). Espelha o `api-ai-squad-legacy`: env/.env não alimentam o
campo, e o boot falha alto (sem ecoar credencial) quando a URL não é resolvida.

O schema usa o prefixo do serviço: `CREW_DB_SCHEMA`. O secret da plataforma é
COMPARTILHADO entre os apps, então uma chave sem prefixo (`DB_SCHEMA`) seria ambígua —
e, pior, casaria por nome com o campo `db_schema` do `Settings`, deixando o schema de
outro serviço vencer o nosso em silêncio. Por isso `db_schema` também é filtrado das
fontes de env.
"""

import os
import sys
from functools import lru_cache
from urllib.parse import urlparse

from dotenv import load_dotenv
from pydantic import AliasChoices, Field
from pydantic_settings import (
    BaseSettings,
    PydanticBaseSettingsSource,
    SettingsConfigDict,
)

from adapters.config.aws_secret_source import (
    AwsSecretSource,
    _load_aws_secret,
    _region_from_secret_arn,
)
from adapters.config.exclude_fields_source import ExcludeFieldsSource
from adapters.config.test_db_url_source import TestDbUrlSource

_script_dir = os.path.dirname(os.path.abspath(__file__))
# Raiz do app (pai de `src/`). O código vive em `src/`, mas os ASSETS (.env,
# crew_data/, data/) ficam na raiz — as âncoras de dado/config resolvem contra
# `_app_root`, não contra a pasta do código.
_app_root = os.path.dirname(_script_dir)

# Carrega .env local antes de qualquer getenv (override=False preserva vars do shell).
load_dotenv(os.path.join(_app_root, ".env"), override=False)


# ── Config obrigatória: nenhum default no código ────────────────────────────
# Regra do serviço: nenhum valor que governe o comportamento tem default aqui. Fonte
# ausente = o serviço NÃO SOBE. O motivo é concreto: enquanto havia default, o
# provider caía em `ollama@localhost` (inexistente no Fargate) sempre que o secret
# não chegava, e o sintoma aparecia lá na frente como entregável vazio, não como erro
# de boot.
#
# Os erros são AGREGADOS: o boot coleta tudo o que falta e falha UMA vez com a lista
# completa. Falhar numa env por vez transformaria um deploy em N tentativas.
#
# As mensagens citam SÓ NOMES DE CHAVE, nunca valores: parte destas envs é credencial,
# e um erro de config que ecoa o valor vaza segredo no log de boot (mesma disciplina
# de `require_valid_database_url`, que valida fora do envelope do pydantic por isto).

_config_errors: list[str] = []


class ConfigError(RuntimeError):
    """Config de boot incompleta ou inválida. Nunca carrega valores, só nomes."""


def _raw(name: str) -> str | None:
    """Valor cru do ambiente. `None` = não definida; string vazia = definida e vazia
    (distinção que importa para as envs em que vazio é um valor legítimo)."""
    return os.environ.get(name)


def _required(name: str) -> str:
    """Env obrigatória e não-vazia. Ausente/em branco só REGISTRA o nome — quem
    interrompe é `_raise_on_config_errors()`, para reportar tudo de uma vez."""
    value = _raw(name)
    if value is None or not value.strip():
        _config_errors.append(f"{name}: obrigatória (ausente ou vazia)")
        return ""
    return value.strip()


def _required_defined(name: str) -> str:
    """Env que precisa estar DEFINIDA, mas cujo valor vazio é legítimo (ex.:
    CREW_OLLAMA_REASONING_EFFORT vazio = não enviar o campo ao provider). Sem esta
    variante, 'nada default' viraria 'impossível expressar o valor vazio'."""
    value = _raw(name)
    if value is None:
        _config_errors.append(f"{name}: obrigatória (não definida)")
        return ""
    return value.strip()


def _required_int(name: str) -> int:
    raw = _required(name)
    if not raw:
        return 0
    try:
        return int(raw)
    except ValueError:
        _config_errors.append(f"{name}: deve ser inteiro (valor omitido)")
        return 0


def _required_float(name: str) -> float:
    raw = _required(name)
    if not raw:
        return 0.0
    try:
        return float(raw)
    except ValueError:
        _config_errors.append(f"{name}: deve ser numérica (valor omitido)")
        return 0.0


def _required_bool(name: str) -> bool:
    raw = _required(name).lower()
    if not raw:
        return False
    if raw in ("1", "true", "yes", "on"):
        return True
    if raw in ("0", "false", "no", "off"):
        return False
    _config_errors.append(f"{name}: deve ser booleana (true/false)")
    return False


def _required_one_of(name: str, allowed: tuple[str, ...]) -> str:
    """Env obrigatória restrita a um conjunto. Sem isto, um provider escrito errado
    caía silenciosamente no ramo final de `_make_provider` (Ollama)."""
    raw = _required(name).lower()
    if raw and raw not in allowed:
        _config_errors.append(f"{name}: valor não reconhecido; use um de {'|'.join(allowed)}")
        return ""
    return raw


def _required_first_of(*names: str) -> str:
    """Obrigatória, aceitando aliases (ex.: REDIS_URL | CREW_REDIS_URL). Falha só
    quando NENHUM dos nomes está preenchido."""
    for name in names:
        value = _raw(name)
        if value is not None and value.strip():
            return value.strip()
    _config_errors.append(f"{' | '.join(names)}: obrigatória (nenhuma delas definida)")
    return ""


def _provider_env(name: str) -> str:
    """Env de um bloco de provider. Lida SEM default e SEM exigir aqui: só o provider
    de fato selecionado tem seu bloco cobrado, por `_require_provider_block`. Exigir
    todas tornaria o serviço imbootável por falta de uma credencial que ele não usa."""
    return (_raw(name) or "").strip()


def _require_provider_block(role: str, provider: str, required: dict[str, str]) -> None:
    """Cobra as envs do provider SELECIONADO. `role` ('fases'/'síntese') entra na
    mensagem porque a mesma chave pode faltar por dois motivos diferentes."""
    for name, value in required.items():
        if not value:
            _config_errors.append(f"{name}: obrigatória para {role} com provider '{provider}'")


def _raise_on_config_errors() -> None:
    """Interrompe o boot com a lista completa. Chamado UMA vez, ao fim do módulo."""
    if not _config_errors:
        return
    itens = "\n  - ".join(_config_errors)
    raise ConfigError(
        "Config de boot incompleta. Este serviço não tem defaults: cada valor abaixo "
        "precisa vir do ambiente (secret da plataforma ou .env local).\n"
        f"  - {itens}\n"
        "Nenhum valor é exibido acima, de propósito: parte destas chaves é credencial."
    )


# Chaves que NUNCA vêm do secret para o env: o `DATABASE_URL` é EXCLUSIVO do pydantic
# `Settings` (via AwsSecretSource), por design fail-loud e sem vazar a senha no env;
# as de bootstrap AWS apontam o próprio secret e não podem ser sobrescritas por ele.
_SECRET_ENV_SKIP = frozenset(
    {
        "DATABASE_URL",
        "AWS_SECRET_ARN",
        "AWS_SECRET_NAME",
        "AWS_REGION",
        "AWS_ENDPOINT_URL",
        "AWS_ACCESS_KEY_ID",
        "AWS_SECRET_ACCESS_KEY",
    }
)


def _secret_pointer() -> str:
    """Ponteiro do secret. É o ÚNICO valor de config que não pode morar dentro do
    secret (ovo/galinha), então é também o único que a task definition precisa
    declarar."""
    return (os.getenv("AWS_SECRET_ARN") or os.getenv("AWS_SECRET_NAME") or "").strip()


def _resolve_aws_region(pointer: str) -> str:
    """Região da AWS, na ordem `AWS_REGION` > `AWS_DEFAULT_REGION` > ARN do secret.

    A derivação da ARN existe por uma regra do produto: toda env de config vive no
    Secret Manager e em mais nenhum lugar. A região é a única que o secret não pode
    entregar sobre si mesmo — é preciso conhecê-la para buscá-lo —, e exigi-la da task
    definition abriria de novo a porta que a spec "nada default" fechou (config do
    serviço espalhada fora do secret, divergindo em silêncio). A ARN completa já
    carrega a região, e o projeto já exige a ARN completa como `SecretId`, então o
    ponteiro basta.

    `AWS_DEFAULT_REGION` entra na ordem porque é o nome que o próprio SDK da AWS lê, e
    é o que a task definition de dev define hoje; `AWS_REGION` continua primeiro para
    um override explícito (dev local/LocalStack).

    Sem nenhuma das três, REGISTRA o erro (quem interrompe é
    `_raise_on_config_errors`) — nunca assume uma região."""
    for name in ("AWS_REGION", "AWS_DEFAULT_REGION"):
        value = (_raw(name) or "").strip()
        if value:
            return value
    derivada = _region_from_secret_arn(pointer)
    if derivada:
        return derivada
    _config_errors.append(
        "AWS_REGION: obrigatória e não derivável — nem AWS_REGION nem "
        "AWS_DEFAULT_REGION estão definidas, e o ponteiro do secret não é uma ARN "
        "completa (arn:aws:secretsmanager:<região>:<conta>:secret:<nome>), de onde a "
        "região sairia"
    )
    return ""


def _inject_secret_env() -> None:
    """Injeta o secret do AWS Secret Manager em `os.environ` ANTES das constantes de
    LLM/infra abaixo, para o motor ler a config do MESMO secret compartilhado da
    plataforma (local via LocalStack, prod via secret real) — não só o `DATABASE_URL`.

    Precedência env>secret (`setdefault`): um override em `.env`/shell continua
    vencendo. Não injeta `DATABASE_URL` nem as chaves de bootstrap (ver `_SECRET_ENV_SKIP`).

    FAIL-LOUD (era fail-soft). Esta função é a causa-raiz de uma classe inteira de
    falhas: enquanto o `except` apenas logava, um fetch negado (ex.: a task role sem
    `secretsmanager:GetSecretValue`) fazia TODAS as constantes caírem no default, o
    provider virava `ollama@localhost` — que não existe no Fargate — e o operador só
    descobria pelo entregável vazio, 11 minutos depois. Agora o boot para aqui, com a
    causa no texto do erro.

    Pulado sob pytest: a suíte é hermética (o `.env` aponta o RDS/secret de dev; um
    fetch no import quebraria isso)."""
    if "pytest" in sys.modules:
        return
    arn = _secret_pointer()
    if not arn:
        raise ConfigError(
            "AWS_SECRET_ARN (ou AWS_SECRET_NAME) não definida. Este serviço lê a config "
            "de LLM/infra do secret compartilhado da plataforma e não tem defaults para "
            "cair; sem o ponteiro do secret não há de onde ler."
        )
    region = _resolve_aws_region(arn)
    _raise_on_config_errors()
    # A região resolvida vira canônica no processo: `boto3`, `Settings.aws_region` e o
    # `AwsSecretSource` passam a ler o MESMO valor por `AWS_REGION`, em vez de cada um
    # aplicar sua própria ordem de fallback (era assim que `aws_secret_source` acabava
    # com um `or "us-east-1"` hardcoded). `setdefault` preserva um override explícito.
    os.environ.setdefault("AWS_REGION", region)
    try:
        secret = _load_aws_secret(arn, region, os.environ.get("AWS_ENDPOINT_URL") or "")
    except Exception as exc:  # noqa: BLE001 — reembrulha; sem default para onde cair
        raise ConfigError(
            "Falha ao ler o secret do AWS Secret Manager. O serviço não sobe sem ele: "
            "não há default de provider/modelo para assumir. Verifique o ARN e a "
            "permissão `secretsmanager:GetSecretValue` da task role. "
            f"Causa: {type(exc).__name__}: {exc}"
        ) from exc
    _apply_secret_to_env(secret)


def _apply_secret_to_env(secret: dict) -> None:
    """Aplica o dict do secret em `os.environ` com `setdefault` (env>secret), pulando
    `_SECRET_ENV_SKIP` e valores nulos. Separado de `_inject_secret_env` para ser
    testável sem tocar boto3/rede (o injetor é no-op sob pytest, por design)."""
    for key, value in secret.items():
        if key in _SECRET_ENV_SKIP or value is None:
            continue
        # Env VAZIA conta como ausente: o `.env` local traz `AZURE_OPENAI_API_KEY=` (e
        # outras) sem valor, o `load_dotenv` grava '' no ambiente e um `setdefault` puro
        # deixava o secret sem efeito → "AZURE_OPENAI_API_KEY: obrigatória" no boot.
        if not os.environ.get(key):
            os.environ[key] = str(value)


_inject_secret_env()

# ── Servidor ──────────────────────────────────────────────────────────────
# ⚠ Sem default, aqui NEM no `entrypoint.sh` — e o valor vem do SECRET, não da task
# definition: o entrypoint deixou de ler env justamente porque o shell roda antes de o
# secret ser lido (ver o ⚠ de lá). A porta é contrato de infra, não preferência: a task
# definition mapeia `containerPort: 5802` e o target group do ALB faz health check em
# 5802, então `CREW_API_PORT` no secret PRECISA valer 5802 — divergir não dá erro
# nomeado, dá deploy preso em `IN_PROGRESS` até o ECS matar a task. O dev local usa 5803
# (a 5802 local é do api-personas) e passa pela CLI do uvicorn, não por aqui.
CREW_API_HOST = _required("CREW_API_HOST")
CREW_API_PORT = _required_int("CREW_API_PORT")

# ── Auth do SSE por ticket ──────────────────────────────────────────────────
# O `EventSource` nativo do browser é GET-only e NÃO envia `Authorization`, então
# o gateway isenta o path exato do /stream de JWT e a auth vira um ticket de curta
# duração na query. Mesmo mecanismo do api-personas: JWT HS256 (SSE_TICKET_SECRET)
# + Redis para uso único.
# ⚠ Este segredo tinha um default hardcoded no repositório. Como a rota /squad/* também
# é alcançável direto pelo ALB (sem passar pelo gateway), qualquer um que lesse o código
# forjava ticket de stream. Sem default: multi-instância exige um segredo compartilhado
# real, e um lab local sem ele deve falhar, não assinar com um valor público.
SSE_TICKET_SECRET = _required("CREW_SSE_TICKET_SECRET")
SSE_TICKET_TTL = _required_int("CREW_SSE_TICKET_TTL")
# Redis do uso único. Aceita REDIS_URL (padrão da plataforma, vindo do secret) ou
# CREW_REDIS_URL — uma das duas é obrigatória.
REDIS_URL = _required_first_of("REDIS_URL", "CREW_REDIS_URL")

# ── LLM ───────────────────────────────────────────────────────────────────
PROVIDERS = ("ollama", "groq", "openai", "anthropic", "azure", "litellm", "stub")

# Provider das fases. Sem default: um valor ausente ou escrito errado é erro de boot,
# não uma queda silenciosa para Ollama.
LLM_PROVIDER = _required_one_of("CREW_LLM_PROVIDER", PROVIDERS)
LLM_TEMPERATURE = _required_float("CREW_LLM_TEMPERATURE")
LLM_MAX_TOKENS = _required_int("CREW_LLM_MAX_TOKENS")
# Retries do cliente LLM: repetição do MESMO modelo (o cliente openai respeita
# `retry-after` no 429). Não confundir com troca de provider — essa não existe mais.
LLM_MAX_RETRIES = _required_int("CREW_LLM_MAX_RETRIES")
# Timeout (segundos) por chamada. Sem ele, uma geração travada bloqueia a thread da
# sessão para sempre e o stream fica em keepalive infinito, preso em "running".
LLM_TIMEOUT = _required_float("CREW_LLM_TIMEOUT")

# Concorrência dos spawns por fase (membros do time). 1 serializa; as lentes de uma
# fase são independentes entre si, então o valor é um teto de rate limit do provider,
# não uma restrição da receita.
MAX_WORKERS = _required_int("CREW_MAX_WORKERS")

# Teto de sessões simultâneas. Acima disso o POST /sessions devolve 429. É um teto
# GLOBAL por processo: protege a máquina e a cota do provider.
MAX_CONCURRENT_SESSIONS = _required_int("CREW_MAX_CONCURRENT_SESSIONS")

# Truncagem do contexto das fases (spawns + orquestrador): cap por seção (cada fase)
# + cap total mantém todas as fases representadas, cada uma bounded.
ORCH_SECTION_MAX_CHARS = _required_int("CREW_ORCH_SECTION_MAX_CHARS")
ORCH_CONTEXT_MAX_CHARS = _required_int("CREW_ORCH_CONTEXT_MAX_CHARS")

# ── Provider de síntese (estruturação do entregável) ────────────────────────
# Pode divergir do provider das fases (a estruturação é extração determinística, não
# criação). Sem default e SEM herdar nada do bloco Ollama: era exatamente essa herança
# que mandava a síntese para `localhost:11434` no Fargate e esvaziava o entregável.
SYNTH_PROVIDER = _required_one_of("CREW_SYNTH_PROVIDER", PROVIDERS)
SYNTH_MODEL = _required("CREW_SYNTH_MODEL")
SYNTH_MAX_TOKENS = _required_int("CREW_SYNTH_MAX_TOKENS")
# ⚠ Inerte em reasoning model (gpt-5*/o1/o3/o4): esses rejeitam `temperature` com 400 e
# o provider não a envia. A env existe por força da regra "nada default"; o valor só
# tem efeito em deployment não-reasoning. Ver DV-2 na spec.
SYNTH_TEMPERATURE = _required_float("CREW_SYNTH_TEMPERATURE")
SYNTH_TIMEOUT = _required_float("CREW_SYNTH_TIMEOUT")
# Teto do contexto da síntese. ⚠ Os valores herdados (5000/24000) foram dimensionados
# para a janela de 8192 tokens do qwen3:14b LOCAL; contra um provider de janela maior
# eles truncam o prior sem necessidade. Revise ao trocar de provider de síntese.
SYNTH_PRIOR_SECTION_MAX_CHARS = _required_int("CREW_SYNTH_PRIOR_SECTION_MAX_CHARS")
SYNTH_PRIOR_MAX_CHARS = _required_int("CREW_SYNTH_PRIOR_MAX_CHARS")

# ── Blocos por provider ─────────────────────────────────────────────────────
# Lidos sem default e SEM exigência aqui: só o bloco do provider efetivamente
# selecionado (fases ∪ síntese) é cobrado, mais abaixo. Exigir todos tornaria o
# serviço imbootável por falta de uma credencial que ele não usa.

# Ollama — API compatível com OpenAI em /v1; reusamos o cliente openai.
OLLAMA_BASE_URL = _provider_env("CREW_OLLAMA_BASE_URL")
OLLAMA_MODEL = _provider_env("CREW_OLLAMA_MODEL")
# Thinking do modelo. "none" desliga o raciocínio no compat OpenAI do Ollama (medido:
# 312s → 75s, com MAIS conteúdo). Vazio é um valor LEGÍTIMO: significa não enviar o
# campo, preservando o comportamento do modelo. Daí `_required_defined` lá embaixo.
OLLAMA_REASONING_EFFORT = _provider_env("CREW_OLLAMA_REASONING_EFFORT")
# Base URL própria da síntese (só faz sentido para provider local; sem herança).
SYNTH_BASE_URL = _provider_env("CREW_SYNTH_BASE_URL")

# Groq — API OpenAI-compatível.
GROQ_API_KEY = _provider_env("CREW_GROQ_API_KEY")
GROQ_BASE_URL = _provider_env("CREW_GROQ_BASE_URL")
GROQ_MODEL = _provider_env("CREW_GROQ_MODEL")

# OpenAI.
OPENAI_API_KEY = _provider_env("OPENAI_API_KEY")
OPENAI_MODEL = _provider_env("CREW_OPENAI_MODEL")

# Anthropic / Claude — SDK oficial `anthropic`, NÃO o cliente openai.
ANTHROPIC_API_KEY = _provider_env("ANTHROPIC_API_KEY")
ANTHROPIC_MODEL = _provider_env("CREW_ANTHROPIC_MODEL")
ANTHROPIC_BASE_URL = _provider_env("ANTHROPIC_BASE_URL")  # vazio = endpoint padrão

# Azure OpenAI — cliente AzureOpenAI (endpoint + api_version + deployment). O "modelo"
# enviado ao provider é o NOME DO DEPLOYMENT, não o do modelo base.
AZURE_OPENAI_API_KEY = _provider_env("AZURE_OPENAI_API_KEY")
AZURE_OPENAI_ENDPOINT = _provider_env("AZURE_OPENAI_ENDPOINT")
AZURE_OPENAI_API_VERSION = _provider_env("AZURE_OPENAI_API_VERSION")
AZURE_OPENAI_MODEL = _provider_env("CREW_AZURE_OPENAI_MODEL")  # deployment name

# LiteLLM — gateway OpenAI-compatível do time de infra (reusa o cliente openai com
# `base_url`). URL e key são as MESMAS do api-app/quali no secret compartilhado, daí
# sem prefixo; o modelo das fases é o alias no gateway e é deste serviço.
LITELLM_BASE_URL = _provider_env("LITELLM_BASE_URL")
LITELLM_API_KEY = _provider_env("LITELLM_API_KEY")
LITELLM_MODEL = _provider_env("CREW_LITELLM_MODEL")


def _ollama_requirements(*, synth: bool) -> dict[str, str]:
    """⚠️ O ÚNICO provider assimétrico entre os dois papéis: aqui muda a CHAVE da env, não
    só o conjunto. As fases leem `CREW_OLLAMA_BASE_URL`; a síntese tem endpoint próprio
    em `CREW_SYNTH_BASE_URL`, porque rodar a estruturação noutra máquina/modelo é
    configuração legítima. Por isso este ramo fica FORA da tabela abaixo — numa tabela
    ele viraria uma exceção disfarçada de regra."""
    if synth:
        return {"CREW_SYNTH_BASE_URL": SYNTH_BASE_URL}
    return {"CREW_OLLAMA_BASE_URL": OLLAMA_BASE_URL, "CREW_OLLAMA_MODEL": OLLAMA_MODEL}


def _provider_requirements(provider: str, *, synth: bool) -> dict[str, str]:
    """Envs que um provider exige. `synth=True` NÃO cobra o modelo das fases: o
    deployment/modelo da estruturação é escolha separada (`CREW_SYNTH_MODEL`).

    ⚠️ Errar aqui não produz teste vermelho — produz entregável VAZIO em runtime, com o
    painel marcando 16/16. Foi assim que `CREW_SYNTH_PROVIDER` caiu em ollama@localhost
    no Fargate. Os ramos estão cobertos em `tests/test_config_required.py`.

    A tabela é montada A CADA CHAMADA de propósito: os valores são globais do módulo, e
    um dicionário de nível de módulo os congelaria no import — o que tornaria a função
    surda a qualquer teste (ou script) que ajuste uma env depois."""
    if provider == "ollama":
        return _ollama_requirements(synth=synth)

    # provider → (credenciais sempre exigidas, env do modelo DAS FASES)
    blocos: dict[str, tuple[dict[str, str], tuple[str, str]]] = {
        "azure": (
            {
                "AZURE_OPENAI_API_KEY": AZURE_OPENAI_API_KEY,
                "AZURE_OPENAI_ENDPOINT": AZURE_OPENAI_ENDPOINT,
                "AZURE_OPENAI_API_VERSION": AZURE_OPENAI_API_VERSION,
            },
            ("CREW_AZURE_OPENAI_MODEL", AZURE_OPENAI_MODEL),
        ),
        "groq": (
            {"CREW_GROQ_API_KEY": GROQ_API_KEY, "CREW_GROQ_BASE_URL": GROQ_BASE_URL},
            ("CREW_GROQ_MODEL", GROQ_MODEL),
        ),
        "openai": (
            {"OPENAI_API_KEY": OPENAI_API_KEY},
            ("CREW_OPENAI_MODEL", OPENAI_MODEL),
        ),
        "anthropic": (
            {"ANTHROPIC_API_KEY": ANTHROPIC_API_KEY},
            ("CREW_ANTHROPIC_MODEL", ANTHROPIC_MODEL),
        ),
        "litellm": (
            {"LITELLM_BASE_URL": LITELLM_BASE_URL, "LITELLM_API_KEY": LITELLM_API_KEY},
            ("CREW_LITELLM_MODEL", LITELLM_MODEL),
        ),
    }
    credenciais, modelo = blocos.get(provider, ({}, None))  # desconhecido/stub: nada
    if synth or modelo is None:
        return dict(credenciais)
    chave, valor = modelo
    return {**credenciais, chave: valor}


if LLM_PROVIDER:
    _require_provider_block("fases", LLM_PROVIDER, _provider_requirements(LLM_PROVIDER, synth=False))
if SYNTH_PROVIDER:
    _require_provider_block(
        "síntese", SYNTH_PROVIDER, _provider_requirements(SYNTH_PROVIDER, synth=True)
    )
# Envs cujo valor VAZIO é legítimo: exigimos que estejam definidas, não preenchidas.
if "ollama" in (LLM_PROVIDER, SYNTH_PROVIDER):
    _required_defined("CREW_OLLAMA_REASONING_EFFORT")
if "anthropic" in (LLM_PROVIDER, SYNTH_PROVIDER):
    _required_defined("ANTHROPIC_BASE_URL")


def active_model() -> str:
    """Modelo do provider das fases — usado pelo /health e nos logs."""
    modelo = {
        "groq": GROQ_MODEL,
        "openai": OPENAI_MODEL,
        "anthropic": ANTHROPIC_MODEL,
        "azure": AZURE_OPENAI_MODEL,
        "litellm": LITELLM_MODEL,
        "ollama": OLLAMA_MODEL,
        "stub": "stub",
    }.get(LLM_PROVIDER)
    if modelo is None:
        raise ConfigError(f"CREW_LLM_PROVIDER='{LLM_PROVIDER}' não tem modelo associado.")
    return modelo

# ── Dados do crew_v1 (markdown = dado) ──────────────────────────────────────
# Receita/agentes/dossiês. Caminho RELATIVO resolve contra a raiz do app (não o CWD),
# permitindo apontar o skill vivo do repo; absoluto passa intacto. Sem default: a cópia
# vendorizada em `crew_data/` continua sendo o valor usual, mas declarado, não assumido.
CREW_SKILL_DIR = os.path.abspath(os.path.join(_app_root, _required("CREW_SKILL_DIR")))

# Manifestos de time (o binding papel→agente). Derivado de `CREW_SKILL_DIR`, não
# configurável — não é escolha de ninguém.
#
# Desde 2026-07-31 os manifestos vivem DENTRO do corpus (`crew_data/squads/`), e não mais
# na pasta irmã `data/squads/`. Derivar daqui é o que faz o corpus ser UMA pasta: apontar
# `CREW_SKILL_DIR` para outro checkout passa a levar os manifestos junto, em vez de
# misturar o corpus de um lugar com os times de outro — que era o modo silencioso de rodar
# receita nova contra time velho.
SQUADS_DIR = os.path.join(CREW_SKILL_DIR, "squads")

# ── Origem do corpus: banco × arquivo ───────────────────────────────────────
# `db` lê as tabelas `crew_*` (o padrão operacional desde o MR !233); `files` lê os
# arquivos de `CREW_SKILL_DIR` + `SQUADS_DIR`. A escolha vale para o serviço inteiro e é
# feita no BOOT — não há troca em runtime, e nenhum caminho de código muda de origem
# sozinho: um fallback automático "banco falhou, lê do disco" mascararia corpus defasado
# exatamente como o default de provider mascarava síntese quebrada.
#
# Sem default, como toda env deste serviço: o modo em que ele roda é a última coisa que
# pode ser adivinhada.
CORPUS_SOURCE = _required_one_of("CREW_CORPUS_SOURCE", ("db", "files"))


def _require_corpus_dir(rotulo: str, caminho: str) -> None:
    """Exige uma pasta do corpus — só chamada no modo `files`.

    A mensagem cita o CAMINHO RESOLVIDO, abrindo exceção consciente à regra "só nomes de
    chave" das demais envs: aquela regra existe porque parte delas é credencial, e um
    caminho de pasta não é. Sem o caminho, um `CREW_SKILL_DIR` relativo errado vira caça
    ao tesouro — o valor da env e o diretório em que ele resolve não são a mesma string.
    """
    if not os.path.isdir(caminho):
        _config_errors.append(
            f"{rotulo}: com CREW_CORPUS_SOURCE=files, precisa ser um diretório existente "
            f"(resolvido: {caminho})"
        )


if CORPUS_SOURCE == "files":
    # Falha no BOOT, não na primeira sessão: descobrir na primeira sessão é descobrir
    # depois de o cliente já ter esperado. `SQUADS_DIR` continua sendo cobrado à parte
    # mesmo agora que é subpasta de `CREW_SKILL_DIR`: um corpus sem `squads/` passa na
    # checagem do pai e não monta um time sequer — e o sintoma apareceria como "catálogo
    # vazio", não como config errada.
    _require_corpus_dir("CREW_SKILL_DIR", CREW_SKILL_DIR)
    _require_corpus_dir("SQUADS_DIR", SQUADS_DIR)


def corpus_backend_log() -> str:
    """Descrição da origem ativa do corpus, para o log de boot.

    Mesmo padrão de `Settings.database_backend_log`: string pronta e testável sem subir
    nada. O log de boot é onde o operador lê em que modo o serviço está — e essa é a
    única superfície que o diz. `/health` NÃO expõe a origem: a rota é pública e
    alcançável direto pelo ALB, e o que o serviço lê é reconhecimento de graça.
    """
    if CORPUS_SOURCE == "files":
        return f"arquivo ({CREW_SKILL_DIR}, manifestos em {SQUADS_DIR})"
    return f"banco (schema {CREW_DB_SCHEMA}, tabelas crew_*)"

# ── Dossiês (grounding) ─────────────────────────────────────────────────────
# Cap do texto de dossiê injetado no spawn: dossiê + prior + persona + saída precisam
# caber na janela do modelo. Cap por arquivo + total.
DOSSIER_FILE_MAX_CHARS = _required_int("CREW_DOSSIER_FILE_MAX_CHARS")
DOSSIER_MAX_CHARS = _required_int("CREW_DOSSIER_MAX_CHARS")

# ── Coleta de consumo de LLM (`llm_usage`) ──────────────────────────────────
# O motor publica um evento de consumo por resposta do provedor no ledger de custo do
# `api-app` (`POST /internal/llm-usage`). É o que torna o custo de uma sessão de squad
# atribuível a um cliente — o `medindo()`/`timing` local mede latência e agrega por
# bloco, não sabe de tenant e não sai do processo.
#
# ⚠ SEM CHAVE DE LIGAR/DESLIGAR, e é decisão, não esquecimento. A coleta era governada
# por `CREW_LLM_USAGE_ENABLED`, que nasceu `false` no `.env.example` e no
# `provision-aws.mjs` — ou seja, o default de TODO ambiente era não medir, e o buraco
# no ledger só aparecia quando alguém perguntava por que a tabela estava vazia. Custo
# de sessão é dado de negócio, não instrumento opcional: o sink sobe sempre, e a única
# coisa que resta configurável é PARA ONDE ele publica.
#
# Isto não reintroduz o risco que a env cobria (serviço sem `api-app` ao lado): o sink
# é fail-open ponta a ponta — fila não-bloqueante, retry só em falha transitória e
# breaker que para de tentar depois de 5 falhas. Um lab sem `api-app` loga e segue.

# A ÚNICA env que sobra da feature, e é OPCIONAL: o endereço do `api-app` muda por
# ambiente (localhost no lab, service discovery em AWS), então ele não pode ser
# constante — mas também não pode ser obrigatório, senão volta a ser uma chave sem a
# qual o serviço não sobe. O default é o mesmo que o `provision-aws.mjs` já usava como
# último recurso, e o boot LOGA a URL efetiva: um ambiente apontando para o lugar
# errado se denuncia na primeira linha do log, não semanas depois na fatura.
DEFAULT_API_APP_INTERNAL_URL = "http://localhost:3001"
API_APP_INTERNAL_URL = (
    _raw("CREW_API_APP_INTERNAL_URL") or ""
).strip() or DEFAULT_API_APP_INTERNAL_URL

# Modo estrito: com `True`, uma chamada LLM que aconteça FORA de um bloco
# `medindo(usage_id=…)` levanta em vez de só logar. É o mecanismo que barra a
# regressão — um 13º ponto de chamada que nasça sem escopo não produz evento nenhum, e
# sem strict isso é uma linha de log que ninguém lê contra uma fatura que não fecha.
#
# ⚠ CONSTANTE, não env, e `False` é o valor de PRODUÇÃO: derrubar uma geração já
# concluída para reclamar de telemetria seria trocar o problema por um pior. O único
# consumidor do `True` é a suíte, pela fixture `usage_strict`, que faz
# `monkeypatch.setattr(config, "LLM_USAGE_STRICT", True)` no teste que quer o dente —
# `_publica_usage` relê o atributo a cada chamada, então a fixture basta. Como env ela
# só oferecia uma forma de alguém ligar strict em produção por engano.
LLM_USAGE_STRICT = False

# ── Banco: envs exigidas aqui, valores entregues ao pydantic ────────────────
# Exigidas NESTE bloco, e não como campo obrigatório do `Settings`: um campo pydantic
# sem default levanta `ValidationError`, que anexa à mensagem o dict MESCLADO das
# sources — e esse dict contém a `DATABASE_URL` com a senha. Validar aqui mantém a
# exigência sem reintroduzir o vazamento que `require_valid_database_url` evita.
CREW_DB_SCHEMA = _required("CREW_DB_SCHEMA")
# Mesma resolução do bloco do secret (env > ARN), e não `_required("AWS_REGION")`: no
# caminho de produção `_inject_secret_env` já deixou `AWS_REGION` no ambiente, mas no
# caminho hermético da suíte (injetor em no-op sob pytest) ela pode não estar — e ali a
# ARN do ponteiro é a fonte legítima. Reusar a função mantém uma regra só.
AWS_REGION = _resolve_aws_region(_secret_pointer())
DB_POOL_SIZE = _required_int("CREW_DB_POOL_SIZE")
DB_MAX_OVERFLOW = _required_int("CREW_DB_MAX_OVERFLOW")
DB_POOL_RECYCLE = _required_int("CREW_DB_POOL_RECYCLE")
DB_ECHO_SQL = _required_bool("CREW_DB_ECHO_SQL")

# Última linha da config de módulo: daqui em diante, qualquer constante acima que
# faltasse já foi registrada. Uma falha só, com a lista inteira.
_raise_on_config_errors()


# ── Banco (RDS/Postgres — schema dedicado `crew`) ───────────────────────────
# Portado do `api-ai-squad-legacy/src/config.py`, trimado para os campos de BANCO
# (as envs `CREW_*` de LLM/infra continuam como constantes de módulo acima). A
# `DATABASE_URL` vem SÓ do AWS Secret Manager; `env`/`.env` não a alimentam.
class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=os.path.join(_app_root, ".env"),
        extra="ignore",
        case_sensitive=False,
        # DESLIGADO de propósito: ligar faria os campos aceitarem o nome nu além do
        # alias, quebrando a precedência secret>env (ver legacy config.py).
        populate_by_name=False,
    )

    # Bootstrap AWS (sempre de env/.env; apontam o secret, nunca vêm dele).
    # `aws_secret_arn` mantém `default=""` de propósito: a ausência já é fail-loud em
    # `_inject_secret_env`, e a suíte o ZERA para permanecer hermética. Torná-lo
    # obrigatório aqui trocaria um erro nosso e legível por um `ValidationError` do
    # pydantic — que ecoa o dict mesclado das sources, com a senha do banco dentro.
    aws_secret_arn: str = Field(  # AWS_SECRET_ARN | AWS_SECRET_NAME
        default="", validation_alias=AliasChoices("AWS_SECRET_ARN", "AWS_SECRET_NAME")
    )
    # Os valores abaixo NÃO são defaults: são as constantes já exigidas do ambiente no
    # bloco acima. Entram como default do campo apenas para não passar pelo caminho de
    # campo-obrigatório do pydantic (ver comentário do bloco "Banco").
    aws_region: str = AWS_REGION         # AWS_REGION
    aws_endpoint_url: str = ""           # AWS_ENDPOINT_URL (vazio = AWS real, não LocalStack)

    # A URL do banco vem EXCLUSIVAMENTE do AWS Secret Manager. Sem default e SEM
    # `validation_alias`: o nome do campo É a chave que o `AwsSecretSource` entrega
    # (lowercased). Pôr alias faria as fontes emitirem chaves distintas e o alias
    # (env) venceria o secret em silêncio.
    database_url: str = ""
    # Schema dedicado do serviço no RDS (isolado do `ai_squad`, do api-ai-squad-legacy,
    # que coexiste no mesmo airadb). Vem de CREW_DB_SCHEMA e casa com `models.SCHEMA` e o
    # `_SCHEMA` das migrations.
    db_schema: str = CREW_DB_SCHEMA

    # Tuning do pool SQLAlchemy/asyncpg (SEM alias, mesmo motivo de database_url).
    pool_size: int = DB_POOL_SIZE
    max_overflow: int = DB_MAX_OVERFLOW
    pool_recycle: int = DB_POOL_RECYCLE
    echo_sql: bool = DB_ECHO_SQL

    @property
    def async_database_url(self) -> str:
        """URL com driver asyncpg (engine async da aplicação)."""
        return _with_driver(self.database_url, "asyncpg")

    @property
    def sync_database_url(self) -> str:
        """URL libpq crua (`postgresql://`) — usada pelo Alembic (psycopg2)."""
        return _with_driver(self.database_url, "")

    @property
    def database_backend_log(self) -> str:
        """Descrição do backend SEM expor senha (só host:port/database + schema)."""
        p = urlparse(self.database_url)
        return f"postgresql ({p.hostname}:{p.port or 5432}{p.path}, schema={self.db_schema})"

    @classmethod
    def settings_customise_sources(
        cls,
        settings_cls: type[BaseSettings],
        init_settings: PydanticBaseSettingsSource,
        env_settings: PydanticBaseSettingsSource,
        dotenv_settings: PydanticBaseSettingsSource,
        file_secret_settings: PydanticBaseSettingsSource,
    ) -> tuple[PydanticBaseSettingsSource, ...]:
        # Precedência: init > AWS Secret > AI_SQUAD_TEST_DB > env(filtrado)
        # > .env(filtrado) > file_secret. O `ExcludeFieldsSource` é o que torna o
        # Secret Manager a ÚNICA fonte da URL do banco; `TestDbUrlSource`
        # (AI_SQUAD_TEST_DB) fica abaixo do secret, só para a suíte `-m pg`.
        #
        # `db_schema` entra no filtro junto com `database_url`, e o motivo é o rename
        # `DB_SCHEMA` → `CREW_DB_SCHEMA`: o campo se chama `db_schema`, então o pydantic
        # continuaria casando com uma env `DB_SCHEMA` sem prefixo. Como o secret é
        # COMPARTILHADO pela plataforma, uma chave `DB_SCHEMA` de outro serviço vazaria
        # para cá e venceria o `CREW_DB_SCHEMA` — apontando o ORM para o schema de outro
        # app, em silêncio. O valor legítimo já chega por `CREW_DB_SCHEMA` (constante).
        filtrados = frozenset({"database_url", "db_schema"})
        return (
            init_settings,
            AwsSecretSource(settings_cls, env_settings, dotenv_settings),
            TestDbUrlSource(settings_cls),
            ExcludeFieldsSource(settings_cls, env_settings, filtrados),
            ExcludeFieldsSource(settings_cls, dotenv_settings, filtrados),
            file_secret_settings,
        )


def _with_driver(url: str, driver: str) -> str:
    """Normaliza o scheme para `postgresql[+driver]://...` (aceita a forma curta
    `postgres://` que o RDS ainda emite). URL vazia/sem scheme passa reto."""
    # O scheme original é descartado de propósito: a normalização o SUBSTITUI por
    # `postgresql[+driver]`, seja ele `postgres`, `postgresql` ou outro.
    _, sep, rest = url.partition("://")
    if not sep:
        return url
    return f"postgresql+{driver}{sep}{rest}" if driver else f"postgresql{sep}{rest}"


class DatabaseUrlError(ValueError):
    """A URL do banco não foi resolvida, ou não é Postgres."""


def require_valid_database_url(url: str) -> None:
    """Valida a URL do banco FORA do envelope do pydantic — o `ValidationError`
    anexaria o dict MESCLADO das sources (que contém a credencial do secret) à
    mensagem, vazando a senha no log de boot. Aqui a exceção é nossa e o valor
    inválido NUNCA é ecoado."""
    if not url:
        raise DatabaseUrlError(
            "DATABASE_URL não foi resolvido. Este serviço lê a URL do banco "
            "EXCLUSIVAMENTE do AWS Secret Manager: defina AWS_SECRET_ARN (ou "
            "AWS_SECRET_NAME) apontando para um secret que contenha a chave "
            "DATABASE_URL. Exportar DATABASE_URL no ambiente não tem efeito, por "
            "design. Para a suíte de integração, use AI_SQUAD_TEST_DB."
        )
    if not url.startswith("postgres"):
        raise DatabaseUrlError(
            "DATABASE_URL deve ser um Postgres (postgresql://... ou "
            "postgresql+asyncpg://...); o valor resolvido usa outro backend "
            "(valor omitido por conter credencial)."
        )


@lru_cache
def get_settings() -> Settings:
    """Ponto de entrada único das settings de banco — é aqui que a URL é validada.
    `db.py` e o `alembic/env.py` passam por aqui, então nenhum caminho de produção
    escapa da checagem."""
    settings = Settings()
    require_valid_database_url(settings.database_url)
    return settings
