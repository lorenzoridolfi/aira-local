"""Injeção do secret em `os.environ` (config._apply_secret_to_env).

O motor lê a config de LLM/infra por env (constantes `os.getenv` com prefixo CREW_);
no boot, o secret compartilhado é injetado no env para o crew ler a config do MESMO
secret da plataforma. Aqui cobrimos a parte PURA (sem boto3/rede): precedência env>secret,
skip do DATABASE_URL/bootstrap, e valores nulos ignorados. O injetor completo
(`_inject_secret_env`) é no-op sob pytest, por design (suíte hermética).
"""

import config


def test_setdefault_env_vence_secret(monkeypatch):
    monkeypatch.setenv("CREW_LLM_PROVIDER", "ollama")  # override local já setado
    config._apply_secret_to_env({"CREW_LLM_PROVIDER": "azure"})
    assert config.os.environ["CREW_LLM_PROVIDER"] == "ollama"  # env vence


def test_preenche_o_que_falta(monkeypatch):
    monkeypatch.delenv("CREW_AZURE_OPENAI_MODEL", raising=False)
    config._apply_secret_to_env({"CREW_AZURE_OPENAI_MODEL": "gpt-5.4"})
    assert config.os.environ["CREW_AZURE_OPENAI_MODEL"] == "gpt-5.4"


def test_env_vazia_e_preenchida_pelo_secret(monkeypatch):
    # `.env` com `AZURE_OPENAI_API_KEY=` → load_dotenv grava '' no ambiente.
    monkeypatch.setenv("AZURE_OPENAI_API_KEY", "")
    config._apply_secret_to_env({"AZURE_OPENAI_API_KEY": "chave-do-secret"})
    assert config.os.environ["AZURE_OPENAI_API_KEY"] == "chave-do-secret"


def test_nao_injeta_database_url_nem_bootstrap(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("AWS_SECRET_ARN", raising=False)
    # A injeção é `setdefault` (env vence secret) e o conftest agora popula o ambiente
    # da suíte — inclusive REDIS_URL. Sem limpar, este teste provaria o oposto do que
    # afirma: a chave "não injetada" só teria sido preservada.
    monkeypatch.delenv("REDIS_URL", raising=False)
    config._apply_secret_to_env(
        {"DATABASE_URL": "postgresql://x", "AWS_SECRET_ARN": "arn:zzz", "REDIS_URL": "redis://h:6379"}
    )
    # DATABASE_URL segue exclusivo do pydantic Settings; bootstrap não é sobrescrito.
    assert "DATABASE_URL" not in config.os.environ
    assert "AWS_SECRET_ARN" not in config.os.environ
    # Uma chave normal (REDIS_URL) é injetada.
    assert config.os.environ["REDIS_URL"] == "redis://h:6379"


def test_valor_nulo_ignorado(monkeypatch):
    monkeypatch.delenv("AZURE_OPENAI_ENDPOINT", raising=False)
    config._apply_secret_to_env({"AZURE_OPENAI_ENDPOINT": None})
    assert "AZURE_OPENAI_ENDPOINT" not in config.os.environ
