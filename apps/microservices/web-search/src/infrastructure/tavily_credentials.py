"""Resolução neutra da credencial Tavily, sem dependência da aplicação."""

from dataclasses import dataclass, field
from pathlib import Path

from cryptography.fernet import InvalidToken
from pydantic import SecretStr

from utils.dotenv_vault import DotenvVault


@dataclass(frozen=True)
class TavilyCredentialSource:
    """Origem explícita e privada da chave Tavily."""

    vault_path: Path = field(repr=False)
    key_path: Path = field(repr=False)
    field_name: str = field(repr=False)


def resolve_tavily_key(source: TavilyCredentialSource) -> SecretStr:
    """Descriptografa a chave com diagnóstico independente de origem e conteúdo.

    Args:
        source: Localização e nome do campo conhecidos somente pela infraestrutura.

    Returns:
        Chave protegida contra representação acidental.

    Raises:
        ValueError: Quando a origem não pode ser lida ou a chave está ausente.
    """
    try:
        values = DotenvVault(source.key_path).decrypt_dotenv(source.vault_path)
    except (OSError, ValueError, InvalidToken):
        raise ValueError("TAVILY_CREDENTIAL_UNAVAILABLE") from None
    value = values.get(source.field_name)
    if value is None or not value.strip():
        raise ValueError("TAVILY_CREDENTIAL_MISSING")
    return SecretStr(value)
