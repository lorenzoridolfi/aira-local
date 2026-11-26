"""artes de agente com nome genérico: regrava ai_crew.expert_version.avatar_url

Porte do f5d4134 da flint-squads (PFS-03, nota 22 do mock). As artes em
``apps/web/public/assets/experts-aira-squad/webp/`` deixaram de levar o id de um agente
(``analista-de-viabilidade-imobiliaria-avatar.webp``) e viraram um código pelo sexo da figura
(``m-003-avatar.webp``). A segunda metade da regra é **uma arte, um agente**: os agentes que
emprestavam a cara de outro ganharam arte própria (``h-031``…``h-033``, ``m-028``…``m-032``).

O banco guarda o caminho da arte, e a v4 lê o avatar da versão do agente
(``ai_crew.expert_version.avatar_url``, a única coluna ``avatar_url`` que a v4 lê). Sem esta
migration, todo agente com caminho antigo aparece com a imagem quebrada: o front só cai no
DiceBear quando o ``avatar_url`` vem vazio.

O ``upgrade``, nesta ordem (a mesma do patch da nota 22 para o motor antigo):

1. ``DONOS``: a arte de cada dono, pelo slug do agente (``ai_crew.expert.slug``), em todas as
   versões dele. Só onde o avatar está vazio ou aponta para o acervo
   (``/assets/experts-aira-squad/webp/avatars/``): uma URL de fora que o admin tenha gravado
   fica como está.
2. ``DE_PARA``: qualquer outra versão que ainda aponte para um arquivo antigo ganha o código
   novo.
3. ``REMOVIDOS``: o que ainda aponta para um rosto duplicado que saiu do disco fica sem arte.

``expert_version`` é tabela de versão, com o trigger de imutabilidade do INV-10
(``ai_crew.recusa_alterar_publicada``). O caminho da imagem não muda o conteúdo da versão
(a nota 22 recomenda preservar o histórico em vez de publicar versões novas), então os
triggers dessa função em ``expert_version`` são desligados SÓ durante os ``UPDATE`` desta
coluna e religados em seguida. Tudo corre na transação da migration: o
``ALTER TABLE … DISABLE TRIGGER`` é transacional e trava a tabela (ACCESS EXCLUSIVE) até o
commit, então nenhuma outra escrita passa com o trigger desligado, e uma falha no meio
devolve o trigger ligado. Trigger que já estava desligado continua desligado.

Banco sem a coluna ``avatar_url`` (ela vem de uma migration do app atual, MAP-5): nada a fazer.

``downgrade``: devolve os caminhos antigos pelo ``DE_PARA`` invertido, com o mesmo cuidado com
o trigger. Quem ganhou arte nova fica com ela (os arquivos antigos só existem num checkout
anterior), e o que foi zerado por ``REMOVIDOS`` continua vazio.

Revision ID: v4_0007_agent_art_generic_names
Revises: v4_0006_llm_call_prompt
Create Date: 2026-10-16
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.engine import Connection

revision: str = "v4_0007_agent_art_generic_names"
down_revision: str | None = "v4_0006_llm_call_prompt"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"
TABLE = "expert_version"
PASTA = "/assets/experts-aira-squad/webp/avatars"
IMMUTABILITY_FUNCTION = "recusa_alterar_publicada"

# Arquivo antigo (sem ``-avatar.webp``) → código novo.
DE_PARA: dict[str, str] = {
    "antropologo-especulativo": "h-001",
    "arquiteto-de-dados-e-plataforma-de-ia": "h-002",
    "arquiteto-de-dados-ia": "h-003",
    "catalisador-criativo": "h-004",
    "consumidor-desbancarizado": "h-005",
    "cooperado": "h-006",
    "coordenador-do-radar": "h-007",
    "diretor-financeiro": "h-008",
    "encarregado-de-compliance-e-riscos": "h-009",
    "especialista-de-ciberseguranca-e-resiliencia": "h-010",
    "especialista-de-credito-pj-e-garantias": "h-011",
    "especialista-de-estrategia-de-ia": "h-012",
    "especialista-de-excelencia-operacional": "h-013",
    "especialista-de-prevencao-a-fraudes": "h-014",
    "especialista-de-risco-climatico": "h-015",
    "especialista-de-setor-financeiro": "h-016",
    "especialista-de-threat-intelligence": "h-017",
    "especialista-de-viabilidade": "h-018",
    "especialista-de-wealth-e-investimentos": "h-019",
    "especialista-em-parcerias-e-ecossistema": "h-020",
    "especialista-em-subscricao-auto": "h-021",
    "expert-em-tecnologia": "h-022",
    "explorador-de-setores-analogos": "h-023",
    "facilitador": "h-024",
    "ficcionista-especulativo": "h-025",
    "historiador-de-longa-duracao": "h-026",
    "patrocinador-executivo-de-inovacao": "h-027",
    "regulador-do-bcb": "h-028",
    "sintetizador": "h-029",
    "validador-de-dados": "h-030",
    "analisador-de-padroes": "m-001",
    "analista-de-mercado": "m-002",
    "analista-de-viabilidade-imobiliaria": "m-003",
    "avaliador-critico": "m-004",
    "cientista-de-sistemas-complexos": "m-005",
    "coordenador-da-simulacao": "m-006",
    "design-thinker": "m-007",
    "encarregado-de-protecao-de-dados": "m-008",
    "especialista-de-automacao-inteligente": "m-009",
    "especialista-de-confiabilidade-e-validacao-cruzada": "m-010",
    "especialista-de-cooperativismo-financeiro": "m-011",
    "especialista-de-credito-inclusivo": "m-012",
    "especialista-de-financas-sustentaveis": "m-013",
    "especialista-de-gestao-de-mudanca": "m-014",
    "especialista-de-governanca-de-portfolio": "m-015",
    "especialista-de-governanca-e-etica-de-ia": "m-016",
    "especialista-de-personalizacao-em-escala": "m-017",
    "especialista-de-setor-telecom": "m-018",
    "especialista-em-regulacao-do-bcb": "m-019",
    "estrategista-de-negocio": "m-020",
    "gestora-de-risco-e-compliance": "m-021",
    "lider-de-operacoes-de-back-office": "m-022",
    "modelador-de-premissas": "m-023",
    "pesquisador-de-design": "m-024",
    "pesquisador-de-mercado-imobiliario": "m-025",
    "segurado": "m-026",
    "tesoureiro-de-pme": "m-027",
}

# Slug do agente dono → código da arte dele. Cita agentes que só existem em squads de
# cliente: o UPDATE por slug não faz nada onde eles não estão.
DONOS: dict[str, str] = {
    "antropologo-especulativo": "h-001",
    "arquiteto-de-dados-e-plataforma-de-ia": "h-002",
    "arquiteto-de-dados-ia": "h-003",
    "catalisador-criativo": "h-004",
    "consumidor-desbancarizado": "h-005",
    "cooperado": "h-006",
    "diretor-financeiro": "h-008",
    "encarregado-de-compliance-e-riscos": "h-009",
    "especialista-de-ciberseguranca-e-resiliencia": "h-010",
    "especialista-de-credito-pj-e-garantias": "h-011",
    "especialista-de-estrategia-de-ia": "h-012",
    "especialista-de-excelencia-operacional": "h-013",
    "especialista-de-prevencao-a-fraudes": "h-014",
    "especialista-de-risco-climatico": "h-015",
    "especialista-de-setor-financeiro": "h-016",
    "especialista-de-threat-intelligence": "h-017",
    "especialista-de-viabilidade": "h-018",
    "especialista-de-wealth-e-investimentos": "h-019",
    "especialista-em-parcerias-e-ecossistema": "h-020",
    "especialista-em-subscricao-auto": "h-021",
    "expert-em-tecnologia": "h-022",
    "facilitador": "h-024",
    "ficcionista-especulativo": "h-025",
    "historiador-de-longa-duracao": "h-026",
    "patrocinador-executivo-de-inovacao": "h-027",
    "regulador-do-bcb": "h-028",
    "analisador-de-padroes": "m-001",
    "analista-de-mercado": "m-002",
    "avaliador-critico": "m-004",
    "cientista-de-sistemas-complexos": "m-005",
    "design-thinker": "m-007",
    "encarregado-de-protecao-de-dados": "m-008",
    "especialista-de-automacao-inteligente": "m-009",
    "especialista-de-confiabilidade-e-validacao-cruzada": "m-010",
    "especialista-de-cooperativismo-financeiro": "m-011",
    "especialista-de-credito-inclusivo": "m-012",
    "especialista-de-financas-sustentaveis": "m-013",
    "especialista-de-gestao-de-mudanca": "m-014",
    "especialista-de-governanca-de-portfolio": "m-015",
    "especialista-de-governanca-e-etica-de-ia": "m-016",
    "especialista-de-personalizacao-em-escala": "m-017",
    "especialista-de-setor-telecom": "m-018",
    "especialista-em-regulacao-do-bcb": "m-019",
    "estrategista-de-negocio": "m-020",
    "gestora-de-risco-e-compliance": "m-021",
    "lider-de-operacoes-de-back-office": "m-022",
    "pesquisador-de-design": "m-024",
    "cliente-usuario": "m-026",
    "tesoureiro-de-pme": "m-027",
    # Artes novas (05/10), desenhadas para quem emprestava a cara de outro ou não tinha.
    "parceiro-comercial": "m-028",
    "regulador-compliance": "m-029",
    "analista-de-custos-e-roi": "h-031",
    "especialista-atuarial-e-de-seguros": "h-032",
    "especialista-em-integracao-bancaria": "h-033",
    "segurado": "m-030",
    "especialista-em-cobranca-bancaria": "m-031",
    "lider-de-operacoes": "m-032",
}

# Rostos duplicados que saíram do disco: quem ainda apontar para eles fica sem arte.
REMOVIDOS: tuple[str, ...] = (
    "analista-de-custos-e-roi",
    "especialista-atuarial-e-de-seguros",
    "cliente-usuario",
    "especialista-em-cobranca-bancaria",
    "especialista-em-integracao-bancaria",
)


def url(base: str) -> str:
    """O caminho do rosto de uma arte, como o front grava: ``<PASTA>/<base>-avatar.webp``."""
    return f"{PASTA}/{base}-avatar.webp"


_HAS_COLUMN = sa.text(
    "SELECT 1 FROM information_schema.columns "
    "WHERE table_schema = :schema AND table_name = :table AND column_name = 'avatar_url'"
)

# Os triggers de imutabilidade LIGADOS da tabela, achados pela função (não pelo nome).
_ENABLED_IMMUTABILITY_TRIGGERS = sa.text(
    "SELECT t.tgname FROM pg_trigger t "
    "JOIN pg_proc p ON p.oid = t.tgfoid "
    "JOIN pg_namespace n ON n.oid = p.pronamespace "
    "WHERE t.tgrelid = to_regclass(:qualified) AND NOT t.tgisinternal "
    "AND t.tgenabled <> 'D' AND n.nspname = :schema AND p.proname = :function "
    "ORDER BY t.tgname"
)

_SET_OWNER_ART = sa.text(
    f"UPDATE {SCHEMA}.{TABLE} v SET avatar_url = :novo "  # noqa: S608
    f"FROM {SCHEMA}.expert e "
    "WHERE v.expert_id = e.id AND e.slug = :dono "
    "AND (v.avatar_url IS NULL OR v.avatar_url LIKE :acervo) "
    "AND v.avatar_url IS DISTINCT FROM :novo"
)
_REPLACE_PATH = sa.text(
    f"UPDATE {SCHEMA}.{TABLE} SET avatar_url = :novo WHERE avatar_url = :antigo"  # noqa: S608
)
_CLEAR_REMOVED = sa.text(
    f"UPDATE {SCHEMA}.{TABLE} SET avatar_url = NULL "  # noqa: S608
    "WHERE avatar_url = ANY(:removidos)"
).bindparams(sa.bindparam("removidos", type_=sa.ARRAY(sa.Text())))


def _has_avatar_column(bind: Connection) -> bool:
    found = bind.execute(_HAS_COLUMN, {"schema": SCHEMA, "table": TABLE}).first()
    return found is not None


def _suspend_immutability(bind: Connection) -> list[str]:
    """Desliga os triggers de imutabilidade ligados e devolve os nomes, para religar."""
    names = list(
        bind.execute(
            _ENABLED_IMMUTABILITY_TRIGGERS,
            {
                "qualified": f"{SCHEMA}.{TABLE}",
                "schema": SCHEMA,
                "function": IMMUTABILITY_FUNCTION,
            },
        ).scalars()
    )
    for name in names:
        op.execute(f'ALTER TABLE {SCHEMA}.{TABLE} DISABLE TRIGGER "{name}"')
    return names


def _restore_immutability(names: list[str]) -> None:
    for name in names:
        op.execute(f'ALTER TABLE {SCHEMA}.{TABLE} ENABLE TRIGGER "{name}"')


def upgrade() -> None:
    bind = op.get_bind()
    if not _has_avatar_column(bind):
        return
    suspended = _suspend_immutability(bind)
    bind.execute(
        _SET_OWNER_ART,
        [
            {"dono": dono, "novo": url(codigo), "acervo": f"{PASTA}/%"}
            for dono, codigo in DONOS.items()
        ],
    )
    bind.execute(
        _REPLACE_PATH,
        [{"antigo": url(antigo), "novo": url(codigo)} for antigo, codigo in DE_PARA.items()],
    )
    bind.execute(_CLEAR_REMOVED, {"removidos": [url(r) for r in REMOVIDOS]})
    _restore_immutability(suspended)


def downgrade() -> None:
    bind = op.get_bind()
    if not _has_avatar_column(bind):
        return
    suspended = _suspend_immutability(bind)
    bind.execute(
        _REPLACE_PATH,
        [{"antigo": url(codigo), "novo": url(antigo)} for antigo, codigo in DE_PARA.items()],
    )
    _restore_immutability(suspended)
