"""Reflow determinístico de texto extraído de PDF.

Recompõe o conteúdo de fontes originadas de PDF, cuja extração produz
quebras de linha no meio de frases e rodapés repetidos por página, para
que citações literais do pós-processamento casem com o texto canônico.
"""

import itertools
import statistics
from collections import Counter

from omegaconf import DictConfig

TERMINAL_PUNCTUATION = (".", "?", "!", ":", ";")


def reflow(content: str, *, configuration: DictConfig) -> str:
    """Recompõe texto extraído de PDF removendo artefatos de extração.

    Args:
        content: Texto bruto extraído de PDF, com quebras de linha no meio
            de frases, hifenização tipográfica em fim de linha e rodapés
            repetidos por página.
        configuration: Limiares de reflow selecionados no Hydra.

    Returns:
        Texto com linhas quebradas no meio de frase reunidas com espaço,
        linhas terminadas em hífen reunidas sem espaço mantendo o hífen e
        rodapés repetidos removidos.
    """
    lines = _drop_repeated_lines(content.split("\n"), configuration)
    return "\n".join(_join_wrapped(lines))


def looks_like_pdf_extract(content: str, *, configuration: DictConfig) -> bool:
    """Detecta a assinatura de texto extraído de PDF pelo conteúdo.

    Args:
        content: Conteúdo integral da fonte a examinar.
        configuration: Limiares de detecção selecionados no Hydra.

    Returns:
        Verdadeiro quando o texto apresenta quebras no meio de frase em
        alta proporção, linhas curtas e volume mínimo de linhas, padrão
        observado em extrações de PDF.

    Note:
        Limiares ancorados nas 35 fontes reais do run
        ``20261027T105201.932093Z``: PDFs com razão de quebras de 0.49
        (PL 2.338/2023, mediana 74) e 0.32 (Pesquisa Febraban, mediana
        21); todas as 33 fontes HTML ficaram em no máximo 0.12.
    """
    lines = [line.strip() for line in content.split("\n") if line.strip()]
    if len(lines) < max(2, configuration.min_non_empty_lines):
        return False
    median_length = statistics.median(len(line) for line in lines)
    if median_length > configuration.max_median_line_length:
        return False
    breaks = sum(
        1
        for current, following in itertools.pairwise(lines)
        if not current.endswith(TERMINAL_PUNCTUATION)
        and not current.endswith("-")
        and following[:1].islower()
    )
    return breaks / (len(lines) - 1) >= configuration.min_mid_sentence_break_ratio


def _drop_repeated_lines(
    lines: list[str], configuration: DictConfig
) -> list[str]:
    """Remove rodapés e cabeçalhos repetidos por página do documento.

    Args:
        lines: Linhas do documento original.
        configuration: Limiares de repetição selecionados no Hydra.

    Returns:
        Linhas sem ocorrências curtas repetidas acima do limiar, em documentos
        com o volume mínimo exigido pela configuração.
    """
    if len(lines) < configuration.repeated_line_min_total_lines:
        return lines
    counts = Counter(line.strip() for line in lines if line.strip())
    return [
        line
        for line in lines
        if not line.strip()
        or counts[line.strip()] < configuration.repeated_line_min_occurrences
        or len(line.strip()) >= configuration.repeated_line_max_length
    ]


def _join_wrapped(lines: list[str]) -> list[str]:
    """Reúne linhas quebradas no meio de frase.

    Args:
        lines: Linhas já sem rodapés repetidos.

    Returns:
        Linhas reunidas: linha sem pontuação terminal seguida de linha
        iniciada em minúscula é juntada com espaço; linha terminada em
        hífen é juntada sem espaço mantendo o hífen; linhas vazias
        preservam a separação de parágrafos.
    """
    joined: list[str] = []
    for line in lines:
        stripped = line.strip()
        if not stripped:
            joined.append("")
            continue
        if joined and joined[-1]:
            previous = joined[-1].rstrip()
            if previous.endswith("-"):
                joined[-1] = f"{previous}{stripped}"
                continue
            if not previous.endswith(TERMINAL_PUNCTUATION) and stripped[:1].islower():
                joined[-1] = f"{previous} {stripped}"
                continue
        joined.append(stripped)
    return joined
