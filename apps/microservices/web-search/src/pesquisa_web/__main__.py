"""Resposta não despachante para ``python -m pesquisa_web``."""

import sys
from collections.abc import Sequence

from .cli import error_payload, print_payload


def main(argv: Sequence[str] | None = None) -> int:
    """Orienta o uso dos dois executáveis sem iniciar uma avaliação.

    Args:
        argv: Argumentos ignorados; o módulo agregado não é executável público.

    Returns:
        Código 2, pois é necessário escolher um dos dois programas explícitos.
    """
    del argv
    print_payload(
        error_payload(
            "CLI_USAGE",
            "Use eval_gpt_researcher CAMINHO_JSON ou "
            "eval_custom_agents CAMINHO_JSON.",
        )
    )
    return 2

if __name__ == "__main__":
    sys.exit(main())
