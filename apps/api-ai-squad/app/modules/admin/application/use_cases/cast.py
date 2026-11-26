"""The Studio's cast suggestion (spec SSE-02..09, decision AD-22).

Port of ``sugerir_experts`` of ``apps/api-ai-squad/src/routes/studio.py``: the squad (current
version, as its sheet shows it) and the agents a squad of the scope may seat are read in ONE
unit of work, which is closed before the model is called — no connection is held during the
LLM call. The model CHOOSES among the slugs it received; the answer's names and slugs come
from the library (:func:`~app.modules.admin.domain.cast.validate_choices`).

Why the edge cases fail as they do:

- no vacant seat → 422: the suggestion fills vacancies (D-9) and there is none to fill — a
  cast before a process, or a table already full;
- no agent → 502 before spending a call: the problem is the library, the model would not
  change it;
- the provider error goes to the log only (it may name endpoints and models); the client gets
  a fixed message.
"""

import logging

from app.modules.admin.application.ports.inbound.cast import CastProposal
from app.modules.admin.application.ports.integrations import CastAdvisor, CastAdvisorError
from app.modules.admin.application.ports.library import LibraryUnitOfWork
from app.modules.admin.domain import acervo
from app.modules.admin.domain.cast import (
    CHOICES_SCHEMA,
    CHOICES_SCHEMA_NAME,
    SYSTEM_PROMPT,
    CastBrief,
    Seat,
    parse_choices,
    user_prompt,
    validate_choices,
)
from app.modules.admin.domain.entities import EntityKind, SquadBody
from app.modules.admin.domain.scope import LibraryScope
from app.shared.application.llm_call_context import call_context
from app.shared.application.llm_usage import usage_scope, user_id_from_sub
from app.shared.application.principal import Principal
from app.shared.application.roles import require_mjv_admin
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import NotFoundError, UpstreamError, ValidationError

logger = logging.getLogger(__name__)

type LibraryUowFactory = UnitOfWorkFactory[LibraryUnitOfWork]

NO_SEATS = "o squad não tem assento vago — escolha um processo ou abra um assento na mesa"
NO_AGENTS = "não há agentes disponíveis no acervo"
ADVISOR_FAILED = "não foi possível sugerir a mesa agora"
NOTHING_USABLE = "nenhum agente do acervo serviu aos assentos deste squad"


def _brief(body: SquadBody) -> CastBrief:
    return CastBrief(
        name=body.name or "",
        decision=body.objective_decision or "",
        goal=body.objective_goal or "",
        truth=body.objective_truth or "",
        context=body.context or "",
        description=body.description or "",
    )


def _vacant_seats(body: SquadBody) -> tuple[Seat, ...]:
    return tuple(
        Seat(
            ordinal=seat.ordinal,
            role_id=acervo.role_key(seat),
            archetype=seat.archetype.value if seat.archetype is not None else "",
            focus=seat.focus or "",
        )
        for seat in sorted(body.seats, key=lambda s: s.ordinal)
        if not seat.agent_slug
    )


class SuggestCastUseCase:
    def __init__(self, *, uow_factory: LibraryUowFactory, advisor: CastAdvisor) -> None:
        self._uow_factory = uow_factory
        self._advisor = advisor

    async def execute(self, slug: str, principal: Principal, scope: LibraryScope) -> CastProposal:
        require_mjv_admin(principal)
        async with self._uow_factory() as uow:
            sheet = await uow.reader.sheet(EntityKind.SQUAD, slug, scope)
            if sheet is None or not isinstance(sheet.body, SquadBody):
                raise NotFoundError(f"squad '{slug}' not found")
            # D-9: a squad seats agents of the shared library, whatever the customer scope.
            candidates = await uow.reader.cast_candidates(LibraryScope.shared())

        brief, seats = _brief(sheet.body), _vacant_seats(sheet.body)
        if not seats:
            raise ValidationError(NO_SEATS)
        if not candidates:
            raise UpstreamError(NO_AGENTS)

        try:
            # The cost goes to the customer being authored for; the shared library (no
            # ``x-customer-id``) is paid by the admin's own tenant. Own correlation (legacy).
            with (
                usage_scope(
                    tenant_id=scope.tenant_id or principal.tenant_id,
                    user_id=user_id_from_sub(principal.sub),
                ),
                call_context(user_name=principal.name),
            ):
                output = await self._advisor.advise(
                    SYSTEM_PROMPT,
                    user_prompt(brief, seats, candidates),
                    CHOICES_SCHEMA_NAME,
                    CHOICES_SCHEMA,
                )
        except CastAdvisorError as exc:
            logger.warning("studio_cast_failed", extra={"squad": slug, "error": str(exc)})
            raise UpstreamError(ADVISOR_FAILED) from exc

        suggestions, gaps = validate_choices(parse_choices(output), seats, candidates, brief)
        if not suggestions and not gaps:
            logger.warning("studio_cast_nothing_usable", extra={"squad": slug})
            raise UpstreamError(NOTHING_USABLE)
        logger.info(
            "studio_cast_suggested",
            extra={"squad": slug, "suggestions": len(suggestions), "gaps": len(gaps)},
        )
        return CastProposal(suggestions, gaps)
