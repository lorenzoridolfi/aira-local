"""Verificação sanitizada de credenciais no vault Fernet."""

from __future__ import annotations

from cryptography.fernet import InvalidToken
from omegaconf import DictConfig
from pydantic import SecretStr

from infrastructure.tavily_credentials import TavilyCredentialSource, resolve_tavily_key
from utils.dotenv_vault import DotenvVault

from .cli import project_path


def inspect_credentials(
    configuration: DictConfig,
) -> dict[str, object]:
    """Inspeciona presença e legibilidade sem retornar segredos.

    Args:
        configuration: Configuração de credenciais de um dos programas.

    Returns:
        Estado sanitizado dos arquivos e campos de credenciais.
    """
    result: dict[str, object] = {"llm": {}, "search": {}}
    for label, credential in (
        ("llm", configuration.credentials.llm),
        ("search", configuration.credentials.search),
    ):
        fields = dict(credential.fields)
        vault_path = project_path(credential.vault_path)
        key_path = project_path(credential.key_path)
        section: dict[str, object] = {
            "vault_present": vault_path.is_file(),
            "key_present": key_path.is_file(),
            "fields": {
                name: {"vault_name": vault_name, "present": False}
                for name, vault_name in fields.items()
            },
        }
        if section["vault_present"] and section["key_present"]:
            try:
                values = DotenvVault(key_path).decrypt_dotenv(vault_path)
                section["fields"] = {
                    name: {
                        "vault_name": vault_name,
                        "present": bool(values.get(vault_name, "").strip()),
                    }
                    for name, vault_name in fields.items()
                }
            except (OSError, ValueError, UnicodeDecodeError, InvalidToken):
                section["readable"] = False
            else:
                section["readable"] = True
        result[label] = section
    return result


def resolve_tavily_credential(search: DictConfig) -> SecretStr:
    """Resolve a chave Tavily a partir do bloco ``credentials.search`` do Hydra.

    Args:
        search: Vault, chave externa e nomes de campo das credenciais de busca.

    Returns:
        Credencial Tavily protegida em memória.

    Raises:
        ValueError: Se a credencial não puder ser resolvida.
    """
    return resolve_tavily_key(TavilyCredentialSource(
        vault_path=project_path(search.vault_path),
        key_path=project_path(search.key_path),
        field_name=search.fields.tavily_api_key,
    ))
