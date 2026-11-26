"""A fábrica das seis rotas de uma entidade da v3.

As quatro entidades diferem no DADO (corpo, resumo, ficha), não no fluxo. Escrever 24
handlers à mão seria a forma mais segura de fazê-los divergir — um 404 que vira 500 numa
delas, um `persona` que escapa na lista de outra.

Ordem dos portões, em toda rota de escrita: 401 (sem `x-user-sub`) → 403 (sem
`mjv-admin`) → 422 (corpo). As dependencies resolvem antes do corpo — medido no
`PUT /squad/studio/squads/{slug}` e pinado em `test_routes_v3_borda.py`.
"""

# ⚠ SEM `from __future__ import annotations`: os handlers anotam o corpo com
# `corpo_model`, uma variável LOCAL da fábrica. Com anotações adiadas o FastAPI tentaria
# resolver a string "corpo_model" nos globais do módulo e não a acharia.
import logging

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel

import db
from ai_crew import escrita, leitura
from routes._guard import guard as _guard
from tenant import get_current_user_id
from v3.auth import exigir_mjv_admin
from v3.schemas import RespostaDaGravacao, RespostaEmUso

log = logging.getLogger(__name__)


def _ler(fn):
    return _guard(db.read(lambda s: s.run_sync(fn)))


def _escrever(fn):
    return _guard(db.write(lambda s: s.run_sync(fn)))


def _traduzir(exc: escrita.ErroDaV3):
    """Recusa do escritor → resposta HTTP. `EmUso` é a única com corpo estruturado."""
    if isinstance(exc, escrita.EmUso):
        corpo = RespostaEmUso(detail=str(exc), referenciado_por=exc.referencias)
        return JSONResponse(status_code=409, content=corpo.model_dump())
    status = {
        escrita.NaoEncontrado: 404,
        escrita.SlugTomado: 409,
        escrita.SlugArquivado: 409,
        escrita.VersaoConcorrente: 409,
        escrita.CorpoInvalido: 422,
    }
    for tipo, codigo in status.items():
        if isinstance(exc, tipo):
            raise HTTPException(status_code=codigo, detail=str(exc)) from exc
    raise exc


def montar_router(
    entidade: str,
    rotulo: str,
    corpo_model: type[BaseModel],
    resumo_model: type[BaseModel],
    ficha_model: type[BaseModel],
) -> APIRouter:
    """As seis rotas de `/{rotulo}` sobre a entidade `entidade` do `ai_crew`."""
    router = APIRouter(prefix=f"/{rotulo}", tags=["v3"])
    campos = tuple(corpo_model.model_fields)

    def normalizar(ficha: dict) -> dict:
        return corpo_model.model_validate({k: ficha[k] for k in campos if k in ficha}).model_dump()

    async def _ficha(slug: str):
        dados = await _ler(lambda s: leitura.ficha(s, entidade, slug))
        if dados is None:
            raise HTTPException(status_code=404, detail=f"{rotulo[:-1]} '{slug}' não encontrado")
        return ficha_model.model_validate(dados)

    async def _gravar(corpo: BaseModel, sub: str, *, criar: bool):
        dados = corpo.model_dump()
        try:
            r = await _escrever(
                lambda s: escrita.gravar(
                    s, entidade, dados, sub=sub, criar=criar, normalizar=normalizar
                )
            )
        except escrita.ErroDaV3 as exc:
            return _traduzir(exc)
        log.info("v3: %s %s %s v%s por %s", entidade, r.slug, r.acao, r.version, sub)
        return RespostaDaGravacao(slug=r.slug, version=r.version, status=r.status, acao=r.acao)

    @router.get("", response_model=list[resumo_model])
    async def listar(_sub: str = Depends(get_current_user_id)):
        return await _ler(lambda s: leitura.listar(s, entidade))

    @router.get("/{slug}", response_model=ficha_model)
    async def ler(slug: str, _sub: str = Depends(get_current_user_id)):
        return await _ficha(slug)

    @router.post("", status_code=201, response_model=RespostaDaGravacao)
    async def criar(corpo: corpo_model, sub: str = Depends(exigir_mjv_admin)):  # type: ignore[valid-type]
        return await _gravar(corpo, sub, criar=True)

    @router.put("/{slug}", response_model=RespostaDaGravacao)
    async def atualizar(slug: str, corpo: corpo_model, sub: str = Depends(exigir_mjv_admin)):  # type: ignore[valid-type]
        if corpo.slug != slug:
            # Renomear não é atualizar: o slug é a identidade que as arestas dos outros
            # apontam por nome no contrato.
            raise HTTPException(
                status_code=422, detail=f"o slug do corpo ({corpo.slug!r}) difere do caminho"
            )
        return await _gravar(corpo, sub, criar=False)

    @router.delete("/{slug}", status_code=204, response_class=Response)
    async def arquivar(slug: str, sub: str = Depends(exigir_mjv_admin)):
        try:
            await _escrever(lambda s: escrita.arquivar(s, entidade, slug, sub))
        except escrita.ErroDaV3 as exc:
            return _traduzir(exc)
        log.info("v3: %s %s arquivado por %s", entidade, slug, sub)
        return Response(status_code=204)

    @router.post("/{slug}/restore", response_model=ficha_model)
    async def restaurar(slug: str, sub: str = Depends(exigir_mjv_admin)):
        try:
            await _escrever(lambda s: escrita.restaurar(s, entidade, slug))
        except escrita.ErroDaV3 as exc:
            return _traduzir(exc)
        log.info("v3: %s %s restaurado por %s", entidade, slug, sub)
        return await _ficha(slug)

    return router
