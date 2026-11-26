"""Os métodos do Squad Studio: a aba Métodos gravando no banco.

Cinco rotas por ora: as duas leituras da estante (`GET /squad/studio/methods` e
`GET /squad/studio/methods/{slug}`), o "Criar método" (`POST`), o "Apagar" (`DELETE`, que
ARQUIVA) e o aviso que a tela mostra antes dele (`GET /{slug}/usage`). Editar e restaurar
são as próximas tarefas de `.specs/features/studio-metodos-crud`.

**O método criado é do acervo COMPARTILHADO** (`context.md`, D-13, que revoga a D-12 na
criação): `tenant_id NULL`, com ou sem cliente na tela. O agente é sempre compartilhado e a
INV-13 o proíbe de declarar método de cliente — criado no tenant, o método nunca chegaria ao
seletor da ficha (`GET /squad/v3/methods`, que só olha `tenant_id IS NULL`). Quem escreve
continua sendo só `mjv-admin`.

**Ler é de todo mundo autenticado; escrever, só `mjv-admin`.** A leitura, o uso e o arquivar
recortam pelo tenant RESOLVIDO (`scoping.methods_visiveis`): o do tenant mais o
compartilhado. É o que mantém alcançáveis os métodos de tenant gravados sob a D-12.

⚠ `/squad/*` é publicado pelo ALB sem passar pelo gateway, e forja de `x-app-roles` direto
no ALB não tem barreira aqui (pendência registrada em `tenant.py`). Método não tem `persona`
nem system prompt, então o que essa forja exporia é material de biblioteca.
"""

from __future__ import annotations

import logging
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel

import db
from ai_crew import escrita, scoping
from ai_crew.models import SCHEMA
from routes._guard import guard as _guard
from tenant import get_resolved_tenant_id, require_mjv_admin
from v3.schemas import MethodCorpo, Referencia, RespostaDaGravacao, RespostaEmUso

router = APIRouter(tags=["studio-methods"])
log = logging.getLogger(__name__)


def _ler(fn):
    return _guard(db.read(lambda s: s.run_sync(fn)))


def _escrever(fn):
    return _guard(db.write(lambda s: s.run_sync(fn)))


# ── Leitura ──────────────────────────────────────────────────────────────────
#
# Forma em snake_case, a mesma do corpo do `POST` (`v3.schemas.MethodCorpo`): a tela lê e
# grava o mesmo documento.


class MetodoNaEstante(BaseModel):
    """Um método na LISTA. Sem `body`: `size` ocupa o lugar dele (ver `listar_metodos`)."""

    slug: str
    name: str
    kind: str
    description: str | None
    sources: list[str]
    modes: list[str]
    visual_artifact_path: str | None
    version: int
    status: str
    updated_at: datetime
    published_at: datetime | None
    size: int
    #: `True` = do acervo compartilhado da MJV · `False` = deste tenant.
    shared: bool


class MetodoFicha(MetodoNaEstante):
    body: str | None


class RespostaDaEstante(BaseModel):
    methods: list[MetodoNaEstante]


def _campos(m: scoping.MethodVisivel) -> dict:
    return {
        "slug": m.slug, "name": m.name, "kind": m.kind, "description": m.description,
        "sources": list(m.sources), "modes": list(m.modes),
        "visual_artifact_path": m.visual_artifact_path, "version": m.version,
        "status": m.status, "updated_at": m.updated_at, "published_at": m.published_at,
        "size": m.size, "shared": m.tenant_id is None,
    }


@router.get("/studio/methods", response_model=RespostaDaEstante)
async def listar_metodos(
    tenant_id: str = Depends(get_resolved_tenant_id),
) -> RespostaDaEstante:
    """Os métodos que este tenant enxerga — o dele e o compartilhado —, sem os arquivados.

    **Sem `body`**: nos 43 cards do corpus os corpos somam 132.610 B e os metadados que a
    estante usa, 12.124 B — 11×. A busca e a grade da estante só olham nome e descrição; o
    corpo sai pela ficha. 401 · 503.
    """
    metodos = await _ler(lambda s: scoping.methods_visiveis(s, SCHEMA, tenant_id))
    return RespostaDaEstante(methods=[MetodoNaEstante(**_campos(m)) for m in metodos])


@router.get("/studio/methods/{slug}", response_model=MetodoFicha)
async def ler_metodo(
    slug: str,
    tenant_id: str = Depends(get_resolved_tenant_id),
) -> MetodoFicha:
    """A ficha, COM `body`. 404 no inexistente, no arquivado e no de outro tenant · 401 · 503."""
    m = await _ler(lambda s: scoping.method_visivel(s, SCHEMA, slug, tenant_id))
    if m is None:
        raise HTTPException(status_code=404, detail=f"método '{slug}' não encontrado")
    return MetodoFicha(**_campos(m), body=m.body)


# ── Escrita ──────────────────────────────────────────────────────────────────

_STATUS = {
    escrita.SlugTomado: 409,
    escrita.SlugArquivado: 409,
    escrita.CorpoInvalido: 422,
}


# Sem `get_resolved_tenant_id`: o dono é sempre o acervo compartilhado, e o `x-customer-id`
# que a tela mande é ignorado. A ordem dos portões segue 401 → 403 → 422.
@router.post("/studio/methods", response_model=RespostaDaGravacao, status_code=201)
async def criar_metodo(
    corpo: MethodCorpo,
    sub: str = Depends(require_mjv_admin),
) -> RespostaDaGravacao:
    """Cria o método no acervo compartilhado, `v1` publicada. **201**.

    409 slug já em uso em qualquer dono (ativo ou arquivado) ·
    422 corpo inválido ou `visual_artifact_path` inexistente · 401/403 · 503.
    """
    dados = corpo.model_dump()
    try:
        r = await _escrever(lambda s: escrita.criar_metodo_compartilhado(s, dados, sub=sub))
    except escrita.ErroDaV3 as exc:
        for tipo, codigo in _STATUS.items():
            if isinstance(exc, tipo):
                raise HTTPException(status_code=codigo, detail=str(exc)) from exc
        raise
    log.info("studio: método %s criado no acervo compartilhado por %s", r.slug, sub)
    return RespostaDaGravacao(slug=r.slug, version=r.version, status=r.status, acao=r.acao)


# ── Arquivar ─────────────────────────────────────────────────────────────────
#
# O "Apagar" da estante é SOFT DELETE: `archived_at` na identidade, versões e arestas
# intactas — é a única forma que o schema admite (`models.ArquivavelMixin`). E é bloqueado
# quando o método está em uso (P-5, `uso.quem_usa`): a tela consulta `/usage` antes de
# pedir, e o `DELETE` refaz a checagem sob trava.


class RespostaDoUso(BaseModel):
    #: Vazio = livre para arquivar.
    referenciado_por: list[Referencia]


def _nao_encontrado(exc: escrita.NaoEncontrado) -> HTTPException:
    return HTTPException(status_code=404, detail=str(exc))


# Mesma ordem de portões do `POST` (ver o ⚠ acima de `criar_metodo`).
@router.get("/studio/methods/{slug}/usage", response_model=RespostaDoUso)
async def uso_do_metodo(
    slug: str,
    _sub: str = Depends(require_mjv_admin),
    tenant_id: str = Depends(get_resolved_tenant_id),
) -> RespostaDoUso:
    """Quem referencia o método — agentes e squads ativos, de qualquer dono.

    Só `mjv-admin`: a lista nomeia squads e agentes de OUTROS clientes, e só quem pode
    arquivar precisa vê-la. 404 inexistente/arquivado/de outro tenant · 401/403 · 503.
    """
    try:
        refs = await _ler(
            lambda s: escrita.uso_do_metodo_do_tenant(s, slug, tenant_id=tenant_id)
        )
    except escrita.NaoEncontrado as exc:
        raise _nao_encontrado(exc) from exc
    return RespostaDoUso(referenciado_por=refs)


@router.delete("/studio/methods/{slug}", status_code=204, response_class=Response)
async def arquivar_metodo(
    slug: str,
    sub: str = Depends(require_mjv_admin),
    tenant_id: str = Depends(get_resolved_tenant_id),
):
    """Arquiva o método que o tenant enxerga (a cópia dele vence a compartilhada). **204**.

    409 em uso, com `referenciado_por` no corpo (mesmo formato do `DELETE` da v3) ·
    404 inexistente, já arquivado ou de outro tenant · 401/403 · 503.
    """
    try:
        await _escrever(
            lambda s: escrita.arquivar_metodo_do_tenant(s, slug, tenant_id=tenant_id, sub=sub)
        )
    except escrita.EmUso as exc:
        corpo = RespostaEmUso(detail=str(exc), referenciado_por=exc.referencias)
        return JSONResponse(status_code=409, content=corpo.model_dump())
    except escrita.NaoEncontrado as exc:
        raise _nao_encontrado(exc) from exc
    log.info("studio: método %s arquivado no tenant %s por %s", slug, tenant_id, sub)
    return Response(status_code=204)
