"""Casos de uso dos relatórios de uso da LLM: grupo (PRL-13..21) e pesquisa (PRP-04..07).

Uma só implementação para a rota HTTP (só mjv-admin, `for_client=True`) e para o
script do operador (`for_client=False`, qualquer tenant): carrega pelo leitor, valida
e renderiza com `render_report` (grupo) ou `render_pesquisa_report` (pesquisa).
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Protocol

from personas_sinteticas_quali.application.llm_usage_report import (
    LOCAL_TZ,
    ReportData,
    render_report,
)
from personas_sinteticas_quali.application.llm_usage_report_pesquisa import (
    ReportPesquisaData,
    render_pesquisa_report,
)
from personas_sinteticas_quali.domain.errors import (
    EntrevistaNaoEncontrada,
    GrupoNaoEncontrado,
    RelatorioIndisponivel,
)

MSG_GRUPO_NAO_ENCONTRADO = "Grupo não encontrado."
MSG_RELATORIO_INDISPONIVEL = (
    "Relatório indisponível: este grupo não tem chamadas registradas."
)


MSG_PESQUISA_NAO_ENCONTRADA = "Pesquisa não encontrada."
MSG_RELATORIO_PESQUISA_INDISPONIVEL = (
    "Relatório indisponível: esta pesquisa não tem chamadas registradas."
)


class LlmUsageReportReader(Protocol):
    async def load(self, grupo_id: str, tenant_id: str | None) -> ReportData | None: ...


class PesquisaLlmUsageReportReader(Protocol):
    async def load(
        self, entrevista_id: str, tenant_id: str | None
    ) -> ReportPesquisaData | None: ...


@dataclass(frozen=True)
class RelatorioLlm:
    """O relatório pronto para download."""

    filename: str
    markdown: str


def nome_do_arquivo(grupo_id: str, gerado_em: datetime) -> str:
    """`relatorio-llm-<AAAA-MM-DD>-<id curto>.md` (data de Brasília)."""
    data = gerado_em.astimezone(LOCAL_TZ).strftime("%Y-%m-%d")
    return f"relatorio-llm-{data}-{grupo_id[:8]}.md"


def nome_do_arquivo_pesquisa(entrevista_id: str, gerado_em: datetime) -> str:
    """`relatorio-llm-pesquisa-<AAAA-MM-DD>-<id curto>.md` (data de Brasília)."""
    data = gerado_em.astimezone(LOCAL_TZ).strftime("%Y-%m-%d")
    return f"relatorio-llm-pesquisa-{data}-{entrevista_id[:8]}.md"


def _agora() -> datetime:
    return datetime.now(timezone.utc)


class LlmUsageReportService:
    """Gera o Markdown do relatório de um grupo."""

    def __init__(
        self, reader: LlmUsageReportReader, *, clock: Callable[[], datetime] = _agora
    ) -> None:
        self._reader = reader
        self._clock = clock

    async def gerar(
        self, grupo_id: str, tenant_id: str | None, *, for_client: bool
    ) -> RelatorioLlm:
        """Relatório do grupo.

        Args:
            grupo_id: Id do grupo de personas.
            tenant_id: Tenant do request; `None` só no script do operador (qualquer tenant).
            for_client: True na exportação HTTP (sem modelo, erro só com a classe).

        Raises:
            GrupoNaoEncontrado: Grupo inexistente ou de outro tenant (→ 404).
            RelatorioIndisponivel: Grupo sem chamadas registradas (→ 404).
        """
        data = await self._reader.load(grupo_id, tenant_id)
        if data is None:
            raise GrupoNaoEncontrado(MSG_GRUPO_NAO_ENCONTRADO)
        if not data.calls:
            raise RelatorioIndisponivel(MSG_RELATORIO_INDISPONIVEL)
        gerado_em = self._clock()
        markdown = render_report(
            data.grupo,
            data.attributes,
            data.calls,
            gerado_em,
            persona_names=data.persona_names,
            for_client=for_client,
        )
        return RelatorioLlm(filename=nome_do_arquivo(data.grupo.grupo_id, gerado_em), markdown=markdown)


class PesquisaLlmUsageReportService:
    """Gera o Markdown do relatório de uma pesquisa (entrevista)."""

    def __init__(
        self, reader: PesquisaLlmUsageReportReader, *, clock: Callable[[], datetime] = _agora
    ) -> None:
        self._reader = reader
        self._clock = clock

    async def gerar(
        self, entrevista_id: str, tenant_id: str | None, *, for_client: bool
    ) -> RelatorioLlm:
        """Relatório da pesquisa.

        Args:
            entrevista_id: Id da pesquisa (`personas.entrevistas.id`).
            tenant_id: Tenant do request; `None` só no script do operador (qualquer tenant).
            for_client: True na exportação HTTP (sem modelo, erro só com a classe).

        Raises:
            EntrevistaNaoEncontrada: Pesquisa inexistente ou de outro tenant (→ 404).
            RelatorioIndisponivel: Pesquisa sem chamadas registradas (→ 404).
        """
        data = await self._reader.load(entrevista_id, tenant_id)
        if data is None:
            raise EntrevistaNaoEncontrada(MSG_PESQUISA_NAO_ENCONTRADA)
        if not data.calls:
            raise RelatorioIndisponivel(MSG_RELATORIO_PESQUISA_INDISPONIVEL)
        gerado_em = self._clock()
        markdown = render_pesquisa_report(
            data.pesquisa,
            data.calls,
            gerado_em,
            persona_names=data.persona_names,
            for_client=for_client,
        )
        return RelatorioLlm(
            filename=nome_do_arquivo_pesquisa(data.pesquisa.entrevista_id, gerado_em),
            markdown=markdown,
        )
