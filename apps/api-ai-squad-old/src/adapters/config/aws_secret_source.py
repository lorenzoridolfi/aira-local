"""Fonte pydantic-settings que injeta um secret JSON do AWS Secret Manager
(Fatia SM) — espelha o `_AwsSecretSource` da personas-quali.

O secret NÃO vai para `os.environ`: entra como uma *settings source* do pydantic,
com prioridade acima de env/`.env` (ver `LlmEnvSettings.settings_customise_sources`).
`boto3` é importado de forma LAZY (só quando há `AWS_SECRET_ARN`), então o boot
local sem AWS não paga o custo nem exige a lib. Suporta LocalStack via
`AWS_ENDPOINT_URL`, de modo que o ambiente local também leia as credenciais do
Secret Manager (secret `local/aira/app`), como na AWS.
"""

from __future__ import annotations

import json
import os
from typing import Any

from pydantic.fields import FieldInfo
from pydantic_settings import PydanticBaseSettingsSource

# Campos de bootstrap: sempre vêm do ambiente/`.env`, nunca do secret — o secret
# não pode sobrescrever seu próprio ponteiro/endpoint.
_BOOTSTRAP_FIELDS = frozenset(
    {"aws_secret_arn", "aws_secret_name", "aws_region", "aws_endpoint_url"}
)


def _region_from_secret_arn(pointer: str) -> str:
    """Região embutida na ARN do secret — 4º campo de
    `arn:aws:secretsmanager:<região>:<conta>:secret:<nome>`. Nome amigável (ou
    qualquer coisa que não seja ARN de secret) devolve string vazia.

    Vive aqui, junto do adapter do Secret Manager, porque `config.py` também precisa
    dela e importa deste módulo — duplicar a regra em dois lugares é como as duas
    pontas divergem. Ela é a razão pela qual a região não precisa ser declarada fora
    do secret: o ponteiro para o secret já a carrega."""
    partes = pointer.split(":")
    if len(partes) < 5 or partes[0] != "arn" or partes[2] != "secretsmanager":
        return ""
    return partes[3].strip()


def _load_aws_secret(name: str, region: str, endpoint_url: str = "") -> dict[str, Any]:
    """Busca e desserializa um secret JSON do AWS Secret Manager. Import de `boto3`
    lazy — só quando há ARN (boot local sem AWS não precisa da lib). Falha de rede/
    acesso vira `RuntimeError` claro (fail-loud no boot)."""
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


class AwsSecretSource(PydanticBaseSettingsSource):
    """Insere o secret JSON como fonte de settings quando `AWS_SECRET_ARN`/
    `AWS_SECRET_NAME` está definido; caso contrário é no-op (dev local por env/`.env`,
    sem tocar boto3). Chaves UPPERCASE do JSON são lowercased para casar com os
    campos; chaves que não são campo são ignoradas (`extra="ignore"`)."""

    def __init__(
        self,
        settings_cls: type,
        env_source: PydanticBaseSettingsSource,
        dotenv_source: PydanticBaseSettingsSource,
    ) -> None:
        super().__init__(settings_cls)
        self._env_source = env_source
        self._dotenv_source = dotenv_source

    def get_field_value(self, field: FieldInfo, field_name: str) -> tuple[Any, str, bool]:
        # Contrato da base: a resolução real é agregada em __call__.
        return None, field_name, False

    def _bootstrap(self) -> dict[str, Any]:
        """Chaves já resolvidas de env/`.env` (env vence dotenv), em lowercase —
        para achar o ponteiro do secret mesmo quando vem só do `.env`."""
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
            return {}  # sem ARN: dev local por env/.env, nenhuma chamada boto3
        # SEM default de região. O `or "us-east-1"` que estava aqui era o mesmo tipo de
        # queda silenciosa que a spec "nada default" removeu do resto do serviço: com um
        # ponteiro de outra região, o fetch falharia por "secret não existe" em vez de
        # dizer que a região estava errada. Ordem igual à do `config._resolve_aws_region`
        # (env > ARN); no caminho do app a `AWS_REGION` já está no ambiente, posta por
        # `config._inject_secret_env`.
        region = (
            boot.get("aws_region")
            or os.getenv("AWS_REGION")
            or os.getenv("AWS_DEFAULT_REGION")
            or _region_from_secret_arn(arn)
        )
        if not region:
            raise RuntimeError(
                "Região da AWS não resolvida para buscar o secret: defina AWS_REGION "
                "(ou AWS_DEFAULT_REGION), ou use a ARN completa do secret "
                "(arn:aws:secretsmanager:<região>:<conta>:secret:<nome>), de onde a "
                "região é derivada."
            )
        endpoint = boot.get("aws_endpoint_url") or os.getenv("AWS_ENDPOINT_URL") or ""
        secret = _load_aws_secret(arn, region, endpoint)
        return {
            k: v
            for k, v in ((str(x).lower(), y) for x, y in secret.items())
            if k not in _BOOTSTRAP_FIELDS
        }
