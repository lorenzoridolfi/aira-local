"""Modelos ORM do schema `ai_crew` — corpus versionado.

⚠ Este módulo NÃO reusa o `ORMBase` de `models.py`: aquele `metadata` está preso a
`MetaData(schema=CREW_DB_SCHEMA)` e todas as tabelas dele nascem no schema `crew`. Uma
segunda `DeclarativeBase` é o que permite os dois catálogos coexistirem no mesmo banco —
e é o que o `alembic/env.py` mira como segunda metadata.

⚠ CONVENÇÃO DE CHAVE DIFERENTE DA DO `models.py`. Lá o bloco `crew_*` usa PK natural (o
`slug`). Aqui a identidade tem **PK substituta** `id` e o slug fica em `UNIQUE`: as
versões precisam de um alvo de FK que sobreviva a uma renomeação de slug, e o ponteiro
`published_version_id` precisa apontar linha, não texto.

O schema vem de `AI_CREW_DB_SCHEMA` (env, obrigatória — sem default), pelo mesmo motivo
do `CREW_DB_SCHEMA`: o secret é COMPARTILHADO entre os apps da plataforma, e criar
tabela no schema de outro serviço é silencioso e destrutivo. Lido direto do env (sem
`get_settings()`) porque o `alembic/env.py` importa este módulo e não pode disparar a
validação fail-loud da `DATABASE_URL` na coleta.
"""

from __future__ import annotations

import os
from datetime import datetime

from sqlalchemy import (
    ARRAY,
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Identity,
    Index,
    Integer,
    MetaData,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def _required_schema(environ: dict[str, str] | None = None) -> str:
    """O schema do `ai_crew`, ou `RuntimeError` nomeando o risco.

    Função (e não expressão solta) para que o teste prove a guarda sem precisar
    recarregar o módulo — recarregar arrastaria a metadata inteira junto.
    """
    env = os.environ if environ is None else environ
    schema = (env.get("AI_CREW_DB_SCHEMA") or "").strip()
    if not schema:
        raise RuntimeError(
            "AI_CREW_DB_SCHEMA não definida. Este pacote não assume um schema: ele "
            "compartilha o banco com o schema `crew` deste serviço e com o `ai_squad` "
            "do legado, e criar tabelas no schema errado é silencioso e destrutivo. "
            "Defina AI_CREW_DB_SCHEMA (ex.: ai_crew)."
        )
    return schema


SCHEMA = _required_schema()


class AiCrewBase(DeclarativeBase):
    # Metadata PRÓPRIA — ver o ⚠ do topo do módulo.
    metadata = MetaData(schema=SCHEMA)


class VersionMixin:
    """O cabeçalho comum às 6 tabelas `*_version`.

    `status` tem exatamente dois valores (D5). A versão publicada CORRENTE não é um
    terceiro status: é a apontada por `<identidade>.published_version_id`.

    `content_hash` é o mesmo que `corpus.parser.content_hash` calcula sobre o arquivo —
    é o que faz a reingestão de conteúdo idêntico não criar versão nova.
    """

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


ARQUETIPOS = "'expert', 'thinking-lens', 'stakeholder', 'evaluator', 'synthesizer'"
STATUS = "'draft', 'published'"
# `squad_phase.hitl` — o `PausaDaFase` do front, com o mesmo nome dos dois lados.
PAUSAS = "'nunca', 'manual', 'sempre'"


def _pk() -> Mapped[int]:
    return mapped_column(BigInteger, Identity(always=True), primary_key=True)


def _ck_status(tabela: str) -> CheckConstraint:
    return CheckConstraint(f"status IN ({STATUS})", name=f"ck_{tabela}_status")


def _ck_published_at(tabela: str) -> CheckConstraint:
    """`published_at` preenchido se, e só se, a versão está publicada."""
    return CheckConstraint(
        "(status = 'published') = (published_at IS NOT NULL)",
        name=f"ck_{tabela}_published_at",
    )


def _um_rascunho(tabela: str, coluna: str) -> Index:
    """INV-08 como índice parcial: no máximo UM rascunho por identidade."""
    return Index(
        f"uq_{tabela}_um_rascunho",
        coluna,
        unique=True,
        postgresql_where=text("status = 'draft'"),
    )


def _slug_por_tenant(tabela: str) -> tuple[Index, Index]:
    """O slug é único DENTRO do dono, não no banco inteiro.

    DOIS índices parciais, e não um `UNIQUE (tenant_id, slug)`: em Postgres `NULL` é
    distinto de `NULL` num UNIQUE comum, então a forma composta aceitaria **dois**
    registros compartilhados com o mesmo slug — perdendo exatamente a garantia que o
    antigo `uq_<ent>_slug` dava ao corpus. `UNIQUE NULLS NOT DISTINCT` resolveria em uma
    linha, mas exige PG 15+, e o RDS não foi verificado.

    Mesmo idioma de `_um_rascunho` acima: índice parcial no lugar de constraint quando a
    regra vale só para um recorte das linhas.

    Consequência desejada: um cliente pode criar `especialista-de-setor-financeiro`
    tendo a MJV um com o mesmo slug. É o que torna "personalizar um agente da MJV"
    possível sem renomear — quem desempata é `scoping.resolver`, e o do tenant vence.
    """
    return (
        Index(
            f"uq_{tabela}_slug_compartilhado",
            "slug",
            unique=True,
            postgresql_where=text("tenant_id IS NULL"),
        ),
        Index(
            f"uq_{tabela}_slug_do_tenant",
            "tenant_id",
            "slug",
            unique=True,
            postgresql_where=text("tenant_id IS NOT NULL"),
        ),
    )


def _ponteiro(identidade: str, versao: str, fk_col: str) -> ForeignKeyConstraint:
    """FK COMPOSTA do ponteiro da publicada corrente.

    Composta de propósito: `(published_version_id, id)` contra `(id, <ent>_id)` garante
    que a versão apontada é da PRÓPRIA identidade. Que ela esteja `published` é INV-09,
    no validador — `CHECK` não enxerga outra tabela.

    `use_alter=True` porque identidade e versão se referenciam mutuamente; sem ele o
    SQLAlchemy não consegue ordenar os `CREATE TABLE`.
    """
    return ForeignKeyConstraint(
        ["published_version_id", "id"],
        [f"{SCHEMA}.{versao}.id", f"{SCHEMA}.{versao}.{fk_col}"],
        ondelete="RESTRICT",
        use_alter=True,
        name=f"fk_{identidade}_published_version",
    )


class PosseMixin:
    """De quem é esta entidade. Vale para `squad`, `expert`, `method` e `dossier`.

    `tenant_id NULL` = **acervo compartilhado da MJV** — o corpus ingerido de
    `crew_data/`, que todo tenant enxerga. Preenchido = criado/personalizado por aquele
    cliente, e só ele vê. Toda linha que existia antes desta coluna é compartilhada, que
    é o que a migration preserva sem backfill.

    Mora na IDENTIDADE e não na versão porque posse não muda entre versões — o mesmo
    argumento que põe `category` na identidade de `visual_artifact`.

    `Text` e SEM FK, ao contrário do resto deste módulo (que usa FK real): é o precedente
    de `crew.sessions.tenant_id` (`models.py`, bloco de sessões), cujo comentário explica
    o motivo — `public.users` e `mjv_customer_assignments` são de OUTRO serviço, não há
    a que apontar. É também o tipo que `tenant.get_resolved_tenant_id` devolve, então o
    caminho de escrita não tem cast.

    ⚠ `created_by` é rastro de autoria (o `sub` do token, que é `public.users.id`), NÃO
    é controle de acesso: quem pode ver é decidido por `tenant_id`. Um segundo autor do
    mesmo cliente enxerga e edita o que o primeiro criou.
    """

    tenant_id: Mapped[str | None] = mapped_column(Text, index=True)
    created_by: Mapped[str | None] = mapped_column(Text)


class ArquivavelMixin:
    """Saída do acervo sem apagar. Vale para `squad`, `expert`, `method` e `dossier`.

    O `DELETE` da v3 (`.specs/features/squad-v3-crud-ai-crew`, D-2) **arquiva**. É a única
    forma que este schema admite: as arestas apontam para as identidades com
    `ondelete="RESTRICT"` e o trigger de INV-10 recusa `DELETE` em versão publicada. O
    arquivado some das listas e do universo de escolha (`scoping`), e as versões e arestas
    dele ficam onde estão.

    ⚠ Os índices de slug NÃO enxergam `archived_at`: o slug de um arquivado continua
    RESERVADO. Reaproveitá-lo faria duas identidades distintas responderem pelo mesmo nome
    no histórico. A saída é restaurar.
    """

    #: Quando deixou o acervo. `NULL` = ativo — o estado de toda linha já ingerida.
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    #: O `sub` de quem arquivou. Rastro, como `created_by`; não é controle de acesso.
    archived_by: Mapped[str | None] = mapped_column(Text)


def _ativo(tabela: str) -> Index:
    """Índice parcial dos ativos: toda listagem filtra `archived_at IS NULL`."""
    return Index(f"ix_{tabela}_ativo", "slug", postgresql_where=text("archived_at IS NULL"))


# ═══════════════════════ IDENTIDADES ═══════════════════════


class Expert(AiCrewBase, PosseMixin, ArquivavelMixin):
    __tablename__ = "expert"

    id: Mapped[int] = _pk()
    slug: Mapped[str] = mapped_column(Text, nullable=False)
    published_version_id: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    #: Quando deixou o acervo. `NULL` = ativo — é o estado de toda linha já ingerida.
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    #: O `sub` de quem arquivou. Rastro, como `created_by`; não é controle de acesso.
    archived_by: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        *_slug_por_tenant("expert"),
        _ativo("expert"),
        _ponteiro("expert", "expert_version", "expert_id"),
        # Índice parcial, mesmo idioma de `_um_rascunho`: toda listagem do acervo filtra
        # por `archived_at IS NULL`, e o arquivado é a minoria.
        Index(
            "ix_expert_ativo",
            "slug",
            postgresql_where=text("archived_at IS NULL"),
        ),
    )


class Method(AiCrewBase, PosseMixin, ArquivavelMixin):
    __tablename__ = "method"

    id: Mapped[int] = _pk()
    slug: Mapped[str] = mapped_column(Text, nullable=False)
    published_version_id: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        *_slug_por_tenant("method"),
        _ativo("method"),
        _ponteiro("method", "method_version", "method_id"),
    )


class Dossier(AiCrewBase, PosseMixin, ArquivavelMixin):
    __tablename__ = "dossier"

    id: Mapped[int] = _pk()
    slug: Mapped[str] = mapped_column(Text, nullable=False)
    published_version_id: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    #: Quando deixou o acervo. `NULL` = ativo — é o estado de toda linha já ingerida.
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    #: O `sub` de quem arquivou. Rastro, como `created_by`; não é controle de acesso.
    archived_by: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        *_slug_por_tenant("dossier"),
        _ativo("dossier"),
        _ponteiro("dossier", "dossier_version", "dossier_id"),
        Index(
            "ix_dossier_ativo",
            "slug",
            postgresql_where=text("archived_at IS NULL"),
        ),
    )


class DossierSlice(AiCrewBase):
    """A fatia mora numa pasta: `dossier_id` é composição, não associação.

    Arquivável por si (ver `Dossier`): `expert_dossier_slice.dossier_slice_id` aponta
    para esta identidade com `ondelete="RESTRICT"`.

    ⚠ Sem `PosseMixin`, e não é esquecimento: a posse é herdada do dossiê pai — é a mesma
    razão pela qual `scoping.ENTIDADES` não lista `dossier_slice`.
    """

    __tablename__ = "dossier_slice"

    id: Mapped[int] = _pk()
    dossier_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.dossier.id", ondelete="CASCADE"), nullable=False
    )
    filename: Mapped[str] = mapped_column(Text, nullable=False)
    published_version_id: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    #: Quando deixou o acervo. `NULL` = ativa.
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    #: O `sub` de quem arquivou.
    archived_by: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        # ⚠ Continua enxergando a arquivada: o `filename` de uma slice arquivada segue
        # ocupado dentro do dossiê dela, e é o que faz `mover_slice` recusar com 409 em
        # vez de colidir na gravação.
        UniqueConstraint("dossier_id", "filename", name="uq_dossier_slice_arquivo"),
        _ponteiro("dossier_slice", "dossier_slice_version", "dossier_slice_id"),
        Index("ix_dossier_slice_dossier", "dossier_id"),
        # A slice é sempre listada DENTRO de um dossiê, nunca por `filename` solto — daí
        # a coluna de recorte primeiro, na mesma ordem de `uq_dossier_slice_arquivo`.
        Index(
            "ix_dossier_slice_ativa",
            "dossier_id",
            "filename",
            postgresql_where=text("archived_at IS NULL"),
        ),
    )


class VisualArtifact(AiCrewBase):
    """Identidade é o `path`, não o `filename`.

    É EXATAMENTE a string que `visual-artifact:` e `readout-template:` guardam, então a
    referência casa sem transformação — mesma decisão de `crew_visual_artifacts`.

    `category` fica na IDENTIDADE (e não na versão) porque é o que o artefato *é*, e não
    muda entre versões: um readout de receita nunca vira visual de método. Deixá-la aqui
    permite que INV-02/03/04 confiram o tipo sem passar pela versão publicada.
    """

    __tablename__ = "visual_artifact"

    id: Mapped[int] = _pk()
    path: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(Text, nullable=False)
    published_version_id: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("path", name="uq_visual_artifact_path"),
        CheckConstraint(
            "category IN ('method', 'readout', 'partial')",
            name="ck_visual_artifact_category",
        ),
        _ponteiro("visual_artifact", "visual_artifact_version", "visual_artifact_id"),
    )


class Squad(AiCrewBase, PosseMixin, ArquivavelMixin):
    __tablename__ = "squad"

    id: Mapped[int] = _pk()
    slug: Mapped[str] = mapped_column(Text, nullable=False)
    published_version_id: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        *_slug_por_tenant("squad"),
        _ativo("squad"),
        _ponteiro("squad", "squad_version", "squad_id"),
    )


# ═══════════════════════ VERSÕES ═══════════════════════


class ExpertVersion(AiCrewBase, VersionMixin):
    __tablename__ = "expert_version"

    expert_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.expert.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    archetype: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    # ⚠ SENSÍVEL: identificador de modelo de LLM. Nunca serializar para o cliente.
    model: Mapped[str | None] = mapped_column(Text)
    # `server_default` e não `default=`: o segundo é aplicado pelo ORM, e o ingestor
    # escreve por Core/SQL — a coluna NOT NULL estouraria em todo INSERT que não viesse
    # de uma instância mapeada.
    uses_methods: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    uses_dossiers: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    uses_datasets: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    default_knowledge: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, server_default="{}"
    )
    # ⚠ SENSÍVEL: o corpo do markdown vira o system prompt do spawn.
    persona: Mapped[str | None] = mapped_column(Text)
    tensions: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, server_default="{}")
    # ── Crachá, desde `b4d7f2e6c318` ──────────────────────────────────────────
    # Os três campos que a tela do Estúdio mostra e edita. Vinham da vitrine
    # `crew.experts`, que é derivada e não tem posse nem versionamento — quer dizer, a tela
    # editava campos que ninguém gravava. Agora são autorados aqui (D-1 da spec
    # `studio-agentes-sem-mock`).
    avatar_url: Mapped[str | None] = mapped_column(Text)
    #: `group_label`, não `group`: `GROUP` é reservada, e o `ai_crew` monta SQL por
    #: f-string a partir de `leitura.CAMPOS`. O contrato HTTP expõe `group` — o alias mora
    #: em `v3/schemas.py` (TD-1 do design).
    group_label: Mapped[str | None] = mapped_column(Text)
    #: `server_default` pelo mesmo motivo de `tensions` e `default_knowledge`: o ingestor
    #: escreve por Core/SQL, e um default de ORM não alcançaria os INSERTs dele.
    traits: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, server_default="{}")
    # ANULÁVEL desde `a7c3e9f1b2d4`: a versão gravada pela v3 não vem de arquivo.
    source_path: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        UniqueConstraint("expert_id", "version", name="uq_expert_version_seq"),
        UniqueConstraint("id", "expert_id", name="uq_expert_version_identidade"),
        _ck_status("expert_version"),
        _ck_published_at("expert_version"),
        CheckConstraint(f"archetype IN ({ARQUETIPOS})", name="ck_expert_version_archetype"),
        _um_rascunho("expert_version", "expert_id"),
    )


class MethodVersion(AiCrewBase, VersionMixin):
    __tablename__ = "method_version"

    method_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.method.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    kind: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    sources: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, server_default="{}")
    modes: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, server_default="{}")
    body: Mapped[str | None] = mapped_column(Text)
    # ANULÁVEL desde `a7c3e9f1b2d4`: a versão gravada pela v3 não vem de arquivo.
    source_path: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        UniqueConstraint("method_id", "version", name="uq_method_version_seq"),
        UniqueConstraint("id", "method_id", name="uq_method_version_identidade"),
        _ck_status("method_version"),
        _ck_published_at("method_version"),
        CheckConstraint(
            "kind IN ('technique', 'framework', 'rubric')", name="ck_method_version_kind"
        ),
        _um_rascunho("method_version", "method_id"),
    )


class DossierVersion(AiCrewBase, VersionMixin):
    __tablename__ = "dossier_version"

    dossier_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.dossier.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    sources: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, server_default="{}")
    index_body: Mapped[str | None] = mapped_column(Text)
    #: Anulável desde `f2b8c5a91d47`: o dossiê criado no Estúdio não tem arquivo em
    #: `crew_data/`, então não há caminho para guardar. Mesmo motivo — e mesma forma — de
    #: `SquadVersion.source_path`, anulável desde `c9f2a7d31b04`.
    source_path: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        UniqueConstraint("dossier_id", "version", name="uq_dossier_version_seq"),
        UniqueConstraint("id", "dossier_id", name="uq_dossier_version_identidade"),
        _ck_status("dossier_version"),
        _ck_published_at("dossier_version"),
        _um_rascunho("dossier_version", "dossier_id"),
    )


class DossierSliceVersion(AiCrewBase, VersionMixin):
    __tablename__ = "dossier_slice_version"

    dossier_slice_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.dossier_slice.id", ondelete="CASCADE"), nullable=False
    )
    slice: Mapped[str] = mapped_column(Text, nullable=False)
    sources: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, server_default="{}")
    body: Mapped[str | None] = mapped_column(Text)
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)

    __table_args__ = (
        UniqueConstraint("dossier_slice_id", "version", name="uq_dossier_slice_version_seq"),
        UniqueConstraint("id", "dossier_slice_id", name="uq_dossier_slice_version_identidade"),
        _ck_status("dossier_slice_version"),
        _ck_published_at("dossier_slice_version"),
        _um_rascunho("dossier_slice_version", "dossier_slice_id"),
    )


class VisualArtifactVersion(AiCrewBase, VersionMixin):
    __tablename__ = "visual_artifact_version"

    visual_artifact_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.visual_artifact.id", ondelete="CASCADE"), nullable=False
    )
    filename: Mapped[str] = mapped_column(Text, nullable=False)
    html: Mapped[str] = mapped_column(Text, nullable=False)
    # Contrato JSON do readout — só os 7 `readout-*.context.json` têm.
    context_schema: Mapped[str | None] = mapped_column(Text)
    source_path: Mapped[str] = mapped_column(Text, nullable=False)

    __table_args__ = (
        UniqueConstraint("visual_artifact_id", "version", name="uq_visual_artifact_version_seq"),
        UniqueConstraint(
            "id", "visual_artifact_id", name="uq_visual_artifact_version_identidade"
        ),
        _ck_status("visual_artifact_version"),
        _ck_published_at("visual_artifact_version"),
        _um_rascunho("visual_artifact_version", "visual_artifact_id"),
    )


class SquadVersion(AiCrewBase, VersionMixin):
    """O squad com a receita absorvida (D2).

    `recipe_origin` NÃO é chave estrangeira: depois da absorção a receita não existe como
    entidade. É rastreio — `crisis-committee` alimenta 4 squads, e comparar as cópias é o
    único sinal de divergência que sobra.

    `origin` é PROCEDÊNCIA, não estado de publicação. O estado é o `status` do mixin.
    """

    __tablename__ = "squad_version"

    squad_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.squad.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    language: Mapped[str] = mapped_column(Text, nullable=False, server_default="pt-BR")
    origin: Mapped[str] = mapped_column(Text, nullable=False)
    orchestrator_title: Mapped[str | None] = mapped_column(Text)
    context: Mapped[str | None] = mapped_column(Text)
    posture: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, server_default="{}")
    backbone: Mapped[str | None] = mapped_column(Text)
    recipe_origin: Mapped[str | None] = mapped_column(Text)
    quality_gate_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )
    quality_gate_judge_model: Mapped[str | None] = mapped_column(Text)
    # `synthesizer:` do topo do manifesto: aponta um AGENTE fora de `members:`, como
    # fallback do runner. Não é membro, por isso não vira `squad_expert`.
    synthesizer_fallback_expert_id: Mapped[int | None] = mapped_column(
        ForeignKey(f"{SCHEMA}.expert.id", ondelete="RESTRICT")
    )
    # ── A cadeia de objetivo (PRD §4.1) ──────────────────────────────────────
    # objetivo maior → decisão que a sessão apoia → o que precisa ser verdade ao final.
    #
    # `objective_decision` é A RESPOSTA DA PRIMEIRA PERGUNTA do fluxo de criação ("qual
    # decisão esta squad ajuda a tomar?"), que a §6.5 chama de o norte. Até 23/09/2026
    # ela não tinha coluna: o autor a digitava no diálogo, ela virava o elo `decision` do
    # rascunho em memória, e morria no F5 junto com o resto.
    #
    # Quatro colunas planas, e não um JSONB: o resto desta tabela é plano, e elo de
    # objetivo é predicado de busca ("que squads decidem sobre precificação?"), não
    # documento opaco.
    #
    # ⚠ NÃO saem no YAML nem chegam ao motor: `corpus.entities` recusa chave desconhecida
    # (`extra="forbid"`) e a forma dos elos é decisão da N2. São estado de AUTORIA.
    objective_goal: Mapped[str | None] = mapped_column(Text)
    objective_decision: Mapped[str | None] = mapped_column(Text)
    objective_truth: Mapped[str | None] = mapped_column(Text)
    # Contexto ESTRATÉGICO (N2.7): aonde a sessão quer chegar. Distinto de `context`, que
    # é o contexto de domínio — só o orquestrador recebe este no motor.
    context_strategic: Mapped[str | None] = mapped_column(Text)
    # ANULÁVEL desde 23/09/2026: squad escrito pelo painel (`origin='panel'`) não vem de
    # arquivo nenhum. Para os ingeridos continua sendo o caminho em `crew_data/`.
    source_path: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        UniqueConstraint("squad_id", "version", name="uq_squad_version_seq"),
        UniqueConstraint("id", "squad_id", name="uq_squad_version_identidade"),
        _ck_status("squad_version"),
        _ck_published_at("squad_version"),
        CheckConstraint(
            # `panel` (23/09/2026) é o squad ESCRITO pelo Estúdio, que não veio de gaveta
            # nenhuma do `crew_data/`. Continua sendo procedência, não estado: um squad
            # do painel nasce `status='draft'` como qualquer outro, e é o `status` que
            # diz se está publicado.
            "origin IN ('squads', 'squads-inprogress', 'recipe-template', 'panel')",
            name="ck_squad_version_origin",
        ),
        _um_rascunho("squad_version", "squad_id"),
    )


# ═══════════════════════ FILHAS DE squad_version ═══════════════════════


class SquadRole(AiCrewBase):
    """`roles[]` da receita absorvida — o elenco de papéis daquela VERSÃO do squad."""

    __tablename__ = "squad_role"

    squad_version_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.squad_version.id", ondelete="CASCADE"), primary_key=True
    )
    role_id: Mapped[str] = mapped_column(Text, primary_key=True)
    archetype: Mapped[str | None] = mapped_column(Text)
    hint: Mapped[str | None] = mapped_column(Text)
    # Cardinalidade declarada por 3 dos 34 papéis ('panelist ×3-4'). NULL ≠ 0.
    min_count: Mapped[int | None] = mapped_column(Integer)
    max_count: Mapped[int | None] = mapped_column(Integer)
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)

    __table_args__ = (
        CheckConstraint(
            f"archetype IS NULL OR archetype IN ({ARQUETIPOS})", name="ck_squad_role_archetype"
        ),
        # Alvo da FK composta de `squad_expert` (INV-05).
        UniqueConstraint("squad_version_id", "role_id", name="uq_squad_role_papel"),
    )


class SquadPhase(AiCrewBase):
    """`phases[]` da receita absorvida.

    `phase_id` é TEXT e não INT: `engine/loader.py` estringifica (`str(p["id"])`) e o
    `RecipePhaseDoc` já o guarda como `str`. Ver DESVIO-01 da tasks.

    `primitive` é vocabulário PRÓPRIO da receita (8 valores), NÃO uma referência a
    método — só `frame-challenge` colide de nome, e a colisão é de nome, não de
    identidade. Por isso não há FK aqui.
    """

    __tablename__ = "squad_phase"

    squad_version_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.squad_version.id", ondelete="CASCADE"), primary_key=True
    )
    phase_id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str | None] = mapped_column(Text)
    primitive: Mapped[str | None] = mapped_column(Text)
    participants: Mapped[list[str]] = mapped_column(
        ARRAY(Text), nullable=False, server_default="{}"
    )
    tasks: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default="{}")
    rounds: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, server_default="{}")
    # 1 fase do corpus usa (`ideation-workshop`, id=2) e o motor descarta em silêncio.
    slots: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default="{}")
    artifact: Mapped[str | None] = mapped_column(Text)
    variant: Mapped[str | None] = mapped_column(Text)
    gate: Mapped[str | None] = mapped_column(Text)
    # A fase pausa para o usuário? TEXTO desde `e2b7d4c1a9f3` (28/09/2026): `nunca`,
    # `manual` (só com a sessão em Manual) ou `sempre` (mesmo em Auto). Era booleano, e o
    # booleano perdia o terceiro valor — o `true` legado virou `manual`.
    hitl: Mapped[str] = mapped_column(Text, nullable=False, server_default="nunca")
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)
    # ── Os campos do painel da fase (spec `studio-salvar-fases-v3`) ─────────────────
    # A tarefa DA FASE (N2.1). `tasks` acima é a nuance por assento.
    task: Mapped[str | None] = mapped_column(Text)
    # Teto de palavras. NULL = "calculado pela primitiva" (`runner._phase_word_cap`).
    budget: Mapped[int | None] = mapped_column(Integer)
    # A chave de onde "quem escreve" sai; e `writer`, o resultado como o painel o mostra
    # (slug do agente ou `orchestrator`) — redundante de propósito, para quem lê a tabela.
    consolidate: Mapped[str | None] = mapped_column(Text)
    writer: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        CheckConstraint(f"hitl IN ({PAUSAS})", name="ck_squad_phase_hitl"),
        CheckConstraint("budget IS NULL OR budget >= 0", name="ck_squad_phase_budget"),
    )


# ═══════════════════════ ASSOCIAÇÕES (7, todas N×N) ═══════════════════════
#
# Regra de D5: a FK do lado que DECLARA a aresta aponta a VERSÃO; a do lado referenciado
# aponta a IDENTIDADE. Em `crew_data` toda aresta tem um declarante único — o card do
# agente declara métodos e dossiês, o card do método declara o visual, o manifesto
# declara membros, rubrica e readout.


class SquadExpert(AiCrewBase):
    """Membro do squad: o binding papel→agente.

    A chave é `(squad_version, expert)` e NÃO `(squad_version, role)`: o mesmo papel se
    repete (`crisis-committee` declara 1 papel, `panelist`, e seus squads bindam de 3 a 6
    membros nele). Nenhum agente aparece duas vezes no mesmo manifesto — verificado nos 7.
    """

    __tablename__ = "squad_expert"

    squad_version_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.squad_version.id", ondelete="CASCADE"), primary_key=True
    )
    expert_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.expert.id", ondelete="RESTRICT"), primary_key=True
    )
    role_id: Mapped[str] = mapped_column(Text, nullable=False)
    # Dossiê que ancora a lente deste membro. NULL em 29 das 31 arestas.
    dossier_id: Mapped[int | None] = mapped_column(
        ForeignKey(f"{SCHEMA}.dossier.id", ondelete="RESTRICT")
    )
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)

    __table_args__ = (
        # INV-05 como CONSTRAINT: o papel do membro existe no elenco daquela versão.
        ForeignKeyConstraint(
            ["squad_version_id", "role_id"],
            [f"{SCHEMA}.squad_role.squad_version_id", f"{SCHEMA}.squad_role.role_id"],
            ondelete="RESTRICT",
            name="fk_squad_expert_papel",
        ),
        Index("ix_squad_expert_expert", "expert_id"),
        Index("ix_squad_expert_papel", "squad_version_id", "role_id"),
    )


class ExpertMethod(AiCrewBase):
    """`## Seus instrumentos` do card do agente."""

    __tablename__ = "expert_method"

    expert_version_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.expert_version.id", ondelete="CASCADE"), primary_key=True
    )
    method_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.method.id", ondelete="RESTRICT"), primary_key=True
    )
    purpose: Mapped[str | None] = mapped_column(Text)
    # Coluna "Modos" do card — pode divergir do `modes` canônico do método.
    modes: Mapped[list[str]] = mapped_column(ARRAY(Text), nullable=False, server_default="{}")
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)

    __table_args__ = (Index("ix_expert_method_method", "method_id"),)


class ExpertDossier(AiCrewBase):
    """Aresta no nível do GRUPO, derivada da coluna `Dossiê` do card.

    Existe além da aresta de slice porque o manifesto binda `dossier:` no nível de grupo
    (`squad_expert.dossier_id`), e a de slice não responde por essa ligação.
    """

    __tablename__ = "expert_dossier"

    expert_version_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.expert_version.id", ondelete="CASCADE"), primary_key=True
    )
    dossier_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.dossier.id", ondelete="RESTRICT"), primary_key=True
    )

    __table_args__ = (Index("ix_expert_dossier_dossier", "dossier_id"),)


class ExpertDossierSlice(AiCrewBase):
    """`## Seus dossiês` do card, no nível do ARQUIVO.

    ⚠ `purpose` é desnormalizado da LINHA da tabela para cada arquivo que ela lista: são
    45 linhas produzindo 53 arestas. Hoje nenhum arquivo aparece em duas linhas do mesmo
    agente; se aparecer, esta PK colide — e o ingestor falha alto em vez de sobrescrever.
    """

    __tablename__ = "expert_dossier_slice"

    expert_version_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.expert_version.id", ondelete="CASCADE"), primary_key=True
    )
    dossier_slice_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.dossier_slice.id", ondelete="RESTRICT"), primary_key=True
    )
    purpose: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (Index("ix_expert_dossier_slice_slice", "dossier_slice_id"),)


class MethodVisualArtifact(AiCrewBase):
    """`visual-artifact:` do card do método.

    N×N por decisão de modelagem; 1:0..1 no corpus (31 métodos com visual, 12 sem). As
    invariantes INV-01/02/03 é que cobram a estreiteza real — o schema não.
    """

    __tablename__ = "method_visual_artifact"

    method_version_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.method_version.id", ondelete="CASCADE"), primary_key=True
    )
    visual_artifact_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.visual_artifact.id", ondelete="RESTRICT"), primary_key=True
    )

    __table_args__ = (Index("ix_method_visual_artifact_artefato", "visual_artifact_id"),)


class SquadMethod(AiCrewBase):
    """`quality_gate.rubric` do manifesto — aponta um método de `kind='rubric'`."""

    __tablename__ = "squad_method"

    squad_version_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.squad_version.id", ondelete="CASCADE"), primary_key=True
    )
    method_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.method.id", ondelete="RESTRICT"), primary_key=True
    )
    link_kind: Mapped[str] = mapped_column(
        Text, nullable=False, server_default="quality_gate_rubric"
    )

    __table_args__ = (
        CheckConstraint(
            "link_kind IN ('quality_gate_rubric')", name="ck_squad_method_link_kind"
        ),
        Index("ix_squad_method_method", "method_id"),
    )


class SquadVisualArtifact(AiCrewBase):
    """`readout-template:` da receita absorvida."""

    __tablename__ = "squad_visual_artifact"

    squad_version_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.squad_version.id", ondelete="CASCADE"), primary_key=True
    )
    visual_artifact_id: Mapped[int] = mapped_column(
        ForeignKey(f"{SCHEMA}.visual_artifact.id", ondelete="RESTRICT"), primary_key=True
    )
    link_kind: Mapped[str] = mapped_column(Text, nullable=False, server_default="readout_template")

    __table_args__ = (
        CheckConstraint(
            "link_kind IN ('readout_template')", name="ck_squad_visual_artifact_link_kind"
        ),
        Index("ix_squad_visual_artifact_artefato", "visual_artifact_id"),
    )
