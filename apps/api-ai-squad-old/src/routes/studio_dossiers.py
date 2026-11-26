"""O acervo de dossiês do Squad Studio: a tela de Dossiês falando com o banco.

Módulo próprio, e não mais um assunto dentro de `routes/studio.py`: aquele arquivo já
carrega dois (o CRUD de squad e a sugestão de elenco pela LLM) em ~450 linhas, e as nove
rotas de dossiê fariam três. O prefixo é o mesmo (`/squad`, via `API_PREFIX` do `main.py`)
e `routes/__init__.py` continua vazio — o registro é `from routes import …` lá.

O acervo é **compartilhado e curado pelo time da MJV** (`context.md` D-3): `tenant_id` é
sempre `NULL`, `created_by` é rastro de autoria e quem escreve é quem tem o papel
`mjv-admin`. Ler é de todo mundo (D-7).

⚠ **`{filename}` NÃO vira caminho em disco.** Ele chega pela URL e termina como parâmetro
LIGADO de um `WHERE filename = :f` — nunca concatenado a um caminho, nunca aberto. É a
diferença desta família para `GET /squad/v2/knowledge/{slug}/{arquivo}`, que abre o `.md`
em `crew_data/` e por isso precisa da allowlist de forma em
`v2.engine.dossier.read_slice_for_reader`. As duas parecem a mesma rota e não são; quem
for "harmonizá-las" depois precisa saber que a allowlist de lá protege contra travessia de
caminho, e que aqui não há caminho para atravessar.

⚠ **O que estas rotas gravam NÃO chega a sessão nenhuma** (risco R-1 da spec). Existem três
fontes paralelas de dossiê hoje: o disco (`crew_data/library/knowledge/dossiers/`, servido
pela `v2/knowledge`), a tabela `crew.crew_dossiers` (o MOTOR, via `inject.dossier`) e
`ai_crew.dossier` (esta). Só a segunda alimenta prompt. Um dossiê criado aqui aparece na
tela, versiona, arquiva — e nenhum agente o lê. Fechar isso é entrega própria, e foi
deliberadamente deixada fora do escopo (D-4); dizer o contrário na tela seria prometer o
que o sistema não faz.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import text

import db
from ai_crew import scoping, writer
from ai_crew.models import SCHEMA
from routes._contratos import Corpo
from routes._guard import guard as _guard
from tenant import get_resolved_tenant_id, require_mjv_admin

router = APIRouter(tags=["studio-dossiers"])
log = logging.getLogger(__name__)


# ── Contrato de saída ────────────────────────────────────────────────────────
#
# ⚠ Nenhum modelo aqui tem `model`, provider ou endpoint (G5 / R19 da spec). Diferente do
# CRUD de agentes, aqui isso é fácil de sustentar: dossiê não tem `persona` nem system
# prompt — não existe campo sensível a esconder. É a única superfície nova desta entrega
# estritamente mais segura que a da entrega irmã.


class SliceNaLista(BaseModel):
    """Um documento do dossiê, na LISTAGEM. Sem `body` — ver `RespostaDoAcervo`."""

    filename: str
    slice: str
    ordinal: int
    sources: list[str]
    #: `octet_length(body)` — bytes, não caracteres.
    size: int
    updatedAt: str | None


class DossieNaLista(BaseModel):
    slug: str
    name: str
    description: str
    sources: list[str]
    #: `files` = veio de `crew_data/` pelo ingestor · `panel` = escrito no Estúdio.
    origin: str
    updatedAt: str | None
    slices: list[SliceNaLista]


class RespostaDoAcervo(BaseModel):
    """O acervo inteiro, com metadados de todos os documentos e **nenhum corpo**.

    A ausência do `body` é medida, não estética (design RF-1): no corpus de hoje os corpos
    somam 238,3 KB contra 8,9 KB de metadado — 27× —, e a busca da tela
    (`matchesKnowledgeSearch`) nunca olha o conteúdo. `size` existe para ocupar o lugar
    dele no que a tela precisa mostrar.
    """

    dossiers: list[DossieNaLista]


class RespostaDaSlice(BaseModel):
    """O corpo de UM documento. É o único lugar em que `body` sai do serviço."""

    dossier: str
    filename: str
    slice: str
    body: str


def _iso(valor) -> str | None:
    return valor.isoformat() if valor is not None else None


# ── As duas leituras ─────────────────────────────────────────────────────────
#
# Sem `require_mjv_admin`: ler o acervo é de todo mundo (D-7 / R18-AC3). Elas declaram
# `get_resolved_tenant_id` porque o recorte de posse é do `scoping`, e porque é ele que
# produz o 401 de quem não se identificou — portão antes da forma.


@router.get("/studio/dossiers", response_model=RespostaDoAcervo)
async def listar_dossiers(
    tenant_id: str = Depends(get_resolved_tenant_id),
) -> RespostaDoAcervo:
    """O acervo não arquivado que este cliente enxerga, com os metadados das slices.

    401 sem `x-user-sub` ou sem `x-tenant-id` · 503 banco fora.

    O recorte (posse + arquivamento) é de `scoping.dossiers_visiveis`, não daqui: filtrar
    na rota faria a segunda rota que lê dossiê repetir a regra, e regra repetida é regra
    que uma das cópias vai esquecer.
    """

    def _le(sessao) -> list[scoping.DossierVisivel]:
        """Roda o leitor SÍNCRONO dentro da sessão async.

        `run_sync` é a ponte greenlet do SQLAlchemy — o mesmo mecanismo que
        `routes/studio.py` usa para `writer.gravar_squad`, e pelo mesmo motivo: o
        `scoping` é UM código só, compartilhado com o CLI de ingestão, que não tem event
        loop. Uma segunda versão async divergiria da primeira na primeira mudança.
        """
        return scoping.dossiers_visiveis(sessao, SCHEMA, tenant_id)

    dossies = await _guard(db.read(lambda s: s.run_sync(_le)))

    return RespostaDoAcervo(
        dossiers=[
            DossieNaLista(
                slug=d.slug,
                name=d.name,
                description=d.description,
                sources=list(d.sources),
                origin=d.origin,
                updatedAt=_iso(d.updated_at),
                slices=[
                    SliceNaLista(
                        filename=sl.filename,
                        slice=sl.slice,
                        ordinal=sl.ordinal,
                        sources=list(sl.sources),
                        size=sl.size,
                        updatedAt=_iso(sl.updated_at),
                    )
                    for sl in d.slices
                ],
            )
            for d in dossies
        ]
    )


@router.get(
    "/studio/dossiers/{slug}/slices/{filename}", response_model=RespostaDaSlice
)
async def ler_slice(
    slug: str,
    filename: str,
    tenant_id: str = Depends(get_resolved_tenant_id),
) -> RespostaDaSlice:
    """O corpo de um documento. 404 para dossiê ou arquivo inexistente **ou arquivado**.

    401 sem `x-user-sub` ou sem `x-tenant-id` · 503 banco fora.

    ⚠ O arquivado responde 404, e não 403 nem 410: para quem chama, ele não está no
    acervo, e distinguir "não existe" de "existe e saiu" entregaria a existência de algo
    que a listagem não mostra. É a mesma escolha de `ReferenciaDesconhecida`, que não
    distingue "não existe" de "é de outro cliente".

    ⚠ `filename` é parâmetro LIGADO — ver o ⚠ do topo do módulo.
    """

    def _le(sessao) -> tuple[str, str] | None:
        return _corpo_da_slice(sessao, slug, filename, tenant_id)

    achado = await _guard(db.read(lambda s: s.run_sync(_le)))
    if achado is None:
        raise HTTPException(status_code=404, detail="documento não encontrado")

    corpo, nome_da_fatia = achado
    return RespostaDaSlice(
        dossier=slug, filename=filename, slice=nome_da_fatia, body=corpo
    )


def _corpo_da_slice(
    conn, slug: str, filename: str, tenant_id: str
) -> tuple[str, str] | None:
    """`(body, slice)` da versão publicada corrente, ou `None`.

    Consulta à parte, e não um campo a mais em `dossiers_visiveis`, porque é exatamente a
    separação que a RF-1 do design compra: o corpo sai do serviço UM documento por vez,
    quando alguém o abre — nunca no atacado.

    ⚠ **O dossiê é resolvido por `scoping.resolver`, e não por um `WHERE d.slug` aqui.**
    A listagem aplica o desempate de posse (`DISTINCT ON` com "o do tenant vence") e o
    recorte de arquivamento; se esta rota resolvesse o slug por conta própria, ela poderia
    abrir o documento de uma pasta que a listagem não mostrou. Uma regra, um lugar — e é
    de graça, porque o `resolver` já ignora o arquivado desde a T5.

    Sobra então UMA metade do 404 para tratar aqui: a slice. Ela some pelo mesmo `None`
    quando o nome não existe no dossiê ou quando foi arquivada sozinha.
    """
    dossier_id = scoping.resolver(conn, SCHEMA, "dossier", slug, tenant_id)
    if dossier_id is None:
        return None

    linha = conn.execute(
        text(
            f"""
            SELECT v.body, v.slice
              FROM {SCHEMA}.dossier_slice s
              JOIN {SCHEMA}.dossier_slice_version v ON v.id = s.published_version_id
             WHERE s.dossier_id = :dossier_id
               AND s.filename = :filename
               AND s.archived_at IS NULL
            """
        ),
        {"dossier_id": dossier_id, "filename": filename},
    ).one_or_none()
    return (linha.body or "", linha.slice or "") if linha else None


# ── Contrato de entrada ──────────────────────────────────────────────────────
#
# ⚠ Nenhum corpo aceita `tenant_id`, `created_by`, `origin`, `source_path` nem
# `content_hash`. Com o `extra="forbid"` de `Corpo`, mandá-los é **422** — e essa é a
# resposta certa, porque quem os mandasse estaria tentando escolher o próprio dono. Os
# três primeiros o servidor carimba; os dois últimos não existem para um dossiê que não
# veio de arquivo.


class _DadosDoDossie(Corpo):
    """Os campos de VERSÃO. Renomear a pasta é editar `name`, e produz `vN+1`."""

    name: str
    description: str = ""
    sources: list[str] = Field(default_factory=list)
    indexBody: str = ""

    @field_validator("name")
    @classmethod
    def _nome_nao_vazio(cls, v: str) -> str:
        # Mesma regra do squad: uma linha sem nome é uma linha que nenhuma lista consegue
        # mostrar.
        if not (v or "").strip():
            raise ValueError("o dossiê precisa de um nome")
        return v.strip()


class DossieNovo(_DadosDoDossie):
    """O `POST`. O `slug` vem do CLIENTE, e não é derivado do `name` no servidor.

    Derivar no servidor faria o nome e o endereço divergirem na primeira renomeação: a
    tela já mostra o slug na URL do dossiê, e `name` é campo de versão — renomear produz
    `vN+1` e o endereço NÃO muda. Se o servidor recalculasse o slug a cada nome novo, a
    URL aberta no navegador de alguém passaria a apontar para outra coisa em silêncio.
    """

    slug: str

    @field_validator("slug")
    @classmethod
    def _slug_utilizavel(cls, v: str) -> str:
        v = (v or "").strip()
        # O slug vira segmento de URL nas oito rotas seguintes. Barra, espaço ou vazio
        # produziriam um endereço que não resolve de volta — e o erro apareceria só na
        # próxima navegação, longe daqui.
        if not v or "/" in v or v != v.strip() or " " in v:
            raise ValueError("slug inválido: sem espaços, sem barras, não vazio")
        return v


class DossieEditado(_DadosDoDossie):
    """O `PUT`. Mesmo corpo, **sem** `slug`: o endereço não muda ao renomear."""


class RespostaDaGravacao(BaseModel):
    """O que o front precisa saber depois de salvar.

    Sem id interno: o identificador que o front usa é o SLUG. Expor o id só convidaria a
    construir URL com ele.

    ⚠ `acao` vem de `versioning.plan()`, que é compartilhado com o ingestor, então o
    vocabulário é o dele: `criar_rascunho` aqui significa "criou a versão N+1", e essa
    versão nasce `published` — no dossiê não existe gesto de publicar.
    """

    slug: str
    version: int
    status: str
    acao: str


def _bloqueio(detalhe: str, bloqueadores) -> JSONResponse:
    """O 409 de uso, com corpo ESTRUTURADO.

    É o único erro desta família que não cabe num `detail` de texto: a tela precisa
    NOMEAR quem bloqueia (R25), e "está em uso por 3 agentes" não deixa ninguém resolver
    nada. `HTTPException` envelopa tudo em `{"detail": …}`, então a resposta é montada à
    mão para `bloqueadores` sair no topo, como o contrato do design declara.
    """
    return JSONResponse(
        status_code=409,
        content={
            "detail": detalhe,
            "bloqueadores": [
                {"tipo": b.tipo, "slug": b.slug, "name": b.name} for b in bloqueadores
            ],
        },
    )


# ── As quatro escritas do dossiê ─────────────────────────────────────────────
#
# Todas atrás de `require_mjv_admin`: o acervo é curado por um time (D-3). Ler é de todo
# mundo, escrever não.
#
# ⚠ **A ordem dos portões é 401 → 403 → 422**, e não é escolha desta rota: o FastAPI
# resolve as dependencies ANTES de validar o corpo, e `get_current_user_id` é dependency
# de `require_mjv_admin`. Um POST sem header e com corpo inválido responde 401. Medido em
# `test_routes_studio.py` para o squad, e vale igual aqui.


@router.post("/studio/dossiers", response_model=RespostaDaGravacao, status_code=201)
async def criar_dossier(
    corpo: DossieNovo,
    tenant_id: str = Depends(get_resolved_tenant_id),
    sub: str = Depends(require_mjv_admin),
) -> RespostaDaGravacao:
    """Cria a pasta. **201**.

    409 slug já em uso · 409 slug de dossiê ARQUIVADO (o slug dele continua reservado) ·
    409 slug de dossiê do repositório do motor · 422 corpo inválido · 401/403 · 503.

    ⚠ `writer.gravar_dossier` é um UPSERT — ele atualizaria um dossiê existente em vez de
    recusar. Quem faz a diferença entre criar e editar é ESTA rota, e a checagem vem
    ANTES da escrita: deixar o upsert rodar e olhar o `acao` depois já teria gravado uma
    versão que ninguém pediu.
    """

    def _escreve(sessao) -> writer.ResultadoGravacao:
        from ai_crew.entities import DossierAutorado

        if scoping.resolver(sessao, SCHEMA, "dossier", corpo.slug, tenant_id) is not None:
            raise _JaExiste(corpo.slug)

        doc = DossierAutorado(
            slug=corpo.slug, name=corpo.name, description=corpo.description,
            sources=corpo.sources, index_body=corpo.indexBody,
        )
        return writer.gravar_dossier(sessao, SCHEMA, doc, created_by=sub)

    resultado = await _grava(_escreve)
    log.info("studio: dossiê %s criado por %s", resultado.slug, sub)
    return _resposta(resultado)


@router.put("/studio/dossiers/{slug}", response_model=RespostaDaGravacao)
async def editar_dossier(
    slug: str,
    corpo: DossieEditado,
    tenant_id: str = Depends(get_resolved_tenant_id),
    sub: str = Depends(require_mjv_admin),
) -> RespostaDaGravacao:
    """Atualiza a pasta. **200**. Renomear é isto — `name` é campo de versão.

    404 inexistente **ou arquivado** · 409 dossiê do motor · 422 · 401/403 · 503.

    Salvar sem editar devolve `acao: "inalterado"` e **não** grava versão: cada versão a
    mais é uma linha que a INV-10 torna imutável, e que nunca mais sai do banco.
    """

    def _escreve(sessao) -> writer.ResultadoGravacao:
        from ai_crew.entities import DossierAutorado

        # `resolver` já ignora o arquivado (T5), então as duas metades do 404 — não
        # existe e saiu do acervo — caem no mesmo `None`. Sem esta checagem o UPSERT
        # CRIARIA o dossiê, e um `PUT` que cria em cima de um 404 é surpresa pura.
        if scoping.resolver(sessao, SCHEMA, "dossier", slug, tenant_id) is None:
            raise _NaoExiste(slug)

        doc = DossierAutorado(
            slug=slug, name=corpo.name, description=corpo.description,
            sources=corpo.sources, index_body=corpo.indexBody,
        )
        return writer.gravar_dossier(sessao, SCHEMA, doc, created_by=sub)

    resultado = await _grava(_escreve)
    log.info("studio: dossiê %s %s por %s", resultado.slug, resultado.acao, sub)
    return _resposta(resultado)


@router.delete("/studio/dossiers/{slug}", status_code=204, response_model=None)
async def arquivar_dossier(
    slug: str,
    sub: str = Depends(require_mjv_admin),
    _tenant_id: str = Depends(get_resolved_tenant_id),
) -> Response:
    """Tira a pasta do acervo. **204**. Arquiva; não apaga.

    409 em uso, com `bloqueadores[]` · 409 dossiê do motor · 404 inexistente · 401/403 ·
    503.

    ⚠ **Apagar de verdade falharia no banco.** `expert_dossier.dossier_id` e
    `squad_expert.dossier_id` são `ondelete="RESTRICT"`. O 409 daqui é a MESMA recusa que
    o Postgres daria — só que com a lista de quem bloqueia, que é o que a tela precisa
    para dizer o nome deles.

    Arquivar leva as slices junto, na mesma transação.
    """

    def _escreve(sessao):
        return writer.arquivar_dossier(sessao, SCHEMA, slug, arquivado_por=sub)

    bloqueadores = await _grava(_escreve)
    if bloqueadores:
        return _bloqueio(f"dossiê em uso por {len(bloqueadores)}", bloqueadores)

    log.info("studio: dossiê %s arquivado por %s", slug, sub)
    return Response(status_code=204)


@router.post("/studio/dossiers/{slug}/restore", response_model=None)
async def restaurar_dossier(
    slug: str,
    sub: str = Depends(require_mjv_admin),
    _tenant_id: str = Depends(get_resolved_tenant_id),
) -> Response:
    """Devolve a pasta ao acervo. **200**. 404 se ela não estava arquivada.

    ⚠ Restaura só as slices que saíram COM ela: um documento apagado ANTES continua fora.
    Restaurar a pasta não é desfazer todo apagamento que já houve dentro dela.

    404 e não 409 para o não-arquivado: para quem chama, "restaurar o que já está no
    acervo" não é conflito, é pedido sem objeto.
    """

    def _escreve(sessao) -> bool:
        return writer.restaurar_dossier(sessao, SCHEMA, slug)

    if not await _grava(_escreve):
        raise HTTPException(status_code=404, detail="dossiê arquivado não encontrado")

    log.info("studio: dossiê %s restaurado por %s", slug, sub)
    return JSONResponse(status_code=200, content={"slug": slug})


# ── As três escritas da slice ────────────────────────────────────────────────


class SliceEditada(Corpo):
    """O documento como a tela o envia.

    ⚠ **`ordinal` NÃO está aqui, e a ausência é a decisão.** Com o `extra="forbid"` de
    `Corpo`, mandá-lo é 422. A tela não tem gesto de reordenar documento, então aceitar o
    campo abriria um estado que nenhuma interface consegue produzir nem corrigir — e o
    servidor já o atribui sozinho: `MAX(ordinal)+1` na criação, o valor corrente no
    update.
    """

    slice: str
    body: str
    sources: list[str] = Field(default_factory=list)

    @field_validator("body")
    @classmethod
    def _corpo_nao_vazio(cls, v: str) -> str:
        # Um documento sem conteúdo é uma linha no acervo que não ensina nada a ninguém —
        # e a tela não tem como mostrar a diferença entre ele e um erro de upload.
        if not (v or "").strip():
            raise ValueError("o documento precisa de conteúdo")
        return v


class DestinoDaSlice(Corpo):
    """O corpo do `move`. `para` é o SLUG do dossiê de destino."""

    para: str


@router.put("/studio/dossiers/{slug}/slices/{filename}", response_model=None)
async def gravar_slice(
    slug: str,
    filename: str,
    corpo: SliceEditada,
    tenant_id: str = Depends(get_resolved_tenant_id),
    sub: str = Depends(require_mjv_admin),
) -> JSONResponse:
    """Cria (**201**) ou atualiza (**200**) um documento do dossiê.

    404 dossiê inexistente ou arquivado · 409 dossiê do motor · 422 corpo inválido,
    `body` vazio ou `ordinal` enviado · 401/403 · 503.

    ⚠ **O status varia com o desfecho**, e por isso a resposta é montada à mão: 201 quando
    a identidade nasceu, 200 quando já existia. É a diferença que faz a tela saber se
    acabou de criar um documento ou de salvar um que já estava lá — e `status_code` no
    decorator é fixo.

    Salvar sem editar devolve `acao: "inalterado"` e não grava versão.
    """

    def _escreve(sessao) -> writer.ResultadoGravacao:
        from ai_crew.entities import DossierSliceAutorada

        # O 404 do dossiê vem daqui, e não do escritor: `gravar_slice` levantaria
        # `ReferenciaDesconhecida`, que `_grava` também traduz em 404 — mas checar antes
        # deixa a rota dizer QUAL das duas coisas faltou, e é o mesmo `resolver` que a
        # listagem usa, então nunca se escreve numa pasta que a tela não mostrou.
        if scoping.resolver(sessao, SCHEMA, "dossier", slug, tenant_id) is None:
            raise _NaoExiste(slug)

        doc = DossierSliceAutorada(
            dossier_slug=slug, filename=filename, slice=corpo.slice,
            sources=corpo.sources, body=corpo.body,
        )
        return writer.gravar_slice(sessao, SCHEMA, doc)

    resultado = await _grava(_escreve)
    nasceu = resultado.acao == "criar_identidade"
    log.info("studio: documento %s/%s %s por %s", slug, filename, resultado.acao, sub)
    return JSONResponse(
        status_code=201 if nasceu else 200,
        content={
            "dossier": slug, "filename": resultado.slug,
            "version": resultado.version, "status": resultado.status,
            "acao": resultado.acao,
        },
    )


@router.delete("/studio/dossiers/{slug}/slices/{filename}", status_code=204,
               response_model=None)
async def arquivar_slice(
    slug: str,
    filename: str,
    tenant_id: str = Depends(get_resolved_tenant_id),
    sub: str = Depends(require_mjv_admin),
) -> Response:
    """Tira UM documento do dossiê. **204**. Arquiva; não apaga.

    409 em uso, com `bloqueadores[]` · 409 dossiê do motor · 404 dossiê ou documento
    inexistente · 401/403 · 503.

    A aresta que bloqueia aqui é `expert_dossier_slice` — o agente que cita este arquivo
    por nome dentro de `## Seus dossiês`. Também `ondelete="RESTRICT"`: apagar de verdade
    falharia no banco.
    """

    def _escreve(sessao):
        dossier_id = scoping.resolver(sessao, SCHEMA, "dossier", slug, tenant_id)
        if dossier_id is None:
            raise _NaoExiste(slug)
        return writer.arquivar_slice(
            sessao, SCHEMA, dossier_id, filename, arquivado_por=sub
        )

    bloqueadores = await _grava(_escreve)
    if bloqueadores:
        return _bloqueio(f"documento em uso por {len(bloqueadores)}", bloqueadores)

    log.info("studio: documento %s/%s arquivado por %s", slug, filename, sub)
    return Response(status_code=204)


@router.post("/studio/dossiers/{slug}/slices/{filename}/move", response_model=None)
async def mover_slice(
    slug: str,
    filename: str,
    corpo: DestinoDaSlice,
    tenant_id: str = Depends(get_resolved_tenant_id),
    sub: str = Depends(require_mjv_admin),
) -> JSONResponse:
    """Muda o documento de pasta. **200**.

    404 origem, destino ou documento inexistente · 409 `filename` já ocupado no destino ·
    409 se qualquer das duas pontas veio do repositório do motor · 401/403 · 503.

    ⚠ **Mover é gesto próprio, e não apagar + criar do outro lado.** O `UPDATE` de
    `dossier_id` preserva o id da identidade, e com ele as versões e as arestas
    `expert_dossier_slice`. Recriar do outro lado geraria uma identidade nova com `v1` e
    deixaria os agentes que citam o arquivo apontando para a antiga — que, pela mesma
    aresta `RESTRICT`, nem poderia ser apagada.
    """

    def _escreve(sessao) -> None:
        origem_id = scoping.resolver(sessao, SCHEMA, "dossier", slug, tenant_id)
        destino_id = scoping.resolver(sessao, SCHEMA, "dossier", corpo.para, tenant_id)
        if origem_id is None or destino_id is None:
            raise _NaoExiste(slug if origem_id is None else corpo.para)

        slice_id = writer.slice_do_dossie(sessao, SCHEMA, origem_id, filename)
        if slice_id is None:
            raise _NaoExiste(filename)

        writer.mover_slice(sessao, SCHEMA, slice_id, destino_id)

    await _grava(_escreve)
    log.info("studio: documento %s movido de %s para %s por %s",
             filename, slug, corpo.para, sub)
    return JSONResponse(
        status_code=200, content={"dossier": corpo.para, "filename": filename}
    )


# ── A tradução das recusas em HTTP ───────────────────────────────────────────


class _JaExiste(Exception):
    """Slug tomado por um dossiê ATIVO. Só a rota conhece — o escritor faz upsert."""


class _NaoExiste(Exception):
    """Slug que não resolve para este cliente: inexistente ou arquivado."""


async def _grava[T](escreve) -> T:
    """Roda a escrita SÍNCRONA numa transação e traduz cada recusa em status.

    Uma tradução, um lugar: as quatro rotas recusam pelos mesmos motivos, e repeti-las em
    cada `try` faria a quinta rota esquecer um dos casos.

    `run_sync` é a ponte greenlet do SQLAlchemy — o mesmo mecanismo de
    `routes/studio.py`, e pelo mesmo motivo: o `writer` é UM código só, compartilhado com
    o CLI de ingestão, que não tem event loop.
    """
    try:
        return await _guard(db.write(lambda s: s.run_sync(escreve)))
    except _JaExiste as exc:
        raise HTTPException(
            status_code=409, detail=f"já existe um dossiê com o slug '{exc.args[0]}'"
        ) from exc
    except _NaoExiste as exc:
        raise HTTPException(status_code=404, detail="dossiê não encontrado") from exc
    except writer.DossierArquivado as exc:
        # 409 e não 404: o slug ESTÁ ocupado — `uq_dossier_slug_compartilhado` não enxerga
        # `archived_at`, de propósito. Reaproveitá-lo faria duas identidades distintas
        # responderem pelo mesmo nome no histórico dos agentes que as citam. A saída é
        # restaurar, e a mensagem precisa dizer isso, senão a pessoa fica sem movimento.
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except writer.DossierDeOutraOrigem as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except writer.FilenameEmUso as exc:
        # 409 e não 422: o corpo do pedido está correto — o conflito é com o ESTADO do
        # destino, e ele pode mudar (basta apagar ou renomear o que está lá).
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except writer.ReferenciaDesconhecida as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


def _resposta(resultado: writer.ResultadoGravacao) -> RespostaDaGravacao:
    return RespostaDaGravacao(
        slug=resultado.slug, version=resultado.version,
        status=resultado.status, acao=resultado.acao,
    )
