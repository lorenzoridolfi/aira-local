"""Isolamento entre tenants no store, com DUAS sessões de tenants distintos no banco.

POR QUE `-m pg`, e por que duas sessões: cada caso aqui é uma afirmação sobre um `WHERE`.
Mock de `WHERE` não prova nada — o que se verifica é que a consulta NÃO alcança a linha do
outro tenant, e só o banco responde isso. `test_pg_store.py` cobre a superfície do store com
um tenant; este arquivo cobre a fronteira entre dois.

O molde é sempre o mesmo: A e B têm uma sessão cada, com dados equivalentes, e cada função
escopada é chamada com a identidade de A contra o `sid` de B. A resposta esperada é sempre
"não existe" — nunca "existe, mas não é sua".

Nunca paralelizar: `prepared_db` faz `DROP SCHEMA crew CASCADE`.
"""

import pytest

import store
from engine.models import PhaseArtifact

pytestmark = pytest.mark.pg

TENANT_A = "cliente-a"
TENANT_B = "cliente-b"


def _artifact(phase_id="1") -> PhaseArtifact:
    return PhaseArtifact(
        phase_id=phase_id,
        name=f"Fase {phase_id}",
        primitive="synthesis",
        text="conteúdo do entregável",
        contributors=["Ana"],
        contributors_ok=1,
        contributors_total=1,
        phase_ok=True,
    )


@pytest.fixture
async def duas_sessoes(prepared_db):
    """Uma sessão para cada tenant, com desafios distinguíveis."""
    await store.create_session("sessao-de-a", "Squad", "receita", "desafio de A", TENANT_A)
    await store.create_session("sessao-de-b", "Squad", "receita", "desafio de B", TENANT_B)
    return prepared_db


# ── Leitura ────────────────────────────────────────────────────────────────

async def test_get_session_nao_alcanca_a_sessao_do_outro(duas_sessoes):
    assert (await store.get_session("sessao-de-a", TENANT_A)).challenge == "desafio de A"
    assert await store.get_session("sessao-de-b", TENANT_A) is None
    assert await store.get_session("sessao-de-a", TENANT_B) is None


async def test_get_session_sem_escopo_alcanca_qualquer_uma(duas_sessoes):
    """⚠ A versão insegura faz o que o nome diz — e este teste existe para que isso seja
    DECISÃO VERIFICADA, não descuido descoberto depois.

    É ela que o gerador SSE usa (o `EventSource` não manda header; quem autoriza é o ticket
    de uso único, cujo claim é por `sid`) e o worker em thread, já autorizado na admissão.
    """
    assert (await store.get_session_sem_escopo("sessao-de-a")).challenge == "desafio de A"
    assert (await store.get_session_sem_escopo("sessao-de-b")).challenge == "desafio de B"


async def test_list_sessions_devolve_so_as_do_tenant(duas_sessoes):
    """O vazamento mais visível: a biblioteca de sessões mostrava as de todos os clientes,
    com o texto do desafio."""
    ids_de_a = {r["id"] for r in await store.list_sessions(TENANT_A)}
    ids_de_b = {r["id"] for r in await store.list_sessions(TENANT_B)}

    assert ids_de_a == {"sessao-de-a"}
    assert ids_de_b == {"sessao-de-b"}


async def test_list_sessions_preserva_a_ordenacao_por_created_desc(prepared_db):
    """O predicado de tenant não podia custar a ordenação — é o contrato da lista.

    ⚠ Os `created` são gravados à MÃO aqui, e fora de ordem. `create_session` usa
    `datetime.now()` com precisão de SEGUNDO (`_now_iso`), então três sessões criadas no
    mesmo segundo saem com `created` idêntico e a ordem do resultado passa a ser a que o
    Postgres quiser — um teste que confiasse no relógio passaria por acidente hoje e falharia
    numa máquina mais lenta. Com valores explícitos, a afirmação é sobre o `ORDER BY`.
    """
    from sqlalchemy import update

    from models import SessionORM

    import db as _db

    for i in (1, 2, 3):
        await store.create_session(f"s{i}", "Squad", "r", f"desafio {i}", TENANT_A)

    async def _datar(s):
        for sid, quando in (
            ("s1", "2026-08-01T10:00:00"),
            ("s2", "2026-08-03T10:00:00"),
            ("s3", "2026-08-02T10:00:00"),
        ):
            await s.execute(update(SessionORM).where(SessionORM.id == sid).values(created=quando))

    await _db.write(_datar)

    rows = await store.list_sessions(TENANT_A)
    assert [r["id"] for r in rows] == ["s2", "s3", "s1"]
    assert [r["created"] for r in rows] == sorted(
        (r["created"] for r in rows), reverse=True
    )


async def test_get_resume_info_nao_atravessa_tenant(duas_sessoes):
    assert await store.get_resume_info("sessao-de-a", TENANT_A) is not None
    assert await store.get_resume_info("sessao-de-b", TENANT_A) is None


async def test_get_chat_nao_atravessa_tenant(duas_sessoes):
    """`chat` não tem `tenant_id` próprio: o escopo vem da sessão. E a distinção entre
    `None` (não é sua) e `[]` (é sua, sem conversa) é o que a rota traduz em 404 × 200."""
    await store.add_chat("sessao-de-a", "user", "pergunta de A")

    assert await store.get_chat("sessao-de-a", TENANT_A) == [
        {"role": "user", "text": "pergunta de A"}
    ]
    assert await store.get_chat("sessao-de-a", TENANT_B) is None
    assert await store.get_chat("sessao-de-b", TENANT_B) == []


# ── Escrita ────────────────────────────────────────────────────────────────

async def test_rename_de_outro_tenant_devolve_false_e_nao_altera(duas_sessoes):
    assert await store.rename_session("sessao-de-b", "invadido", TENANT_A) is False

    b = await store.get_session("sessao-de-b", TENANT_B)
    assert b.challenge == "desafio de B", "o desafio de B não pode ter sido tocado"


async def test_set_hitl_de_outro_tenant_devolve_false_e_nao_altera(duas_sessoes):
    assert await store.set_hitl("sessao-de-b", True, TENANT_A) is False
    assert await store.get_hitl("sessao-de-b") is False

    assert await store.set_hitl("sessao-de-b", True, TENANT_B) is True
    assert await store.get_hitl("sessao-de-b") is True


async def test_delete_de_outro_tenant_nao_apaga_nada(duas_sessoes):
    """⚠ O caso que pega o "404 que apaga".

    Os `DELETE` de `artifacts`/`chat` são por `session_id` (essas tabelas não têm tenant).
    Soltos, um pedido recusado devolvia `False` e AINDA levava os artefatos e o chat da
    sessão alheia junto — o pior resultado possível: destrutivo e silencioso.
    """
    await store.add_artifact("sessao-de-b", _artifact())
    await store.add_chat("sessao-de-b", "user", "conversa de B")

    assert await store.delete_session("sessao-de-b", TENANT_A) is False

    b = await store.get_session("sessao-de-b", TENANT_B)
    assert b is not None, "a sessão de B continua existindo"
    assert len(b.artifacts) == 1, "os artefatos de B continuam lá"
    assert await store.get_chat("sessao-de-b", TENANT_B) == [
        {"role": "user", "text": "conversa de B"}
    ], "o chat de B continua lá"


async def test_delete_do_proprio_tenant_apaga_em_cascata(duas_sessoes):
    """A contraprova do caso acima: com o tenant certo, a cascata continua funcionando."""
    await store.add_artifact("sessao-de-a", _artifact())
    await store.add_chat("sessao-de-a", "user", "conversa de A")

    assert await store.delete_session("sessao-de-a", TENANT_A) is True
    assert await store.get_session("sessao-de-a", TENANT_A) is None
    assert await store.get_chat("sessao-de-a", TENANT_A) is None


# ── SQTEN-09: o vetor ATIVO ────────────────────────────────────────────────

async def test_client_key_identico_em_tenants_distintos_nao_cruza(prepared_db):
    """⚠ O único vetor que NÃO depende de o atacante conhecer id nenhum.

    O front monta a chave de idempotência como `"${squad}::${challenge}"`. Dois clientes que
    rodem o mesmo time com o mesmo texto de desafio — "reduzir churn", "monetizar Open
    Finance" — chegam com `client_key` IDÊNTICO. Sem o predicado de tenant, o segundo POST
    encontrava a sessão viva do primeiro e recebia ela, com o desafio e o entregável dentro.

    A asserção é a do SQTEN-09: para B, a sessão de A com a mesma chave não existe.
    """
    chave = "squad-inovacao::reduzir o churn em 2026"
    await store.create_session("viva-de-a", "Squad", "r", "reduzir o churn em 2026", TENANT_A,
                               client_key=chave)

    assert await store.find_alive_by_client_key(chave, TENANT_A) == {
        "id": "viva-de-a",
        "status": "running",
    }
    assert await store.find_alive_by_client_key(chave, TENANT_B) is None, (
        "B não pode receber a sessão de A por colisão de client_key"
    )


async def test_client_key_do_proprio_tenant_continua_reusando(prepared_db):
    """A idempotência que o produto QUER preservar: mesmo tenant, mesma chave, sessão viva →
    devolve a existente. O predicado de tenant não podia matar o reuso legítimo."""
    chave = "squad-x::mesmo desafio"
    await store.create_session("primeira", "Squad", "r", "mesmo desafio", TENANT_A,
                               client_key=chave)

    achada = await store.find_alive_by_client_key(chave, TENANT_A)
    assert achada == {"id": "primeira", "status": "running"}

    # E, terminada, deixa de contar — comportamento preservado.
    await store.set_status("primeira", "done")
    assert await store.find_alive_by_client_key(chave, TENANT_A) is None
