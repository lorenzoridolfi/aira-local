"""``ParticipantReader`` over the base tables of ``ai_crew`` and ``personas`` (decision AD-12).

The v3 read the view ``ai_crew.v_participants`` (migration ``c5e8a1f4d7b2`` of
``apps/api-ai-squad``); the v4 creates no object outside ``orch_*`` (AD-7), so the view's SQL
is this adapter's query, with the same rules:

- agent: the current version (published pointer, else the highest ``version``); archived
  identities are out. ``avatar_url``/``group_label``/``traits`` only where the database has
  them (MAP-5, :class:`AiCrewFeatures`), otherwise null/empty.
- persona: ``JOIN`` with its group (a persona without group is out of every scope), tenant =
  the GROUP's ``tenant_id``. ``dados`` is ``text``: it becomes ``jsonb`` only when
  ``pg_input_is_valid`` (Postgres 16+), so one invalid row yields null demographics instead of
  failing the whole query. The ``COALESCE`` paths are the view's.

⚠ Coupling with ``api-personas-sinteticas-quali`` (no database dependency, unlike the view):
``personas.personas(id, nome, dados, grupo_id)`` and
``personas.grupos_persona(id, label, description, tenant_id)``. A missing ``personas`` schema
or table answers 503.

Paging (AD-13, AD-14): ONE query. Agents and personas are two ``SELECT``s of the same card
columns joined by ``UNION ALL`` (only the kinds the filters ask for), and the keyset
``(name_key, ref) > (:n, :r)``, the ``ORDER BY name_key, ref`` and the ``LIMIT`` run over the
union — so both kinds interleave alphabetically. ``name_key`` = ``lower(coalesce(name, ''))``
under the EXPLICIT ICU collation :data:`NAME_COLLATION` (``und-x-icu``), never the database
default: it is the order of the front's ``Intl.Collator`` (which re-interleaves loaded pages)
and does not change between environments (libc ``en_US.utf8`` nearly ignores spaces; ICU does
not). ORDER BY and keyset apply it on both sides; a Postgres without ICU fails the query. The
merge cannot happen in Python: its string order is not the collation's, and a cursor compared
in one order against rows sorted in the other skips or repeats rows. Tenant precedence
(``DISTINCT ON (slug)``, the tenant's copy first) is resolved BEFORE the filters: a tenant copy
hides the shared agent even when only the shared one would match ``q``. ``q`` is an ``ILIKE
'%q%'`` with ``%``, ``_`` and backslash escaped (a literal search, never a pattern from the
client). A query that includes personas needs the ``personas`` schema (503 without it); an
agent-only one (``kind=agent``, ``agent_class``) does not touch it.
"""

from collections.abc import AsyncIterator, Sequence
from contextlib import AbstractAsyncContextManager, asynccontextmanager, nullcontext
from typing import Any

from sqlalchemy import (
    ColumnElement,
    Select,
    Subquery,
    Text,
    cast,
    func,
    literal,
    literal_column,
    null,
    or_,
    select,
    text,
    tuple_,
    union_all,
)
from sqlalchemy.dialects.postgresql import ARRAY, distinct_on
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.sql.elements import KeyedColumnElement

from app.modules.admin.domain.entities import EntityKind
from app.modules.admin.domain.participants import (
    STAKEHOLDER_ARCHETYPE,
    AgentCardRow,
    AgentClass,
    Keyed,
    ParticipantFilter,
    ParticipantKind,
    ParticipantPosition,
    ParticipantRow,
    PersonaCardRow,
    PersonaGroupCount,
    ReadScope,
)
from app.modules.admin.infrastructure.persistence import tables as t
from app.modules.admin.infrastructure.persistence.common import (
    AiCrewFeatures,
    current_version_id,
)
from app.shared.domain.errors import ServiceUnavailableError

#: Literal, not configurable: the fixed schema of the personas service's Alembic.
PERSONAS_SCHEMA = "personas"

#: ``undefined_table``, ``invalid_schema_name``, ``undefined_column``.
_MISSING_OBJECT = {"42P01", "3F000", "42703"}

#: Escape character of the ``ILIKE`` patterns built by :func:`contains_pattern`.
LIKE_ESCAPE = "\\"

#: Collation of the list's order (AD-14): ICU root locale, the order of the front's
#: ``Intl.Collator``, independent of the database default. Postgres built with ICU (RDS is) has it.
NAME_COLLATION = "und-x-icu"

_DEMO = "j.d #> '{identidade_completa,identity_core,demographics}'"

_PERSONAS_SQL = f"""
    SELECT p.id::text            AS id,
           p.nome                AS name,
           lower(coalesce(p.nome, '')) COLLATE "{NAME_COLLATION}" AS name_key,
           'persona:' || p.id::text     AS ref,
           g.id::text            AS group_id,
           g.label               AS group_label,
           g.description         AS group_description,
           g.tenant_id::text     AS tenant_id,
           COALESCE(j.d #>> '{{demografia,idade}}',
                    {_DEMO} ->> 'idade',
                    j.d #>> '{{perfil_basico,idade}}')                AS idade,
           COALESCE(j.d #>> '{{demografia,genero}}',
                    {_DEMO} ->> 'genero',
                    j.d #>> '{{perfil_basico,genero}}')               AS genero,
           COALESCE(j.d #>> '{{perfil_basico,profissao}}',
                    j.d #>> '{{demografia,socioeconomico,ocupacao}}',
                    {_DEMO} #>> '{{socioeconomico,ocupacao}}')        AS profissao,
           COALESCE(j.d #>> '{{demografia,localizacao,cidade}}',
                    {_DEMO} #>> '{{localizacao,cidade}}',
                    j.d #>> '{{perfil_basico,cidade}}')               AS cidade
      FROM {PERSONAS_SCHEMA}.personas p
      JOIN {PERSONAS_SCHEMA}.grupos_persona g ON g.id = p.grupo_id
      CROSS JOIN LATERAL (
            SELECT CASE WHEN pg_input_is_valid(p.dados, 'jsonb') THEN p.dados::jsonb END AS d
      ) j
"""  # noqa: S608 - only module constants are interpolated; the tenant is a bound parameter

_GROUPS_SQL = f"""
    SELECT g.id::text AS id, g.label AS label, g.description AS description,
           count(p.id) AS count
      FROM {PERSONAS_SCHEMA}.grupos_persona g
      LEFT JOIN {PERSONAS_SCHEMA}.personas p ON p.grupo_id = g.id
"""  # noqa: S608 - only module constants are interpolated

_TENANT_OF_GROUP = "g.tenant_id::text = :tenant"


def contains_pattern(q: str) -> str:
    """``ILIKE`` pattern matching ``q`` literally anywhere (escape: :data:`LIKE_ESCAPE`)."""
    escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


@asynccontextmanager
async def _personas_available() -> AsyncIterator[None]:
    try:
        yield
    except DBAPIError as exc:
        if getattr(exc.orig, "sqlstate", None) in _MISSING_OBJECT:
            raise ServiceUnavailableError("the personas library is unavailable") from exc
        raise


class SqlAlchemyParticipantReader:
    def __init__(
        self, session_factory: async_sessionmaker[AsyncSession], features: AiCrewFeatures
    ) -> None:
        self._sessions = session_factory
        self._features = features

    async def page(
        self,
        scope: ReadScope,
        filters: ParticipantFilter,
        after: ParticipantPosition | None,
        limit: int,
    ) -> Sequence[Keyed[ParticipantRow]]:
        async with self._sessions() as session:
            parts: list[Select[Any]] = []
            if filters.wants_agents:
                badge = await self._features.expert_badge(session)
                parts.append(_agent_cards(scope, filters, badge=badge))
            if filters.wants_personas:
                parts.append(_persona_cards(scope, filters))
            # only a query that reaches the personas can miss their schema (503)
            guard: AbstractAsyncContextManager[None] = (
                _personas_available() if filters.wants_personas else nullcontext()
            )
            async with guard:
                rows = (await session.execute(_merged_page(parts, after, limit))).mappings().all()
        return [Keyed(r["name_key"], _card_row(r)) for r in rows]

    async def persona_groups(self, scope: ReadScope) -> Sequence[PersonaGroupCount]:
        sql = _GROUPS_SQL
        params: dict[str, str] = {}
        if not scope.every_tenant and scope.tenant_id is not None:
            sql += f" WHERE {_TENANT_OF_GROUP}"
            params["tenant"] = scope.tenant_id
        sql += (
            " GROUP BY g.id, g.label, g.description"
            " ORDER BY lower(coalesce(g.label, '')), g.id::text"
        )
        async with self._sessions() as session, _personas_available():
            rows = (await session.execute(text(sql), params)).mappings().all()
        return [
            PersonaGroupCount(
                id=r["id"],
                label=r["label"] or "",
                description=r["description"],
                count=int(r["count"]),
            )
            for r in rows
        ]


#: The card columns both kinds answer, in the order of the ``UNION ALL``.
_CARD_COLUMNS = (
    "kind",
    "ref",
    "name_key",
    "id",
    "name",
    "slug",
    "archetype",
    "description",
    "avatar_url",
    "group_id",
    "group_label",
    "group_description",
    "traits",
    "tenant_id",
    "idade",
    "genero",
    "profissao",
    "cidade",
)

_PERSONA_TEXT_COLUMNS = (
    "id",
    "name",
    "name_key",
    "ref",
    "group_id",
    "group_label",
    "group_description",
    "tenant_id",
    "idade",
    "genero",
    "profissao",
    "cidade",
)


def _none(name: str) -> KeyedColumnElement[Any]:
    return cast(null(), Text).label(name)


def _kind(kind: ParticipantKind) -> KeyedColumnElement[Any]:
    return literal_column(f"'{kind}'::text").label("kind")


def _agent_cards(scope: ReadScope, filters: ParticipantFilter, *, badge: bool) -> Select[Any]:
    """Visible agents (precedence resolved), then the filters, as card columns."""
    kt = t.KIND_TABLES[EntityKind.AGENT]
    i, v = kt.identity, kt.version
    columns: list[Any]
    if badge:
        columns = [v.c.avatar_url, v.c.group_label, v.c.traits]
    else:
        columns = [
            _none("avatar_url"),
            _none("group_label"),
            literal_column("'{}'::text[]").label("traits"),
        ]
    visible = (
        select(i.c.id, i.c.slug, i.c.tenant_id, v.c.name, v.c.archetype, v.c.description, *columns)
        .select_from(i.join(v, v.c.id == current_version_id(kt)))
        .where(i.c.archived_at.is_(None))
    )
    if not scope.every_tenant:
        visible = (
            visible.where(or_(i.c.tenant_id.is_(None), i.c.tenant_id == scope.tenant_id))
            .ext(distinct_on(i.c.slug))
            .order_by(i.c.slug, i.c.tenant_id.is_(None))  # false first: the tenant's copy
        )
    a = visible.subquery("a")
    stmt = select(
        _kind(ParticipantKind.AGENT),
        (literal(f"{ParticipantKind.AGENT}:", Text) + cast(a.c.id, Text)).label("ref"),
        func.lower(func.coalesce(a.c.name, "")).collate(NAME_COLLATION).label("name_key"),
        cast(a.c.id, Text).label("id"),
        a.c.name,
        a.c.slug,
        a.c.archetype,
        a.c.description,
        a.c.avatar_url,
        _none("group_id"),
        a.c.group_label,
        _none("group_description"),
        a.c.traits,
        a.c.tenant_id,
        _none("idade"),
        _none("genero"),
        _none("profissao"),
        _none("cidade"),
    )
    if filters.agent_class is AgentClass.STAKEHOLDER:
        stmt = stmt.where(a.c.archetype == STAKEHOLDER_ARCHETYPE)
    elif filters.agent_class is AgentClass.EXPERT:
        stmt = stmt.where(a.c.archetype.is_distinct_from(STAKEHOLDER_ARCHETYPE))
    if filters.q is not None:
        pattern = contains_pattern(filters.q)
        searched: list[ColumnElement[bool]] = [
            a.c.name.ilike(pattern, escape=LIKE_ESCAPE),
            a.c.description.ilike(pattern, escape=LIKE_ESCAPE),
            a.c.archetype.ilike(pattern, escape=LIKE_ESCAPE),
        ]
        if badge:  # MAP-5: the label exists only where the database has the column
            searched.append(a.c.group_label.ilike(pattern, escape=LIKE_ESCAPE))
        stmt = stmt.where(or_(*searched))
    return stmt


def _persona_cards(scope: ReadScope, filters: ParticipantFilter) -> Select[Any]:
    """Grouped personas of the scope, then the filters, as card columns."""
    sql = _PERSONAS_SQL
    params: dict[str, str] = {}
    if not scope.every_tenant and scope.tenant_id is not None:
        sql += f" WHERE {_TENANT_OF_GROUP}"
        params["tenant"] = scope.tenant_id
    s = (
        text(sql)
        .bindparams(**params)
        .columns(**dict.fromkeys(_PERSONA_TEXT_COLUMNS, Text))
        .subquery("s")
    )
    stmt = select(
        _kind(ParticipantKind.PERSONA),
        s.c.ref,
        s.c.name_key,
        s.c.id,
        s.c.name,
        _none("slug"),
        _none("archetype"),
        _none("description"),
        _none("avatar_url"),
        s.c.group_id,
        s.c.group_label,
        s.c.group_description,
        cast(null(), ARRAY(Text)).label("traits"),
        s.c.tenant_id,
        s.c.idade,
        s.c.genero,
        s.c.profissao,
        s.c.cidade,
    )
    if filters.group_id is not None:
        stmt = stmt.where(s.c.group_id == filters.group_id)
    if filters.q is not None:
        pattern = contains_pattern(filters.q)
        stmt = stmt.where(
            or_(
                s.c.name.ilike(pattern, escape=LIKE_ESCAPE),
                s.c.group_label.ilike(pattern, escape=LIKE_ESCAPE),
                s.c.group_description.ilike(pattern, escape=LIKE_ESCAPE),
            )
        )
    return stmt


def _merged_page(
    parts: list[Select[Any]], after: ParticipantPosition | None, limit: int
) -> Select[Any]:
    """The kinds' card selects merged by ``UNION ALL``; keyset, order and limit over the union,
    under the explicit :data:`NAME_COLLATION` (AD-14)."""
    merged: Subquery = (union_all(*parts) if len(parts) > 1 else parts[0]).subquery("u")
    stmt = select(*(merged.c[name] for name in _CARD_COLUMNS))
    name_key = merged.c.name_key.collate(NAME_COLLATION)
    if after is not None:
        position = tuple_(
            literal(after.name_key, Text).collate(NAME_COLLATION), literal(after.ref, Text)
        )
        stmt = stmt.where(tuple_(name_key, merged.c.ref) > position)
    return stmt.order_by(name_key, merged.c.ref).limit(limit)


def _card_row(r: Any) -> ParticipantRow:
    if r["kind"] == ParticipantKind.AGENT:
        return AgentCardRow(
            identity_id=int(r["id"]),
            slug=r["slug"],
            name=r["name"],
            archetype=r["archetype"],
            description=r["description"],
            avatar_url=r["avatar_url"],
            group_label=r["group_label"],
            traits=tuple(r["traits"] or ()),
            tenant_id=r["tenant_id"],
        )
    return PersonaCardRow(
        id=r["id"],
        name=r["name"],
        group_id=r["group_id"],
        group_label=r["group_label"],
        group_description=r["group_description"],
        tenant_id=r["tenant_id"],
        idade=r["idade"],
        genero=r["genero"],
        profissao=r["profissao"],
        cidade=r["cidade"],
    )
