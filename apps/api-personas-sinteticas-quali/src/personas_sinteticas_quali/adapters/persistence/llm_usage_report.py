"""Leitores SQL dos relatórios de uso da LLM: grupo (D-5) e pesquisa (PRP-04).

As únicas leituras dos relatórios, compartilhadas pela exportação HTTP e pelo script
do operador (`scripts/llm_usage_report.py`). Somente leitura, uma sessão curta por
carga.

Grupo (`SqlLlmUsageReportReader`, `personas.grupos_persona` + `personas.llm_call`):

- Chamadas do grupo (PRL-11): só `persona_*`, com `grupo_id = <grupo>` OU de uma
  persona que hoje está no grupo (preview confirmado, `bulk-grupo`).
- Atributos sugeridos (PRL-12): não têm grupo (são pedidos antes de ele existir);
  casam por tenant + usuário até `JANELA_ATRIBUTOS` antes da 1ª chamada do grupo,
  a mais recente.

Pesquisa (`SqlPesquisaLlmUsageReportReader`, `personas.entrevistas` + `llm_call`):

- Chamadas (PRP-04): `entrevista_id = <pesquisa>` OU, nas linhas gravadas antes da
  coluna existir (`entrevista_id IS NULL`), `correlation_id = <pesquisa>` com
  `operation LIKE 'quali\\_%'` — o `correlation_id` dessas chamadas é o id da pesquisa.
- Nomes das personas: cadastro atual (`personas.personas`) e, para a persona apagada,
  o nome guardado no status da entrevista (`entrevista_persona_status`).
"""

from __future__ import annotations

import json
from datetime import datetime

from sqlalchemy import RowMapping, bindparam, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from personas_sinteticas_quali.application.roteiro import blocos_do_roteiro

from personas_sinteticas_quali.application.llm_usage_context import OP_PERSONA_ATTRIBUTES
from personas_sinteticas_quali.application.llm_usage_report import (
    JANELA_ATRIBUTOS,
    ReportCall,
    ReportData,
    ReportGrupo,
)
from personas_sinteticas_quali.application.llm_usage_report_pesquisa import (
    ReportBloco,
    ReportPesquisa,
    ReportPesquisaData,
)

_CALL_COLUMNS = """
    id::text AS id, tenant_id, correlation_id, operation, purpose, model, input, prompt,
    request_meta, output, status, error, input_tokens, output_tokens, latency_ms, user_id,
    user_name, grupo_id, persona_id, created_at
"""

_GRUPO_SQL = text(
    """
    SELECT g.id, g.tenant_id, g.label, g.description, g.tipo, g.criado_em,
           g.user_id::text AS user_id
      FROM personas.grupos_persona g
     WHERE g.id = :grupo_id
       AND (CAST(:unscoped AS boolean) OR g.tenant_id = :tenant_id)
    """
)

_CALLS_SQL = text(
    f"SELECT {_CALL_COLUMNS} FROM personas.llm_call "  # noqa: S608 - lista fixa de colunas
    "WHERE operation LIKE 'persona\\_%' ESCAPE '\\' "
    "AND (grupo_id = :grupo_id "
    "     OR persona_id IN (SELECT p.id FROM personas.personas p WHERE p.grupo_id = :grupo_id)) "
    "ORDER BY created_at, id"
)

_ATTRIBUTES_SQL = text(
    f"SELECT {_CALL_COLUMNS} FROM personas.llm_call "  # noqa: S608 - lista fixa de colunas
    "WHERE operation = :operation AND tenant_id = :tenant_id "
    "AND user_id IS NOT DISTINCT FROM CAST(:user_id AS text) "
    "AND created_at BETWEEN :since AND :until "
    "ORDER BY created_at DESC, id DESC LIMIT 1"
)

_ENTREVISTA_SQL = text(
    """
    SELECT e.id, e.tenant_id, e.nome, e.objetivo, e.criado_em, e.user_id::text AS user_id,
           e.lote_id, e.questionario, e.roteiro,
           COALESCE(e.grupo_id, (
               SELECT p.grupo_id
                 FROM personas.respostas_entrevista r
                 JOIN personas.personas p ON p.id = r.persona_id
                WHERE r.entrevista_id = e.id AND p.grupo_id IS NOT NULL
                LIMIT 1
           )) AS grupo_id
      FROM personas.entrevistas e
     WHERE e.id = :entrevista_id
       AND (CAST(:unscoped AS boolean) OR (e.tenant_id = :tenant_id AND e.deletado_em IS NULL))
    """
)

_GRUPO_LABEL_SQL = text("SELECT g.label FROM personas.grupos_persona g WHERE g.id = :grupo_id")

# `entrevista_id` só aqui: o relatório do grupo não depende da migration `z6s7t8u9v0w1`.
_PESQUISA_CALLS_SQL = text(
    f"SELECT {_CALL_COLUMNS}, entrevista_id FROM personas.llm_call "  # noqa: S608
    "WHERE entrevista_id = :entrevista_id "
    "   OR (entrevista_id IS NULL AND correlation_id = :entrevista_id "
    "       AND operation LIKE 'quali\\_%' ESCAPE '\\') "
    "ORDER BY created_at, id"
)

_NAMES_FROM_STATUS_SQL = text(
    "SELECT s.persona_id, s.persona_nome FROM personas.entrevista_persona_status s "
    "WHERE s.entrevista_id = :entrevista_id AND s.persona_id IN :ids"
).bindparams(bindparam("ids", expanding=True))

_NAMES_SQL = text(
    "SELECT p.id, p.nome FROM personas.personas p WHERE p.id IN :ids"
).bindparams(bindparam("ids", expanding=True))


class SqlLlmUsageReportReader:
    """Lê grupo, chamadas, atributos sugeridos e nomes das personas numa sessão."""

    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def load(self, grupo_id: str, tenant_id: str | None) -> ReportData | None:
        """Carrega o relatório do grupo, ou `None` se o grupo não existe no tenant.

        Args:
            grupo_id: Id do grupo de personas.
            tenant_id: Tenant do request; `None` = qualquer tenant (script do operador).
        """
        async with self._sessions() as session:
            grupo = await _load_grupo(session, grupo_id, tenant_id)
            if grupo is None:
                return None
            calls = await _load_calls(session, grupo.grupo_id)
            attributes = await _load_attributes(session, grupo, calls)
            ids = sorted({c.persona_id for c in calls if c.persona_id})
            names = await _load_names(session, ids)
        return ReportData(grupo=grupo, attributes=attributes, calls=calls, persona_names=names)


class SqlPesquisaLlmUsageReportReader:
    """Lê pesquisa, chamadas e nomes das personas entrevistadas numa sessão."""

    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def load(
        self, entrevista_id: str, tenant_id: str | None
    ) -> ReportPesquisaData | None:
        """Carrega o relatório da pesquisa, ou `None` se ela não existe no tenant.

        Args:
            entrevista_id: Id da pesquisa (`personas.entrevistas.id`).
            tenant_id: Tenant do request; `None` = qualquer tenant, inclusive pesquisa
                excluída (script do operador).
        """
        async with self._sessions() as session:
            pesquisa = await _load_pesquisa(session, entrevista_id, tenant_id)
            if pesquisa is None:
                return None
            rows = (
                await session.execute(
                    _PESQUISA_CALLS_SQL, {"entrevista_id": pesquisa.entrevista_id}
                )
            ).mappings().all()
            calls = [_call_from_row(row) for row in rows]
            ids = sorted({c.persona_id for c in calls if c.persona_id})
            names = await _load_names(session, ids)
            faltando = [i for i in ids if i not in names]
            if faltando:
                names.update(
                    await _load_names_from_status(session, pesquisa.entrevista_id, faltando)
                )
        return ReportPesquisaData(pesquisa=pesquisa, calls=calls, persona_names=names)


async def _load_pesquisa(
    session: AsyncSession, entrevista_id: str, tenant_id: str | None
) -> ReportPesquisa | None:
    params = {
        "entrevista_id": entrevista_id,
        "tenant_id": tenant_id or "",
        "unscoped": tenant_id is None,
    }
    row = (await session.execute(_ENTREVISTA_SQL, params)).mappings().first()
    if row is None:
        return None
    grupo_id = row["grupo_id"]
    grupo_label = None
    if grupo_id:
        grupo_label = (
            await session.execute(_GRUPO_LABEL_SQL, {"grupo_id": grupo_id})
        ).scalar()
    return ReportPesquisa(
        entrevista_id=str(row["id"]),
        tenant_id=str(row["tenant_id"] or ""),
        nome=str(row["nome"] or ""),
        objetivo=row["objetivo"],
        criado_em=row["criado_em"],
        user_id=row["user_id"],
        grupo_id=None if grupo_id is None else str(grupo_id),
        grupo_label=None if grupo_label is None else str(grupo_label),
        lote_id=row["lote_id"],
        roteiro=_roteiro(_json(row["questionario"]), row["roteiro"]),
    )


def _texto_da_pergunta(pergunta: object) -> str | None:
    if isinstance(pergunta, str):
        return pergunta
    if isinstance(pergunta, dict):
        for chave in ("pergunta", "texto", "text"):
            valor = pergunta.get(chave)
            if isinstance(valor, str):
                return valor
    return None


def _roteiro(questionario: object, roteiro: object) -> tuple[ReportBloco, ...]:
    """Blocos do roteiro: a coluna `questionario` ou, sem ela, o `roteiro` gravado."""
    blocos = questionario if isinstance(questionario, list) and questionario else None
    if blocos is None:
        blocos = blocos_do_roteiro(roteiro)
    out: list[ReportBloco] = []
    for bloco in blocos:
        if not isinstance(bloco, dict):
            continue
        perguntas = [
            t for t in (_texto_da_pergunta(p) for p in bloco.get("perguntas") or []) if t
        ]
        out.append(ReportBloco(titulo=str(bloco.get("titulo_bloco") or ""), perguntas=perguntas))
    return tuple(out)


async def _load_names_from_status(
    session: AsyncSession, entrevista_id: str, ids: list[str]
) -> dict[str, str]:
    params = {"entrevista_id": entrevista_id, "ids": ids}
    rows = (await session.execute(_NAMES_FROM_STATUS_SQL, params)).mappings().all()
    return {str(r["persona_id"]): str(r["persona_nome"]) for r in rows if r["persona_nome"]}


async def _load_grupo(
    session: AsyncSession, grupo_id: str, tenant_id: str | None
) -> ReportGrupo | None:
    params = {
        "grupo_id": grupo_id,
        "tenant_id": tenant_id or "",
        "unscoped": tenant_id is None,
    }
    row = (await session.execute(_GRUPO_SQL, params)).mappings().first()
    if row is None:
        return None
    return ReportGrupo(
        grupo_id=str(row["id"]),
        tenant_id=str(row["tenant_id"]),
        label=str(row["label"] or ""),
        description=row["description"],
        tipo=row["tipo"],
        criado_em=row["criado_em"],
        user_id=row["user_id"],
    )


async def _load_calls(session: AsyncSession, grupo_id: str) -> list[ReportCall]:
    rows = (await session.execute(_CALLS_SQL, {"grupo_id": grupo_id})).mappings().all()
    return [_call_from_row(row) for row in rows]


async def _load_attributes(
    session: AsyncSession, grupo: ReportGrupo, calls: list[ReportCall]
) -> ReportCall | None:
    """Os atributos sugeridos que precederam o grupo (PRL-12), ou `None`."""
    if any(c.operation == OP_PERSONA_ATTRIBUTES for c in calls):
        return None  # já vieram ligados ao grupo
    primeira = next((c for c in calls if c.operation != OP_PERSONA_ATTRIBUTES), None)
    if primeira is None:
        return None
    params = {
        "operation": OP_PERSONA_ATTRIBUTES,
        "tenant_id": primeira.tenant_id,
        "user_id": primeira.user_id,
        "since": primeira.created_at - JANELA_ATRIBUTOS,
        "until": primeira.created_at,
    }
    row = (await session.execute(_ATTRIBUTES_SQL, params)).mappings().first()
    return None if row is None else _call_from_row(row)


async def _load_names(session: AsyncSession, ids: list[str]) -> dict[str, str]:
    if not ids:
        return {}
    rows = (await session.execute(_NAMES_SQL, {"ids": ids})).mappings().all()
    return {str(row["id"]): str(row["nome"]) for row in rows if row["nome"]}


def _json(value: object) -> object:
    """jsonb como Python: o asyncpg pode entregar texto quando não há codec."""
    if isinstance(value, str):
        try:
            return json.loads(value)
        except ValueError:
            return value
    return value


def _call_from_row(row: RowMapping) -> ReportCall:
    meta = _json(row["request_meta"])

    def opt_str(key: str) -> str | None:
        value = row[key]
        return None if value is None else str(value)

    def opt_int(key: str) -> int | None:
        value = row[key]
        return value if isinstance(value, int) else None

    created_at = row["created_at"]
    if not isinstance(created_at, datetime):
        raise TypeError("personas.llm_call.created_at não é timestamp")
    return ReportCall(
        id=str(row["id"]),
        tenant_id=str(row["tenant_id"]),
        correlation_id=str(row["correlation_id"]),
        operation=str(row["operation"]),
        purpose=str(row["purpose"]),
        model=opt_str("model"),
        input=_json(row["input"]),
        output=_json(row["output"]),
        status=str(row["status"]),
        error=opt_str("error"),
        input_tokens=opt_int("input_tokens"),
        output_tokens=opt_int("output_tokens"),
        latency_ms=opt_int("latency_ms"),
        user_id=opt_str("user_id"),
        user_name=opt_str("user_name"),
        grupo_id=opt_str("grupo_id"),
        persona_id=opt_str("persona_id"),
        created_at=created_at,
        request_meta=meta if isinstance(meta, dict) else {},
        prompt=str(row["prompt"] or ""),
        entrevista_id=row.get("entrevista_id"),
    )
