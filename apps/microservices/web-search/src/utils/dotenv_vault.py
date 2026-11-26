"""Encrypt and load dotenv files with an external Fernet key."""

import io
from collections.abc import Mapping
from pathlib import Path

from cryptography.fernet import Fernet
from dotenv import dotenv_values


class DotenvVault:
    """Manage encrypted dotenv files using a key stored separately."""

    def __init__(self, key_path: str | Path) -> None:
        """Store the path to the external Fernet key."""
        self.key_path = Path(key_path)

    def generate_key(self) -> Path:
        """Create a Fernet key without replacing an existing key."""
        self.key_path.parent.mkdir(parents=True, exist_ok=True)
        with self.key_path.open("xb") as key_file:
            key_file.write(Fernet.generate_key())
        self.key_path.chmod(0o600)
        return self.key_path

    def encrypt_dotenv(self, source_path: str | Path, dest_path: str | Path) -> Path:
        """Encrypt a plaintext dotenv file."""
        source = Path(source_path)
        destination = Path(dest_path)
        encrypted_data = Fernet(self._read_key()).encrypt(source.read_bytes())
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(encrypted_data)
        return destination

    def decrypt_dotenv(self, enc_env_path: str | Path) -> dict[str, str]:
        """Decrypt and parse literal dotenv values in memory.

        Args:
            enc_env_path: Path to the encrypted dotenv file.

        Returns:
            Assigned values, without expansion of references to other keys.

        Raises:
            OSError: If the encrypted file or key cannot be read.
            cryptography.fernet.InvalidToken: If decryption fails.
        """
        encrypted_content = Path(enc_env_path).read_bytes()
        plaintext = Fernet(self._read_key()).decrypt(encrypted_content).decode()
        values = dotenv_values(stream=io.StringIO(plaintext), interpolate=False)
        return {key: value for key, value in values.items() if value is not None}

    def _read_key(self) -> bytes:
        return self.key_path.read_bytes()


def read_vault_fields(
    vault_path: str | Path, key_path: str | Path, fields: Mapping[str, str]
) -> dict[str, str]:
    """Decrypt a vault and return the mapped fields, rejecting missing values.

    Args:
        vault_path: Encrypted dotenv file.
        key_path: External Fernet key.
        fields: Neutral name mapped to the variable name inside the vault.

    Returns:
        Neutral name mapped to the decrypted value.

    Raises:
        ValueError: If a mapped variable is missing or blank.
    """
    values = DotenvVault(key_path).decrypt_dotenv(vault_path)
    result = {}
    for name, vault_name in fields.items():
        if vault_name not in values or not values[vault_name].strip():
            raise ValueError(f"Missing vault credential: {name} ({vault_name})")
        result[name] = values[vault_name]
    return result
