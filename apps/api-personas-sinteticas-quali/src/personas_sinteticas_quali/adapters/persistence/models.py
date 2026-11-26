"""Modelos ORM — só este pacote conhece SQLAlchemy.

Espelham EXATAMENTE o schema `personas` do serviço original
(`api-personas-sinteticas-quali/models.py`): mesmos nomes de tabela/coluna,
índices, tipos, `ARRAY(Text)` e `server_default` — para o drop-in no mesmo banco.
NÃO alterar a DDL aqui: a estrutura é governada pelo histórico Alembic (T05).

[P3] Índice em toda coluna usada em WHERE/JOIN/ORDER BY (user_id/tenant_id/FKs).
"""

from datetime import datetime
from typing import Optional

import sqlalchemy as sa
from sqlalchemy import ARRAY, Integer, String, Text, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

MediumText = sa.Text()

# `user_id` referencia `public.users.id` (Prisma), que é `uuid`. A coluna é do tipo
# nativo uuid no banco; `as_uuid=False` mantém o valor como `str` no Python (domínio
# e mappers permanecem baseados em str). A FK cross-schema é criada só via Alembic.
UserId = Uuid(as_uuid=False)

# Tenant padrão de dev (bypass multi-tenant), alinhado ao gateway/auth.
# Valor constante gravado na coluna `tenant_id` das entidades de personas.
DEV_TENANT_ID = "00000000-0000-0000-0000-000000000000"


class ORMBase(DeclarativeBase):
    pass


class GrupoPersona(ORMBase):
    __tablename__ = "grupos_persona"
    __table_args__ = {"schema": "personas"}
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    label: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    tipo: Mapped[str] = mapped_column(String(10), nullable=False)
    tags: Mapped[Optional[list]] = mapped_column(ARRAY(sa.Text), nullable=True)
    attributes: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)
    participantes: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    briefing: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)
    user_id: Mapped[str] = mapped_column(UserId, nullable=False, index=True)
    tenant_id: Mapped[str] = mapped_column(
        String(36), nullable=False, server_default=DEV_TENANT_ID, index=True
    )
    criado_em: Mapped[str] = mapped_column(String(50), nullable=False)
    atualizado_em: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)

    # personas do grupo (grupos_persona 1—N personas); viewonly: escritas via repositório.
    personas = relationship(
        "Persona",
        primaryjoin="foreign(Persona.grupo_id) == GrupoPersona.id",
        viewonly=True,
    )


class Setting(ORMBase):
    __tablename__ = "settings"
    __table_args__ = {"schema": "personas"}
    key: Mapped[str] = mapped_column(String(255), primary_key=True)
    value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class Persona(ORMBase):
    __tablename__ = "personas"
    __table_args__ = {"schema": "personas"}
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    nome: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    criado_em: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    dados: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)
    grupo: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    grupo_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    prompt_simulacao: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)
    user_id: Mapped[Optional[str]] = mapped_column(UserId, nullable=True, index=True)
    tenant_id: Mapped[str] = mapped_column(
        String(36), nullable=False, server_default=DEV_TENANT_ID, index=True
    )

    # grupo da persona (personas N—1 grupos_persona). `grupo_rel` p/ não colidir com
    # a coluna texto `grupo`. viewonly: navegação apenas.
    grupo_rel = relationship(
        "GrupoPersona",
        primaryjoin="foreign(Persona.grupo_id) == GrupoPersona.id",
        viewonly=True,
    )
    respostas = relationship(
        "RespostaEntrevista",
        primaryjoin="foreign(RespostaEntrevista.persona_id) == Persona.id",
        viewonly=True,
    )
    status = relationship(
        "EntrevistaPersonaStatus",
        primaryjoin="foreign(EntrevistaPersonaStatus.persona_id) == Persona.id",
        viewonly=True,
    )


class Entrevista(ORMBase):
    __tablename__ = "entrevistas"
    __table_args__ = {"schema": "personas"}
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    nome: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    arquivo_path: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    criado_em: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    total_personas: Mapped[int] = mapped_column(Integer, default=0)
    processadas: Mapped[int] = mapped_column(Integer, default=0)
    roteiro: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)
    objetivo: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    user_id: Mapped[Optional[str]] = mapped_column(UserId, nullable=True, index=True)
    tenant_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    deletado_em: Mapped[Optional[str]] = mapped_column(String(50), nullable=True, index=True)
    # Mesma forma de `grupos_persona.tags`: a tela marca pesquisa e grupo do mesmo jeito.
    tags: Mapped[Optional[list]] = mapped_column(ARRAY(sa.Text), nullable=True)
    # Versão atual do questionário, `[{titulo_bloco, perguntas}]`: gravada desde o
    # rascunho e sobrescrita a cada geração ou edição.
    questionario: Mapped[Optional[list]] = mapped_column(JSONB, nullable=True)
    # Grupo do setup. O rascunho não tem respostas, de onde o grupo sai hoje.
    grupo_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    # Clique do setup que abriu esta pesquisa: as linhas dos grupos de um mesmo
    # clique dividem o lote, e o teto de pesquisas quali conta 1 por lote.
    lote_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    # O que a pesquisa é, além do objetivo (PC-03): chave do foco do setup (ou texto
    # livre), a introdução que a validação mostra ao entrevistado e o guia do roteiro.
    # Gravados desde o rascunho; a entrevista e as sínteses leem daqui.
    foco: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    introducao: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    guia: Mapped[Optional[dict]] = mapped_column(JSONB, nullable=True)

    # Filhos da entrevista (1—N). viewonly: escritas via repositórios/mappers.
    respostas = relationship(
        "RespostaEntrevista",
        primaryjoin="foreign(RespostaEntrevista.entrevista_id) == Entrevista.id",
        viewonly=True,
    )
    sinteses = relationship(
        "SinteseEntrevista",
        primaryjoin="foreign(SinteseEntrevista.entrevista_id) == Entrevista.id",
        viewonly=True,
    )
    sinteses_perguntas = relationship(
        "SintesePergunta",
        primaryjoin="foreign(SintesePergunta.entrevista_id) == Entrevista.id",
        viewonly=True,
    )
    sinteses_gerais = relationship(
        "SinteseGeralEntrevista",
        primaryjoin="foreign(SinteseGeralEntrevista.entrevista_id) == Entrevista.id",
        viewonly=True,
    )
    status_personas = relationship(
        "EntrevistaPersonaStatus",
        primaryjoin="foreign(EntrevistaPersonaStatus.entrevista_id) == Entrevista.id",
        viewonly=True,
    )


class RespostaEntrevista(ORMBase):
    __tablename__ = "respostas_entrevista"
    __table_args__ = {"schema": "personas"}
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    entrevista_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    persona_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    bloco: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    pergunta: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    resposta: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)
    criado_em: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)

    entrevista = relationship(
        "Entrevista",
        primaryjoin="foreign(RespostaEntrevista.entrevista_id) == Entrevista.id",
        viewonly=True,
    )
    persona = relationship(
        "Persona",
        primaryjoin="foreign(RespostaEntrevista.persona_id) == Persona.id",
        viewonly=True,
    )


class SinteseEntrevista(ORMBase):
    __tablename__ = "sinteses_entrevista"
    __table_args__ = {"schema": "personas"}
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    entrevista_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    bloco: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    sintese: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)
    citacoes: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)
    criado_em: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)

    entrevista = relationship(
        "Entrevista",
        primaryjoin="foreign(SinteseEntrevista.entrevista_id) == Entrevista.id",
        viewonly=True,
    )


class SintesePergunta(ORMBase):
    __tablename__ = "sinteses_perguntas"
    __table_args__ = {"schema": "personas"}
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    entrevista_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    bloco: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    pergunta: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    sintese: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)
    criado_em: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)

    entrevista = relationship(
        "Entrevista",
        primaryjoin="foreign(SintesePergunta.entrevista_id) == Entrevista.id",
        viewonly=True,
    )


class SinteseGeralEntrevista(ORMBase):
    __tablename__ = "sinteses_gerais_entrevista"
    __table_args__ = {"schema": "personas"}
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    entrevista_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    payload: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)
    criado_em: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)

    entrevista = relationship(
        "Entrevista",
        primaryjoin="foreign(SinteseGeralEntrevista.entrevista_id) == Entrevista.id",
        viewonly=True,
    )


class PreviewPersona(ORMBase):
    __tablename__ = "preview_personas"
    __table_args__ = {"schema": "personas"}
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    perfil: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)
    criado_em: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    instrucoes: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)
    grupo: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    user_id: Mapped[Optional[str]] = mapped_column(UserId, nullable=True, index=True)
    tenant_id: Mapped[str] = mapped_column(
        String(36), nullable=False, server_default=DEV_TENANT_ID, index=True
    )


class EntrevistaPersonaStatus(ORMBase):
    __tablename__ = "entrevista_persona_status"
    __table_args__ = {"schema": "personas"}
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    entrevista_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    persona_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    persona_nome: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    iniciado_em: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    concluido_em: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    erro: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    entrevista = relationship(
        "Entrevista",
        primaryjoin="foreign(EntrevistaPersonaStatus.entrevista_id) == Entrevista.id",
        viewonly=True,
    )
    persona = relationship(
        "Persona",
        primaryjoin="foreign(EntrevistaPersonaStatus.persona_id) == Persona.id",
        viewonly=True,
    )


class LlmCall(ORMBase):
    """Uma ida à rede da LLM (log do relatório de uso, PRL-01..06).

    Sem FK de propósito: o log sobrevive à exclusão do grupo/persona/pesquisa. DDL
    nas migrations `y5r6s7t8u9v0` e `z6s7t8u9v0w1` (`entrevista_id`, PRP-01).
    """

    __tablename__ = "llm_call"
    __table_args__ = (
        sa.CheckConstraint("status IN ('ok', 'error')", name="ck_llm_call_status"),
        sa.Index("ix_llm_call_grupo_created", "grupo_id", "created_at"),
        sa.Index("ix_llm_call_persona", "persona_id"),
        sa.Index("ix_llm_call_entrevista_created", "entrevista_id", "created_at"),
        sa.Index(
            "ix_llm_call_tenant_user_op_created",
            "tenant_id",
            "user_id",
            "operation",
            "created_at",
        ),
        {"schema": "personas"},
    )
    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(Text, nullable=False)
    correlation_id: Mapped[str] = mapped_column(Text, nullable=False)
    operation: Mapped[str] = mapped_column(Text, nullable=False)
    purpose: Mapped[str] = mapped_column(Text, nullable=False)
    model: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    input: Mapped[list] = mapped_column(JSONB, nullable=False)
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    request_meta: Mapped[dict] = mapped_column(
        JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")
    )
    output: Mapped[Optional[dict]] = mapped_column(JSONB, nullable=True)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    input_tokens: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    output_tokens: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    latency_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    user_id: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    user_name: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    grupo_id: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    persona_id: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # Pesquisa (entrevista) da chamada `quali_*` — relatório por pesquisa (PRP-01).
    entrevista_id: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")
    )
