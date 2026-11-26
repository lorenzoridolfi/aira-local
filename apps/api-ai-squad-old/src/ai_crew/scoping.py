"""Quem enxerga o quê, e qual linha um slug resolve.

Existe como módulo próprio por uma razão só: **se cada rota inventar a sua resolução,
é assim que o acervo de um cliente aparece para outro.** A regra de desempate abaixo
tem de ser uma, escrita uma vez.

O modelo de posse (ver `PosseMixin` em `models.py`):

    tenant_id IS NULL   acervo compartilhado da MJV — todo cliente enxerga
    tenant_id = 'X'     do cliente X, e só ele

E a regra de desempate, que é o que torna "personalizar um agente da MJV" possível sem
renomear: **existindo os dois com o mesmo slug, o do tenant vence.**

⚠ Nada aqui devolve `persona` ou `model` de agente. Não é descuido de escopo: é a mesma
regra que `test_nao_vaza_llm.py` pina — esses campos são server-side-only, e o universo
que este módulo monta vai parar dentro de um prompt cujo retorno chega ao cliente.
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import text

# As identidades que têm dono. O nome da tabela entra em f-string de SQL, então ele NÃO
# pode vir de fora: esta tupla é a allowlist, e `_tabela()` recusa o resto. `dossier_slice`
# não está aqui porque herda o dono do dossiê pai (composição), e `visual_artifact`
# porque não tem dono.
ENTIDADES: tuple[str, ...] = ("squad", "expert", "method", "dossier")


def _tabela(entidade: str) -> str:
    if entidade not in ENTIDADES:
        raise ValueError(
            f"entidade sem posse: {entidade!r}. As que têm dono são {ENTIDADES}. "
            "Nome de tabela não pode vir de entrada do usuário."
        )
    return entidade


@dataclass(frozen=True)
class ExpertVisivel:
    """Um expert como o seletor o vê. Campos escolhidos para caber num prompt.

    Sem `persona` e sem `model` — ver o ⚠ do topo do módulo. Sem `uses_*` e
    `default_knowledge` porque não ajudam a decidir quem senta na mesa e só engordariam
    o contexto, que é o mesmo critério do `_user_prompt` da triagem.
    """

    expert_id: int
    slug: str
    name: str
    archetype: str
    description: str
    tensions: tuple[str, ...]
    #: `None` = do acervo compartilhado.
    tenant_id: str | None


#: As identidades que podem SAIR do acervo sem sair do banco (`archived_at`). Hoje duas:
#: `expert` desde `d1a4b7e92c05`, `dossier` e `dossier_slice` desde `e3c6d9a15b28`.
#:
#: ⚠ A cláusula é condicional, e não incondicional, porque `squad` e `method` NÃO têm a
#: coluna — um `AND archived_at IS NULL` fixo quebraria a resolução dos dois com erro de
#: SQL. Quando algum deles ganhar arquivamento, entra aqui e nada mais muda.
_ARQUIVAVEIS: frozenset[str] = frozenset({"expert", "dossier"})


def resolver(conn, schema: str, entidade: str, slug: str, tenant_id: str | None) -> int | None:
    """O id da identidade ATIVA que este slug resolve PARA ESTE tenant, ou `None`.

    O do tenant vence o compartilhado — é o `ORDER BY` abaixo, e é a única linha deste
    módulo que decide isso.

    ⚠ **O arquivado não resolve.** Sem isto, o `PUT` do squad ainda conseguiria sentar um
    agente arquivado num assento, ou ancorar um membro num dossiê que saiu do acervo: as
    duas escritas passam por `writer._ref`, que chama esta função e confia no que ela
    devolve. O recorte tem de estar AQUI, e não em cada chamador, pela mesma razão que o
    docstring do módulo dá para o recorte por tenant — se cada rota inventar a sua, uma
    delas vai esquecer.
    """
    tabela = _tabela(entidade)
    ativo = "AND archived_at IS NULL" if entidade in _ARQUIVAVEIS else ""
    return conn.execute(
        text(
            f"""
            SELECT id FROM {schema}.{tabela}
             WHERE slug = :slug
               AND (tenant_id IS NULL OR tenant_id = :tenant)
               {ativo}
             ORDER BY (tenant_id IS NOT NULL) DESC
             LIMIT 1
            """
        ),
        {"slug": slug, "tenant": tenant_id},
    ).scalar()


# A ordem de desempate do acervo SEM recorte: do tenant > compartilhado > de outro tenant
# (e entre dois outros, por `tenant_id`, para o resultado não depender da ordem física).
# Uma só, usada pela escrita do elenco e pelo universo da sugestão — se as duas
# divergissem, a LLM sugeriria um agente e a gravação sentaria outro com o mesmo slug.
_ORDEM_DO_ACERVO = """
    CASE WHEN i.tenant_id = :tenant THEN 0 WHEN i.tenant_id IS NULL THEN 1 ELSE 2 END,
    i.tenant_id
"""


def resolver_para_elenco(conn, schema: str, slug: str, tenant_id: str | None) -> int | None:
    """O expert que este slug resolve para SENTAR num squad deste tenant, ou `None`.

    Diferente de `resolver`: um agente pode ser usado em squad de um ou mais tenants
    (decisão D-5 de `.specs/features/studio-suggest-experts-compose/context.md`), então o
    de outro cliente também serve. O do próprio tenant continua vencendo, e o
    compartilhado vem antes do alheio.
    """
    return conn.execute(
        text(
            f"""
            SELECT i.id FROM {schema}.expert i
             WHERE i.slug = :slug
             ORDER BY {_ORDEM_DO_ACERVO}
             LIMIT 1
            """
        ),
        {"slug": slug, "tenant": tenant_id},
    ).scalar()


def experts_do_acervo(conn, schema: str, tenant_id: str | None) -> list[ExpertVisivel]:
    """TODOS os experts, de todos os donos — o universo da sugestão de elenco (D-2).

    Sem o recorte de `experts_visiveis`: o que a sugestão escolher, `resolver_para_elenco`
    senta. Slug repetido entre donos sai uma vez só, na ordem `_ORDEM_DO_ACERVO`; duas
    linhas com o mesmo slug no prompt fariam a LLM escolher "uma delas" sem critério.
    """
    linhas = conn.execute(
        text(
            f"""
            SELECT DISTINCT ON (i.slug)
                   i.id, i.slug, i.tenant_id,
                   v.name, v.archetype, v.description, v.tensions
              FROM {schema}.expert i
              JOIN {schema}.expert_version v ON v.expert_id = i.id
             -- Arquivado pela v3 sai do universo de escolha (R18 de `squad-v3-crud-ai-crew`).
             WHERE i.archived_at IS NULL
             ORDER BY i.slug, {_ORDEM_DO_ACERVO},
                      (v.id = i.published_version_id) DESC,
                      v.version DESC
            """
        ),
        {"tenant": tenant_id},
    ).all()
    return [_expert_visivel(linha) for linha in linhas]


def _expert_visivel(linha) -> ExpertVisivel:
    return ExpertVisivel(
        expert_id=linha.id,
        slug=linha.slug,
        name=linha.name or "",
        archetype=linha.archetype or "",
        description=linha.description or "",
        tensions=tuple(linha.tensions or ()),
        tenant_id=linha.tenant_id,
    )


def dono(conn, schema: str, entidade: str, ident_id: int) -> str | None:
    """De quem é esta identidade. `None` = acervo compartilhado."""
    tabela = _tabela(entidade)
    return conn.execute(
        text(f"SELECT tenant_id FROM {schema}.{tabela} WHERE id = :id"),
        {"id": ident_id},
    ).scalar()


def versao_efetiva(conn, schema: str, entidade: str, ident_id: int) -> int | None:
    """A versão que vale hoje para esta identidade: a publicada, senão a mais recente.

    A publicada CORRENTE é a apontada por `published_version_id` — não basta filtrar por
    `status='published'`, porque o histórico é a pilha de publicadas e mais de uma linha
    tem esse status. Quando não há publicada nenhuma (o caso do squad recém-escrito pelo
    painel, que nasce `draft`), vale a de maior `version`; INV-08 garante que só existe
    um rascunho, então não há ambiguidade.
    """
    tabela = _tabela(entidade)
    return conn.execute(
        text(
            f"""
            SELECT v.id
              FROM {schema}.{tabela} i
              JOIN {schema}.{tabela}_version v ON v.{tabela}_id = i.id
             WHERE i.id = :id
             ORDER BY (v.id = i.published_version_id) DESC, v.version DESC
             LIMIT 1
            """
        ),
        {"id": ident_id},
    ).scalar()


def experts_visiveis(conn, schema: str, tenant_id: str | None) -> list[ExpertVisivel]:
    """Os experts que este tenant enxerga: os dele mais os compartilhados.

    É o universo de escolha da sugestão de elenco. Recortá-lo aqui, e não filtrar depois,
    é o que impede a LLM de citar um agente de outro cliente na justificativa — o
    vazamento não precisaria nem do id voltar para virar dano.

    Quando o mesmo slug existe nos dois lados, sai só o do tenant (`DISTINCT ON`, com a
    mesma ordem de desempate do `resolver`). Duas linhas com o mesmo slug no prompt
    fariam a LLM escolher "uma delas" sem critério.
    """
    linhas = conn.execute(
        text(
            f"""
            SELECT DISTINCT ON (i.slug)
                   i.id, i.slug, i.tenant_id,
                   v.name, v.archetype, v.description, v.tensions
              FROM {schema}.expert i
              JOIN {schema}.expert_version v ON v.expert_id = i.id
             WHERE (i.tenant_id IS NULL OR i.tenant_id = :tenant)
               AND i.archived_at IS NULL
             ORDER BY i.slug,
                      (i.tenant_id IS NOT NULL) DESC,
                      (v.id = i.published_version_id) DESC,
                      v.version DESC
            """
        ),
        {"tenant": tenant_id},
    ).all()

    return [
        ExpertVisivel(
            expert_id=linha.id,
            slug=linha.slug,
            name=linha.name or "",
            archetype=linha.archetype or "",
            description=linha.description or "",
            tensions=tuple(linha.tensions or ()),
            tenant_id=linha.tenant_id,
        )
        for linha in linhas
    ]


# ── O acervo de dossiês ─────────────────────────────────────────────────────


@dataclass(frozen=True)
class SliceVisivel:
    """Um documento do dossiê, como a tela de Dossiês o lista.

    ⚠ **Sem `body`, de propósito** (design RF-1). Medido no corpus de hoje: os corpos
    somam 238,3 KB contra 8,9 KB de metadado — 27× —, e a busca da tela
    (`matchesKnowledgeSearch`) nunca olha o conteúdo. Mandar o texto de todos os
    documentos para listar uma pasta é pagar 27× por nada. Quem quer o corpo pede a rota
    da slice, um documento por vez.

    `size` existe justamente porque o corpo não vem: é o que a tela mostra no lugar.
    """

    slice_id: int
    filename: str
    slice: str
    ordinal: int
    sources: tuple[str, ...]
    #: `octet_length(body)` — bytes, não caracteres. O acento ocupa dois.
    size: int
    #: `published_at` da versão que vale hoje.
    updated_at: object | None


@dataclass(frozen=True)
class DossierVisivel:
    """Uma pasta do acervo, com os metadados dos documentos dela.

    `origin` NÃO vem de coluna: é `created_by IS NULL` (design §3.6). `_garantir_identidade`
    insere apenas as colunas de `_identidade_de` — para `dossier`, só `slug` —, então toda
    identidade ingerida tem o campo vazio e toda identidade do painel o tem preenchido.
    Derivar daí evita uma coluna que precisaria de migration, backfill e de alguém para
    mantê-la coerente com a realidade.

    Sem `index_body`: o `INDEX.md` não aparece na tela, e o front nunca o envia (o campo é
    opcional no `POST` e não existe em `apps/web`). Trazê-lo aqui seria carregar texto que
    ninguém lê — e a rota, que serializa só o contrato, o descartaria.
    """

    dossier_id: int
    slug: str
    name: str
    description: str
    sources: tuple[str, ...]
    #: `files` = veio de `crew_data/` pelo ingestor · `panel` = escrito no Estúdio.
    origin: str
    updated_at: object | None
    #: `None` = do acervo compartilhado. Hoje é sempre `None` (D-3), mas o desempate do
    #: `resolver` existe e este campo é o que deixaria de mentir no dia em que não for.
    tenant_id: str | None
    slices: tuple[SliceVisivel, ...]


def dossiers_visiveis(conn, schema: str, tenant_id: str | None) -> list[DossierVisivel]:
    """O acervo que este tenant enxerga: o dele mais o compartilhado, sem os arquivados.

    Molde de `experts_visiveis`: `DISTINCT ON (i.slug)` com o mesmo desempate de três
    níveis — primeiro o do tenant, depois a publicada corrente, depois a maior versão.

    Recortar AQUI, e não filtrar depois, é o que o docstring do módulo exige. Aqui o
    argumento é o mesmo com dois nomes: o arquivado que escapasse da consulta apareceria
    na tela como pasta viva, e alguém tentaria escrever nela — o que `gravar_dossier`
    recusaria com uma mensagem que a pessoa não teria como prever. O corte que não é feito
    na origem vira um erro que não faz sentido lá na ponta.

    ⚠ **Duas consultas, não um `JOIN` só.** Um dossiê tem N documentos: a junção
    devolveria a ficha da pasta repetida N vezes, e o `DISTINCT ON (i.slug)` — que é o que
    resolve o desempate de posse — deixaria passar UM documento por pasta. Os dois
    recortes não cabem no mesmo `DISTINCT`.
    """
    dossies = conn.execute(
        text(
            f"""
            SELECT DISTINCT ON (i.slug)
                   i.id, i.slug, i.tenant_id, i.created_by,
                   v.name, v.description, v.sources, v.published_at
              FROM {schema}.dossier i
              JOIN {schema}.dossier_version v ON v.dossier_id = i.id
             WHERE (i.tenant_id IS NULL OR i.tenant_id = :tenant)
               AND i.archived_at IS NULL
             ORDER BY i.slug,
                      (i.tenant_id IS NOT NULL) DESC,
                      (v.id = i.published_version_id) DESC,
                      v.version DESC
            """
        ),
        {"tenant": tenant_id},
    ).all()
    if not dossies:
        return []

    fatias = conn.execute(
        text(
            f"""
            SELECT DISTINCT ON (s.id)
                   s.id, s.dossier_id, s.filename,
                   v.slice, v.ordinal, v.sources,
                   COALESCE(octet_length(v.body), 0) AS size, v.published_at
              FROM {schema}.dossier_slice s
              JOIN {schema}.dossier_slice_version v ON v.dossier_slice_id = s.id
             WHERE s.dossier_id = ANY(:ids)
               AND s.archived_at IS NULL
             ORDER BY s.id,
                      (v.id = s.published_version_id) DESC,
                      v.version DESC
            """
        ),
        {"ids": [d.id for d in dossies]},
    ).all()

    por_dossie: dict[int, list[SliceVisivel]] = {}
    for f in fatias:
        por_dossie.setdefault(f.dossier_id, []).append(
            SliceVisivel(
                slice_id=f.id,
                filename=f.filename,
                slice=f.slice or "",
                ordinal=f.ordinal,
                sources=tuple(f.sources or ()),
                size=f.size,
                updated_at=f.published_at,
            )
        )
    # A ordenação é feita aqui, e não no SQL, porque o `DISTINCT ON (s.id)` obriga o
    # `ORDER BY` a começar por `s.id` — a versão que vale já consumiu o critério. O
    # `filename` desempata: `ordinal` é do servidor e único na prática, mas nada no banco
    # o garante, e duas fatias trocando de lugar entre dois carregamentos seria um bug
    # difícil de ver e fácil de evitar.
    for lista in por_dossie.values():
        lista.sort(key=lambda sl: (sl.ordinal, sl.filename))

    return [
        DossierVisivel(
            dossier_id=d.id,
            slug=d.slug,
            name=d.name or "",
            description=d.description or "",
            sources=tuple(d.sources or ()),
            origin="files" if d.created_by is None else "panel",
            updated_at=d.published_at,
            tenant_id=d.tenant_id,
            slices=tuple(por_dossie.get(d.id, ())),
        )
        for d in dossies
    ]


@dataclass(frozen=True)
class MethodVisivel:
    """Um método como a aba Métodos do Estúdio o vê: a versão vigente, sem `body` na lista."""

    slug: str
    name: str
    kind: str
    description: str | None
    sources: tuple[str, ...]
    modes: tuple[str, ...]
    visual_artifact_path: str | None
    version: int
    status: str
    updated_at: object
    published_at: object | None
    #: `octet_length(body)` — bytes, não caracteres. Ocupa o lugar do corpo na lista.
    size: int
    #: `None` = do acervo compartilhado.
    tenant_id: str | None
    #: Só na ficha (`method_visivel`); a lista não traz o corpo.
    body: str | None = None


def _metodos(conn, schema: str, tenant_id: str, slug: str | None) -> list[MethodVisivel]:
    """O acervo de métodos que este tenant enxerga: o dele mais o compartilhado, ativos.

    Molde de `dossiers_visiveis`, numa consulta só (método não tem filhas): `DISTINCT ON
    (i.slug)` com o mesmo desempate de três níveis — o do tenant, a publicada corrente, a
    maior versão. A criação pelo Estúdio já recusa o slug que colidiria com o
    compartilhado (`escrita.criar_metodo_do_tenant`), mas o desempate continua aqui: é a
    regra do módulo, e não depende de quem escreveu.

    ⚠ `archived_at` filtrado DIRETO, e não por `_ARQUIVAVEIS`: aquele conjunto ainda diz
    que `method` não tem a coluna, que existe desde `a7c3e9f1b2d4`. Mudá-lo muda o
    `resolver` de método para todo chamador, e isso é decisão à parte.
    """
    corpo = "v.body" if slug is not None else "NULL"
    filtro = "AND i.slug = :slug" if slug is not None else ""
    linhas = conn.execute(
        text(
            f"""
            SELECT DISTINCT ON (i.slug)
                   i.slug, i.tenant_id, v.name, v.kind, v.description, v.sources, v.modes,
                   v.version, v.status, v.created_at AS updated_at, v.published_at,
                   COALESCE(octet_length(v.body), 0) AS size, {corpo} AS body,
                   (SELECT va.path FROM {schema}.method_visual_artifact mva
                      JOIN {schema}.visual_artifact va ON va.id = mva.visual_artifact_id
                     WHERE mva.method_version_id = v.id
                     ORDER BY va.path LIMIT 1) AS visual_artifact_path
              FROM {schema}.method i
              JOIN {schema}.method_version v ON v.method_id = i.id
             WHERE (i.tenant_id IS NULL OR i.tenant_id = :tenant)
               AND i.archived_at IS NULL
               {filtro}
             ORDER BY i.slug,
                      (i.tenant_id IS NOT NULL) DESC,
                      (v.id = i.published_version_id) DESC,
                      v.version DESC
            """
        ),
        {"tenant": tenant_id, "slug": slug},
    ).mappings()
    return [
        MethodVisivel(**{**linha, "sources": tuple(linha["sources"] or ()),
                         "modes": tuple(linha["modes"] or ())})
        for linha in linhas
    ]


def methods_visiveis(conn, schema: str, tenant_id: str) -> list[MethodVisivel]:
    """A estante: todos os métodos visíveis a este tenant, sem `body`, em ordem de slug."""
    return _metodos(conn, schema, tenant_id, None)


def method_visivel(conn, schema: str, slug: str, tenant_id: str) -> MethodVisivel | None:
    """A ficha de um método visível a este tenant, COM `body`, ou `None`."""
    achados = _metodos(conn, schema, tenant_id, slug)
    return achados[0] if achados else None
