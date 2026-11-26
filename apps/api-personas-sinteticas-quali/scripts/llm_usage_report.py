"""Relatório de uso da LLM de um grupo de personas ou de uma pesquisa, em Markdown.

Uso (exatamente um de ``--grupo`` / ``--entrevista``):

- ``uv run python -m scripts.llm_usage_report --grupo <grupo_id> [> relatorio.md]`` (PRL-13)
- ``uv run python -m scripts.llm_usage_report --entrevista <entrevista_id>`` (PRP-06)

Lê `personas.llm_call` (uma linha por chamada à LLM) e o grupo/pesquisa e IMPRIME o Markdown
no stdout — nada é salvo em disco (redirecione para guardar); erros vão para o stderr
com código ≠ 0 e stdout vazio. O banco vem SÓ da variável de ambiente `DATABASE_URL`
(nunca do secret nem de constante). Somente leitura.

Casca fina (PRL-21): a leitura é o `SqlLlmUsageReportReader` /
`SqlPesquisaLlmUsageReportReader` e a renderização o `LlmUsageReportService` /
`PesquisaLlmUsageReportService` da app — os mesmos da exportação HTTP —, aqui sem
recorte de tenant e completo (`for_client=False`: com o modelo e o erro do provedor).
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys

from sqlalchemy.ext.asyncio import async_sessionmaker

from personas_sinteticas_quali.adapters.persistence.database import build_engine
from personas_sinteticas_quali.adapters.persistence.llm_usage_report import (
    SqlLlmUsageReportReader,
    SqlPesquisaLlmUsageReportReader,
)
from personas_sinteticas_quali.application.llm_usage_report_service import (
    LlmUsageReportService,
    PesquisaLlmUsageReportService,
    RelatorioLlm,
)
from personas_sinteticas_quali.config import _with_driver
from personas_sinteticas_quali.domain.errors import (
    EntrevistaNaoEncontrada,
    GrupoNaoEncontrado,
    RelatorioIndisponivel,
)

EXIT_ERRO = 2


async def gerar(database_url: str, grupo_id: str) -> RelatorioLlm:
    """Relatório completo do grupo, lendo o banco de `database_url`."""
    engine = build_engine(_with_driver(database_url, "asyncpg"))
    try:
        reader = SqlLlmUsageReportReader(async_sessionmaker(engine, expire_on_commit=False))
        return await LlmUsageReportService(reader).gerar(grupo_id, None, for_client=False)
    finally:
        await engine.dispose()


async def gerar_pesquisa(database_url: str, entrevista_id: str) -> RelatorioLlm:
    """Relatório completo da pesquisa, lendo o banco de `database_url`."""
    engine = build_engine(_with_driver(database_url, "asyncpg"))
    try:
        reader = SqlPesquisaLlmUsageReportReader(
            async_sessionmaker(engine, expire_on_commit=False)
        )
        return await PesquisaLlmUsageReportService(reader).gerar(
            entrevista_id, None, for_client=False
        )
    finally:
        await engine.dispose()


def _falha(mensagem: str) -> int:
    print(mensagem, file=sys.stderr)
    return EXIT_ERRO


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    alvo = parser.add_mutually_exclusive_group(required=True)
    alvo.add_argument("--grupo", help="id do grupo (personas.grupos_persona.id)")
    alvo.add_argument("--entrevista", help="id da pesquisa (personas.entrevistas.id)")
    args = parser.parse_args(argv)

    if args.grupo is not None:
        alvo_id, opcao = args.grupo.strip(), "--grupo"
    else:
        alvo_id, opcao = args.entrevista.strip(), "--entrevista"
    if not alvo_id:
        return _falha(f"{opcao} vazio.")
    database_url = os.environ.get("DATABASE_URL", "").strip()
    if not database_url:
        return _falha("DATABASE_URL não está definida; o relatório lê o banco só por ela.")

    try:
        if opcao == "--grupo":
            relatorio = asyncio.run(gerar(database_url, alvo_id))
        else:
            relatorio = asyncio.run(gerar_pesquisa(database_url, alvo_id))
    except GrupoNaoEncontrado:
        return _falha(f"Grupo {alvo_id} não encontrado em personas.grupos_persona.")
    except EntrevistaNaoEncontrada:
        return _falha(f"Pesquisa {alvo_id} não encontrada em personas.entrevistas.")
    except RelatorioIndisponivel:
        if opcao == "--grupo":
            return _falha(
                f"O grupo {alvo_id} não tem chamadas de LLM gravadas em personas.llm_call. "
                "Ele foi gerado antes de o log de chamadas existir?"
            )
        return _falha(
            f"A pesquisa {alvo_id} não tem chamadas de LLM gravadas em personas.llm_call. "
            "Ela foi feita antes de o log de chamadas existir?"
        )
    except Exception as exc:  # banco fora, URL inválida...
        return _falha(f"Falha ao gerar o relatório: {type(exc).__name__}: {exc}")

    sys.stdout.write(relatorio.markdown)
    return 0


if __name__ == "__main__":
    sys.exit(main())
