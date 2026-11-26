"""`/api/v1/admin/workflows`: the version lifecycle of a squad (decision A-5, spec WF-01..04).

The squad content is edited through ``/admin/squads``; here a version is listed, inspected as
the engine will run it, published (draft → published), activated (point back to an already
published version, e.g. to roll back) or unpublished (no active version; a draft to
republish). Only ``mjv-admin``, on the library of the scope.
"""

from typing import Annotated

from fastapi import APIRouter, Path

from app.modules.admin.interfaces.http.dependencies import Admin, MjvAdmin
from app.modules.admin.interfaces.http.entity_router import (
    ADMIN_PREFIX,
    ADMIN_PROBLEMS,
    Slug,
    invalid_body_example,
)
from app.modules.admin.interfaces.http.schemas import (
    WorkflowDetailsOut,
    WorkflowVersionDetailsOut,
    WorkflowVersionOut,
)
from app.shared.interfaces.http.problems import problem_example

router = APIRouter(prefix=f"{ADMIN_PREFIX}/workflows", tags=["admin"], responses=ADMIN_PROBLEMS)

Version = Annotated[int, Path(ge=1)]

WORKFLOW_NOT_FOUND = problem_example(404, "not_found", "squad 'comite-de-credito' not found")
VERSION_NOT_FOUND = problem_example(404, "not_found", "squad 'comite-de-credito' has no version 4")


@router.get(
    "/{key}",
    response_model=WorkflowDetailsOut,
    summary="Versão ativa e histórico de versões do squad",
    responses={404: WORKFLOW_NOT_FOUND},
)
async def get_workflow(key: Slug, caller: MjvAdmin, admin: Admin) -> WorkflowDetailsOut:
    details = await admin.get_workflow.execute(key, caller.principal, caller.scope)
    return WorkflowDetailsOut.from_details(details)


@router.get(
    "/{key}/versions/{version}",
    response_model=WorkflowVersionDetailsOut,
    summary="Uma versão e como o motor a executa",
    description=(
        "Etapas com objetivo, critério de conclusão, máximo de delegações e os pares "
        "participante + método permitidos (com o `output_schema`). `executable` vem vazio "
        "quando o motor não consegue projetar a versão."
    ),
    responses={404: VERSION_NOT_FOUND},
)
async def get_workflow_version(
    key: Slug, version: Version, caller: MjvAdmin, admin: Admin
) -> WorkflowVersionDetailsOut:
    details = await admin.get_workflow_version.execute(key, version, caller.principal, caller.scope)
    return WorkflowVersionDetailsOut.from_details(details)


@router.post(
    "/{key}/versions/{version}/publish",
    response_model=WorkflowVersionOut,
    summary="Publica um rascunho e o torna a versão ativa",
    description=(
        "Exige ao menos uma fase e que todo item referenciado esteja ativo e publicado (INV-11); "
        "senão 422 com a lista. Versão já publicada → 409."
    ),
    responses={
        404: VERSION_NOT_FOUND,
        409: problem_example(409, "invalid_transition", "version 3 is already published"),
        422: invalid_body_example(
            "agent 'analista-de-credito' has no published version", code="invalid_body"
        ),
    },
)
async def publish_workflow_version(
    key: Slug, version: Version, caller: MjvAdmin, admin: Admin
) -> WorkflowVersionOut:
    info = await admin.publish_workflow_version.execute(
        key, version, caller.principal, caller.scope
    )
    return WorkflowVersionOut.from_info(info)


@router.post(
    "/{key}/versions/{version}/activate",
    response_model=WorkflowVersionOut,
    summary="Ativa uma versão já publicada (voltar versão)",
    description="Runs já iniciados continuam na versão que referenciam. Rascunho → 409.",
    responses={
        404: VERSION_NOT_FOUND,
        409: problem_example(409, "invalid_transition", "version 4 is a draft; publish it"),
    },
)
async def activate_workflow_version(
    key: Slug, version: Version, caller: MjvAdmin, admin: Admin
) -> WorkflowVersionOut:
    info = await admin.activate_workflow_version.execute(
        key, version, caller.principal, caller.scope
    )
    return WorkflowVersionOut.from_info(info)


@router.post(
    "/{key}/unpublish",
    response_model=WorkflowVersionOut,
    summary="Despublica o squad: fica sem versão ativa e com um rascunho para republicar",
    description=(
        "O motor deixa de rodar o squad; runs já iniciados continuam na versão que "
        "referenciam. Versão publicada é imutável: sem rascunho, nasce um (N+1) com o "
        "conteúdo da mais recente; com um, ele segue. Devolve o rascunho. Sem versão ativa → 409."
    ),
    responses={
        404: WORKFLOW_NOT_FOUND,
        409: problem_example(409, "invalid_transition", "workflow 'comite' is not published"),
    },
)
async def unpublish_workflow(key: Slug, caller: MjvAdmin, admin: Admin) -> WorkflowVersionOut:
    info = await admin.unpublish_workflow.execute(key, caller.principal, caller.scope)
    return WorkflowVersionOut.from_info(info)
