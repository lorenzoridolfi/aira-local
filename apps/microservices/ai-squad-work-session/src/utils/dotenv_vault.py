"""Encrypt and load dotenv files with an external Fernet key."""

import io
import os
from collections.abc import MutableMapping
from pathlib import Path

from cryptography.fernet import Fernet
from dotenv import dotenv_values


class DotenvVault:
    """Manage encrypted dotenv files using a key stored separately.

    Attributes:
        key_path: Path to the external Fernet key.
    """

    def __init__(self, key_path: str | Path) -> None:
        """Initialize the vault.

        Args:
            key_path: Path to the external Fernet key.
        """
        self.key_path = Path(key_path)

    def generate_key(self) -> Path:
        """Create a Fernet key without replacing an existing key.

        Returns:
            Path to the generated key.

        Raises:
            FileExistsError: If the configured key already exists.
        """
        self.key_path.parent.mkdir(parents=True, exist_ok=True)
        with self.key_path.open("xb") as key_file:
            key_file.write(Fernet.generate_key())
        self.key_path.chmod(0o600)
        return self.key_path

    def encrypt_dotenv(
        self,
        source_path: str | Path,
        dest_path: str | Path,
    ) -> Path:
        """Encrypt a plaintext dotenv file.

        Args:
            source_path: Plaintext dotenv file.
            dest_path: Destination for the encrypted payload.

        Returns:
            Path to the encrypted file.
        """
        source = Path(source_path)
        destination = Path(dest_path)
        encrypted_data = Fernet(self._read_key()).encrypt(source.read_bytes())
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(encrypted_data)
        return destination

    def decrypt_dotenv(self, enc_env_path: str | Path) -> dict[str, str]:
        """Decrypt and parse an encrypted dotenv file in memory.

        Args:
            enc_env_path: Encrypted dotenv file.

        Returns:
            Parsed variables whose values are not null.
        """
        encrypted_content = Path(enc_env_path).read_bytes()
        plaintext = Fernet(self._read_key()).decrypt(encrypted_content).decode()
        values = dotenv_values(stream=io.StringIO(plaintext))
        return {key: value for key, value in values.items() if value is not None}

    def load_to_environ(
        self,
        enc_env_path: str | Path,
        environ: MutableMapping[str, str] | None = None,
    ) -> dict[str, str]:
        """Decrypt a dotenv file and copy its values to an environment mapping.

        Args:
            enc_env_path: Encrypted dotenv file.
            environ: Destination mapping. Defaults to ``os.environ``.

        Returns:
            Variables loaded from the encrypted file.
        """
        values = self.decrypt_dotenv(enc_env_path)
        destination = os.environ if environ is None else environ
        destination.update(values)
        return values

    def _read_key(self) -> bytes:
        """Read the configured Fernet key.

        Returns:
            Raw Fernet key bytes.
        """
        return self.key_path.read_bytes()
