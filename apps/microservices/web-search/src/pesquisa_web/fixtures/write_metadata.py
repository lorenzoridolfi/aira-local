"""Escreve stage-N-metadata.json para um estágio executado. Recusa sobrescrever.

Cada metadado registra exatamente um input. As etapas 1 e 2 recebem o arquivo
do caso (``--input``); as etapas 3 e 4 recebem o predecessor imediato.
A spec de parse é configuração da execução e não entra aqui.

Uso: python -m pesquisa_web.fixtures.write_metadata <dir> <run_id> <stage>
    [--input <arquivo do caso>] [--origin example|live]
"""

from __future__ import annotations

import sys
from datetime import datetime
from pathlib import Path

from omegaconf import DictConfig

from ..cli import RESEARCHER_PROFILE, load_configuration
from .schemas import NAMES, FileRef, Origin, StageMetadata, StageNumber


def expected_input(stage: StageNumber, output_pattern: str) -> str | None:
    """Caminho esperado do input do estágio, relativo ao diretório.

    Args:
        stage: Número da etapa (1, 2, 3 ou 4).
        output_pattern: Padrão Hydra do arquivo de saída.

    Returns:
        Nome do output anterior, ou ``None`` para as etapas de input externo.
    """
    return None if stage in (1, 2) else output_pattern.format(stage=stage - 1)


def file_ref(p: Path, base: Path) -> FileRef:
    """Constrói a referência física de um arquivo relativa à base.

    Args:
        p: Arquivo referenciado.
        base: Diretório da execução, âncora do caminho relativo.

    Returns:
        FileRef com caminho e tamanho informativo em bytes.
    """
    try:
        name = str(p.resolve().relative_to(base.resolve()))
    except ValueError:
        name = str(p.resolve())
    return FileRef(path=name, size_bytes=p.stat().st_size)


def write(
    d: Path,
    run_id: str,
    stage: StageNumber,
    origin: Origin,
    case_input: Path | None = None,
    started_at: datetime | None = None,
    finished_at: datetime | None = None,
    *,
    configuration: DictConfig,
) -> Path:
    """Escreve o metadado de um estágio, recusando sobrescrever.

    Args:
        d: Diretório da execução.
        run_id: Identificador da execução, igual nas etapas executadas.
        stage: Número da etapa (1, 2, 3 ou 4).
        origin: Origem dos dados, example ou live.
        case_input: Arquivo do caso, obrigatório nas etapas 1 e 2.
        started_at: Início opcional da execução.
        finished_at: Fim opcional da execução.
        configuration: Nomes e serialização da execução.

    Returns:
        Caminho do metadado gravado.

    Raises:
        FileExistsError: Se o metadado já existir.
        ValueError: Se a etapa não tiver input externo nem predecessor.
    """
    out = d / configuration.filenames.stage_metadata_pattern.format(stage=stage)
    meta = build_stage_metadata(
        d, run_id, stage, origin, case_input, started_at, finished_at,
        configuration=configuration,
    )
    serialization = configuration.serialization
    with out.open("x", encoding=serialization.encoding) as stream:
        stream.write(meta.model_dump_json(indent=serialization.json_indent) + "\n")
    return out


def build_stage_metadata(
    d: Path,
    run_id: str,
    stage: StageNumber,
    origin: Origin,
    case_input: Path | None = None,
    started_at: datetime | None = None,
    finished_at: datetime | None = None,
    *,
    configuration: DictConfig,
    pending_output: Path | None = None,
) -> StageMetadata:
    """Monta metadados sem abrir o destino de publicação.

    Args:
        d: Diretório definitivo da execução e do predecessor.
        run_id: Identificador comum da execução.
        stage: Número da etapa.
        origin: Origem dos dados.
        case_input: Arquivo do caso para etapas com entrada externa.
        started_at: Início opcional.
        finished_at: Término opcional.
        configuration: Nomes e serialização da execução.
        pending_output: Arquivo já gravado cujo destino ainda é o canônico.

    Returns:
        Metadado tipado com referências para os nomes definitivos.

    Raises:
        ValueError: Se não houver entrada externa nem predecessor.
    """
    output_pattern = configuration.filenames.stage_output_pattern
    if case_input is not None:
        inp = case_input
    else:
        expected = expected_input(stage, output_pattern)
        if expected is None:
            raise ValueError(f"estágio {stage} sem predecessor imediato")
        inp = d / expected
    output_name = output_pattern.format(stage=stage)
    output = file_ref(
        d / output_name if pending_output is None else pending_output, d,
    )
    if pending_output is not None:
        output = output.model_copy(update={"path": output_name})
    return StageMetadata(
        run_id=run_id,
        stage=stage,
        stage_name=NAMES[stage],
        origin=origin,
        inputs=[file_ref(inp, d)],
        output=output,
        started_at=started_at,
        finished_at=finished_at,
    )


def _arg(flag: str, default: str | None = None) -> str | None:
    """Lê o valor de uma flag de linha de comando."""
    return sys.argv[sys.argv.index(flag) + 1] if flag in sys.argv else default


if __name__ == "__main__":
    inp = _arg("--input")
    raw_stage = int(sys.argv[3])
    if raw_stage == 1:
        stage: StageNumber = 1
    elif raw_stage == 2:
        stage = 2
    elif raw_stage == 3:
        stage = 3
    elif raw_stage == 4:
        stage = 4
    else:
        raise ValueError(f"estágio inválido: {raw_stage}")
    raw_origin = _arg("--origin", "live")
    if raw_origin == "example":
        origin: Origin = "example"
    elif raw_origin == "live":
        origin = "live"
    else:
        raise ValueError(f"origem inválida: {raw_origin!r}")
    config_name = _arg("--configuration")
    configuration = (
        load_configuration(config_name or RESEARCHER_PROFILE)
    )
    print(
        write(
            Path(sys.argv[1]),
            sys.argv[2],
            stage,
            origin,
            Path(inp) if inp else None,
            configuration=configuration.artifacts,
        )
    )
