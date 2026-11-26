"""Persona e preview nascem no tenant REAL do usuário (PG real).

Regressão do defeito que a feature `personas-identidade-via-jwt` deixou aberto:
as rotas resolviam o tenant do request, mas nenhum caminho de escrita o repassava,
e o `or DEV_TENANT_ID` do mapper preenchia o vazio — 100% do acervo foi parar no
tenant constante de dev sem que nenhuma tela acusasse (persona e preview são
lidas por `user_id`, nunca por tenant).

Os três tenants deste módulo são DISTINTOS de propósito:

- `TENANT_REQUEST` — o que o caminho de escrita informa (o do request);
- `TENANT_DONO`    — o que está em `public.users` para o dono;
- `DEV_TENANT_ID`  — o balde errado, que nenhum caso pode produzir.

Fossem iguais, um teste passaria verde com a precedência trocada.
"""

import json

import pytest
from sqlalchemy import text

from personas_sinteticas_quali.adapters.persistence.models import (
    DEV_TENANT_ID,
    Persona as PersonaORM,
    PreviewPersona as PreviewORM,
)
from personas_sinteticas_quali.adapters.persistence.repositories import (
    SQLAlchemyPersonaRepository,
    SQLAlchemyPreviewRepository,
)
from personas_sinteticas_quali.domain import Persona, TenantNaoResolvido

pytestmark = pytest.mark.pg

TENANT_REQUEST = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
TENANT_DONO = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
# Ausente de public.users de propósito: o conftest semeia só os donos das
# fixtures, e o cenário "dono desconhecido" precisa de um id fora dessa lista.
USER_SEM_DONO = "cccccccc-cccc-cccc-cccc-cccccccccccc"


async def _seed_dono(sessionmaker_, user_id: str, tenant_id: str | None) -> None:
    async with sessionmaker_() as s:
        await s.execute(
            text(
                "INSERT INTO public.users (id, email, tenant_id) "
                "VALUES (CAST(:id AS uuid), :email, :tenant) "
                # O conftest já semeia os donos das fixtures; aqui o tenant é
                # reescrito para o valor que CADA teste quer exercitar.
                "ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id"
            ),
            {"id": user_id, "email": f"{user_id}@exemplo.test", "tenant": tenant_id},
        )
        await s.commit()


def _persona(user_id: str, tenant_id: str | None, persona_id: str = "p1") -> Persona:
    return Persona(
        id=persona_id,
        nome="Ana",
        criado_em="2026-09-01T00:00:00",
        dados={"demografia": {"idade": 30}},
        user_id=user_id,
        tenant_id=tenant_id,
    )


async def _tenant_gravado(sessionmaker_, persona_id: str) -> str:
    async with sessionmaker_() as s:
        row = (
            await s.execute(
                text("SELECT tenant_id FROM personas.personas WHERE id = :id"),
                {"id": persona_id},
            )
        ).first()
    assert row is not None, "persona não foi gravada"
    return row[0]


# --- Persona ------------------------------------------------------------------

async def test_persona_grava_o_tenant_do_request(sessionmaker_, user_id):
    """O tenant informado pelo caminho de escrita vence o do dono."""
    await _seed_dono(sessionmaker_, user_id, TENANT_DONO)

    async with sessionmaker_() as s:
        await SQLAlchemyPersonaRepository(s).inserir(
            _persona(user_id, TENANT_REQUEST)
        )
        await s.commit()

    gravado = await _tenant_gravado(sessionmaker_, "p1")
    assert gravado == TENANT_REQUEST
    assert gravado != DEV_TENANT_ID


async def test_persona_sem_tenant_resolve_pelo_dono(sessionmaker_, user_id):
    """Caminho sem request (callback da lambda): o tenant sai de public.users."""
    await _seed_dono(sessionmaker_, user_id, TENANT_DONO)

    async with sessionmaker_() as s:
        await SQLAlchemyPersonaRepository(s).inserir(_persona(user_id, None))
        await s.commit()

    gravado = await _tenant_gravado(sessionmaker_, "p1")
    assert gravado == TENANT_DONO
    assert gravado != DEV_TENANT_ID


async def test_persona_criar_tambem_resolve_pelo_dono(sessionmaker_, user_id):
    """`criar` (POST /personas) segue a mesma regra de `inserir`."""
    await _seed_dono(sessionmaker_, user_id, TENANT_DONO)

    async with sessionmaker_() as s:
        criada = await SQLAlchemyPersonaRepository(s).criar(_persona(user_id, None))
        await s.commit()

    assert criada.tenant_id == TENANT_DONO
    assert await _tenant_gravado(sessionmaker_, "p1") == TENANT_DONO


async def test_persona_sem_tenant_e_sem_dono_falha_alto(sessionmaker_):
    """Dono ausente de public.users: erro explícito, nunca o tenant constante."""
    async with sessionmaker_() as s:
        with pytest.raises(TenantNaoResolvido):
            await SQLAlchemyPersonaRepository(s).inserir(_persona(USER_SEM_DONO, None))

    async with sessionmaker_() as s:
        total = (
            await s.execute(text("SELECT count(*) FROM personas.personas"))
        ).scalar()
    assert total == 0, "nada pode ter sido gravado no tenant constante"


async def test_persona_com_dono_sem_tenant_falha_alto(sessionmaker_, user_id):
    """Usuário existe mas está sem tenant — tenant não se inventa."""
    await _seed_dono(sessionmaker_, user_id, None)

    async with sessionmaker_() as s:
        with pytest.raises(TenantNaoResolvido):
            await SQLAlchemyPersonaRepository(s).inserir(_persona(user_id, None))


async def test_falha_de_resolucao_nao_aborta_a_transacao(sessionmaker_, user_id):
    """A consulta ao dono roda em SAVEPOINT: a sessão continua utilizável.

    O erro precisa vir DO SERVIDOR para valer como prova — um parâmetro que o
    driver rejeita antes de enviar não abre transação abortada, e o teste passaria
    verde com ou sem savepoint (foi o que aconteceu na primeira versão deste
    teste). Por isso `public.users` some: aí o SELECT falha no Postgres, e sem
    `begin_nested()` a transação inteira vira "current transaction is aborted" —
    derrubando a escrita seguinte por um motivo sem relação com a causa.
    """
    async with sessionmaker_() as s:
        await s.execute(text("DROP TABLE public.users CASCADE"))
        await s.commit()

    async with sessionmaker_() as s:
        repo = SQLAlchemyPersonaRepository(s)
        with pytest.raises(TenantNaoResolvido):
            await repo.inserir(_persona(user_id, None, persona_id="p0"))
        # A MESMA sessão precisa continuar escrevendo normalmente.
        await repo.inserir(_persona(user_id, TENANT_REQUEST, persona_id="p1"))
        await s.commit()

    assert await _tenant_gravado(sessionmaker_, "p1") == TENANT_REQUEST


# --- Preview ------------------------------------------------------------------

async def _tenants_de_preview(sessionmaker_) -> list[str]:
    async with sessionmaker_() as s:
        rows = (
            await s.execute(text("SELECT tenant_id FROM personas.preview_personas"))
        ).all()
    return [r[0] for r in rows]


async def test_preview_grava_o_tenant_do_request(sessionmaker_, user_id):
    await _seed_dono(sessionmaker_, user_id, TENANT_DONO)

    async with sessionmaker_() as s:
        await SQLAlchemyPreviewRepository(s).salvar(
            [{"nome_completo": "Ana"}, {"nome_completo": "Bruno"}],
            instrucoes="i",
            grupo="g",
            user_id=user_id,
            tenant_id=TENANT_REQUEST,
        )
        await s.commit()

    assert await _tenants_de_preview(sessionmaker_) == [TENANT_REQUEST] * 2


async def test_preview_sem_tenant_resolve_pelo_dono(sessionmaker_, user_id):
    await _seed_dono(sessionmaker_, user_id, TENANT_DONO)

    async with sessionmaker_() as s:
        await SQLAlchemyPreviewRepository(s).salvar(
            [{"nome_completo": "Ana"}],
            instrucoes="i",
            grupo="g",
            user_id=user_id,
            tenant_id=None,
        )
        await s.commit()

    assert await _tenants_de_preview(sessionmaker_) == [TENANT_DONO]


async def test_preview_sem_tenant_e_sem_dono_falha_alto(sessionmaker_):
    async with sessionmaker_() as s:
        with pytest.raises(TenantNaoResolvido):
            await SQLAlchemyPreviewRepository(s).salvar(
                [{"nome_completo": "Ana"}],
                instrucoes="i",
                grupo="g",
                user_id=USER_SEM_DONO,
                tenant_id=None,
            )

    assert await _tenants_de_preview(sessionmaker_) == []


# --- O tenant constante não é mais alcançável pela escrita ---------------------

async def test_nenhuma_escrita_produz_o_tenant_constante(sessionmaker_, user_id):
    """Varredura: nem persona nem preview nascem em 0000… por qualquer caminho."""
    await _seed_dono(sessionmaker_, user_id, TENANT_DONO)

    async with sessionmaker_() as s:
        await SQLAlchemyPersonaRepository(s).inserir(_persona(user_id, TENANT_REQUEST))
        await SQLAlchemyPersonaRepository(s).inserir(
            _persona(user_id, None, persona_id="p2")
        )
        await SQLAlchemyPreviewRepository(s).salvar(
            [{"nome_completo": "Ana"}], user_id=user_id, tenant_id=None
        )
        await s.commit()

    async with sessionmaker_() as s:
        no_balde_errado = (
            await s.execute(
                text(
                    "SELECT count(*) FROM personas.personas WHERE tenant_id = :t"
                ),
                {"t": DEV_TENANT_ID},
            )
        ).scalar()
        previews_errados = (
            await s.execute(
                text(
                    "SELECT count(*) FROM personas.preview_personas WHERE tenant_id = :t"
                ),
                {"t": DEV_TENANT_ID},
            )
        ).scalar()
    assert (no_balde_errado, previews_errados) == (0, 0)
