"""Utilitários de entrada e saída compartilhados pelas CLIs independentes."""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Literal, Never

from hydra import compose, initialize_config_dir
from omegaconf import DictConfig, OmegaConf
from pydantic import ValidationError

PROJECT_ROOT = Path(__file__).resolve().parents[2]
CONFIGURATION_DIRECTORY = PROJECT_ROOT / "config" / "hydra"
RESEARCHER_PROFILE = "local_researcher"
CUSTOM_AGENTS_PROFILE = "local_custom_agents"


def load_configuration(
    name: str,
    *,
    overrides: tuple[str, ...] = (),
    directory: Path = CONFIGURATION_DIRECTORY,
) -> DictConfig:
    """Compõe um perfil Hydra; o YAML é a única fonte dos parâmetros.

    Args:
        name: Nome do perfil Hydra.
        overrides: Sobrescritas Hydra explícitas.
        directory: Diretório dos perfis.

    Returns:
        Configuração composta pelo Hydra.

    Raises:
        omegaconf.errors.MissingMandatoryValue: Se algum valor ``???`` não for
            preenchido pelo perfil.
    """
    with initialize_config_dir(version_base="1.3", config_dir=str(directory.resolve())):
        configuration = compose(config_name=name, overrides=list(overrides))
    OmegaConf.to_container(configuration, resolve=True, throw_on_missing=True)
    return configuration


def project_path(value: str | Path) -> Path:
    """Resolve um caminho do YAML relativo à raiz do projeto.

    Args:
        value: Caminho absoluto, relativo à raiz ou iniciado por ``~``.

    Returns:
        Caminho absoluto.
    """
    path = Path(value).expanduser()
    return path if path.is_absolute() else PROJECT_ROOT / path

ErrorCode = Literal[
    "CLI_USAGE",
    "INPUT_NOT_FOUND",
    "INPUT_UNREADABLE",
    "INPUT_INVALID_JSON",
    "INPUT_SCHEMA_INVALID",
    "INPUT_INVALID",
    "VALIDACAO_FALHOU",
    "CONFIG_INVALID",
    "CREDENTIALS_INVALID",
    "LIVE_BATTERY_INVALID",
    "QUERY_INVALID",
    "PROVIDER_ERROR",
    "EXECUTION_TIMEOUT",
    "RESEARCH_EMPTY",
    "RESEARCH_NO_SOURCES",
    "QUALITY_VALIDATION_FAILED",
    "PERSISTENCE_FAILED",
    "EXECUTION_CANCELLED",
    "INTERNAL_ERROR",
]


class InvalidJSONNumberError(ValueError):
    """Indica um número recusado na decodificação de JSON."""


def _reject_nonstandard_json_constant(token: str) -> Never:
    """Rejeita constantes fora do padrão JSON.

    Args:
        token: Constante reconhecida pelo decodificador padrão.

    Raises:
        InvalidJSONNumberError: Sempre, pois a constante não é JSON padrão.
    """
    raise InvalidJSONNumberError(f"Constante numérica JSON não permitida: {token}.")


def _parse_finite_json_float(token: str) -> float:
    """Converte um token numérico JSON em um float finito.

    Args:
        token: Token numérico fornecido pelo decodificador.

    Returns:
        Número finito representável como ``float``.

    Raises:
        InvalidJSONNumberError: Se a conversão resultar em infinito.
    """
    value = float(token)
    if not math.isfinite(value):
        raise InvalidJSONNumberError(f"Número JSON não é finito no runtime: {token}.")
    return value


def decode_json_document(content: bytes | str) -> object:
    """Decodifica um documento antes de interpretar seu conteúdo.

    Bytes são decodificados pelo ``json`` conforme a RFC 8259, que detecta
    UTF-8, UTF-16 ou UTF-32; nenhuma codificação é fixada no código.

    Args:
        content: Documento JSON integral, em bytes ou já decodificado.

    Returns:
        Valor JSON decodificado sem projeção semântica.

    Raises:
        json.JSONDecodeError: Se a sintaxe do documento for inválida.
        InvalidJSONNumberError: Se o documento contiver número não finito.
        UnicodeDecodeError: Se os bytes não formarem texto válido.
    """
    return json.loads(
        content,
        parse_constant=_reject_nonstandard_json_constant,
        parse_float=_parse_finite_json_float,
    )


class JsonArgumentParser(argparse.ArgumentParser):
    """Converte erros de argumentos no contrato JSON da CLI."""

    def error(self, message: str) -> Never:
        """Interrompe parsing sem escrever texto livre em stdout.

        Args:
            message: Erro produzido pelo ``argparse``.

        Raises:
            ValueError: Sempre, com a mensagem recebida.
        """
        raise ValueError(message)


def build_parser(program: str, description: str) -> argparse.ArgumentParser:
    """Monta uma CLI de programa único sem abrir credenciais.

    Args:
        program: Nome exato do executável.
        description: Descrição curta apresentada pela ajuda.

    Returns:
        Parser com somente o arquivo JSON posicional.
    """
    parser = JsonArgumentParser(prog=program, description=description)
    parser.add_argument("input", type=Path)
    return parser


def error_payload(
    code: ErrorCode,
    message: str,
    *,
    details: dict[str, object] | None = None,
    artifact_locations: dict[str, str] | None = None,
) -> dict[str, object]:
    """Monta o contrato JSON de erro das CLIs.

    Args:
        code: Código estável do erro.
        message: Mensagem diagnóstica sem segredos.
        details: Detalhes estruturados opcionais.
        artifact_locations: Artefatos que comprovadamente existem.

    Returns:
        Objeto de erro serializável.
    """
    return {
        "execution_status": "failed",
        "error_code": code,
        "message": message,
        "details": {} if details is None else details,
        "artifact_locations": (
            {} if artifact_locations is None else artifact_locations
        ),
    }


def classify_input_error(error: OSError | ValueError) -> ErrorCode:
    """Classifica falhas ocorridas durante a validação externa do JSON.

    Args:
        error: Exceção produzida ao ler ou validar a entrada.

    Returns:
        Código público estável correspondente à falha.
    """
    if isinstance(error, FileNotFoundError):
        return "INPUT_NOT_FOUND"
    if isinstance(error, (OSError, UnicodeDecodeError)):
        return "INPUT_UNREADABLE"
    if isinstance(error, (json.JSONDecodeError, InvalidJSONNumberError)):
        return "INPUT_INVALID_JSON"
    if isinstance(error, ValidationError) and any(
        item["type"] == "json_invalid" for item in error.errors()
    ):
        return "INPUT_INVALID_JSON"
    return "INPUT_SCHEMA_INVALID"


def print_payload(payload: object) -> None:
    """Imprime exatamente um objeto JSON no stdout.

    Args:
        payload: Objeto serializável ou modelo Pydantic.
    """
    value = (
        payload.model_dump(mode="json")
        if hasattr(payload, "model_dump")
        else payload
    )
    json.dump(value, sys.stdout, ensure_ascii=False, allow_nan=False)
    sys.stdout.write("\n")
