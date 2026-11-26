"""CLI isolada para validar ou reparar URLs de uma fixture JSON."""

from __future__ import annotations

import asyncio
from collections.abc import Sequence

from hydra.errors import HydraException
from omegaconf.errors import OmegaConfBaseException

from .cli import (
    RESEARCHER_PROFILE,
    build_parser,
    classify_input_error,
    decode_json_document,
    error_payload,
    load_configuration,
    print_payload,
)
from .gpt_researcher_adapter import (
    SourceURLRepairError,
    normalize_source_urls,
    prepare_fixture_source_urls,
)

PROGRAM = "check_source_urls"


def main(argv: Sequence[str] | None = None) -> int:
    """Valida ou repara as URLs de uma fixture sem iniciar a pesquisa.

    Args:
        argv: Argumentos sem o nome do processo.

    Returns:
        Código 0 para sucesso ou 2 para uso ou entrada inválida.
    """
    parser = build_parser(
        PROGRAM,
        "Valida ou repara URLs de uma fixture JSON.",
    )
    parser.add_argument(
        "--mode",
        required=True,
        choices=("validate", "repair_then_validate"),
    )
    parser.add_argument("--configuration")
    try:
        arguments = parser.parse_args(argv)
    except ValueError as error:
        print_payload(error_payload("CLI_USAGE", str(error)))
        return 2

    details = {"input": str(arguments.input), "mode": arguments.mode}
    try:
        case = decode_json_document(arguments.input.read_bytes())
    except (OSError, UnicodeDecodeError, ValueError) as error:
        print_payload(
            error_payload(classify_input_error(error), str(error), details=details)
        )
        return 2
    try:
        configuration = load_configuration(
            arguments.configuration or RESEARCHER_PROFILE
        )
    except (OSError, ValueError, OmegaConfBaseException, HydraException) as error:
        print_payload(error_payload("CONFIG_INVALID", str(error)))
        return 2
    try:
        prepared_case = asyncio.run(
            prepare_fixture_source_urls(
                case,
                source_url_mode=arguments.mode,
                configuration=configuration.source_urls,
            )
        )
        source_urls: list[str] = []
        if isinstance(prepared_case, dict):
            web_search = prepared_case.get("busca_web")
            if isinstance(web_search, dict):
                sites = web_search.get("sites")
                if isinstance(sites, list):
                    source_urls = normalize_source_urls(sites)
    except (OSError, UnicodeDecodeError, ValueError) as error:
        payload = error_payload(
            classify_input_error(error),
            str(error),
            details=details,
        )
        if isinstance(error, SourceURLRepairError):
            payload["source_urls"] = error.source_urls
        print_payload(payload)
        return 2

    print_payload(
        {
            "execution_status": "completed",
            "mode": arguments.mode,
            "source_urls": source_urls,
        }
    )
    return 0
