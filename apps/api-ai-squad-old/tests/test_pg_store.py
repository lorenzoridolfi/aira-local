"""Paridade do `store` async contra Postgres real (CA-02) — marcado `pg`.

Exercita a superfície inteira do store (o que a versão SQLite cobria) contra o banco
descartável: criação idempotente, retomada, gates HITL, ajustes por fase, entregável
estruturado, reconciliação de órfãs, rename, delete em cascata, chat.

Fora do gate default (precisa de `AI_SQUAD_TEST_DB` + `-m pg`).
"""

import pytest

import store
from engine.models import PhaseArtifact

pytestmark = pytest.mark.pg

# Tenant destes casos. Eles verificam a SUPERFICIE do store (paridade com a versao
# SQLite), nao o isolamento — que tem arquivo proprio, `test_pg_store_tenant.py`, com
# duas sessoes de tenants distintos. Aqui um tenant so basta, e explicito e melhor que
# default: uma assinatura que aceitasse a omissao e como o vazamento volta.
TENANT = "tenant-dos-testes-de-store"


def _artifact(phase_id="1", name="Fase 1", primitive="synthesis") -> PhaseArtifact:
    return PhaseArtifact(
        phase_id=phase_id,
        name=name,
        primitive=primitive,
        text="conteúdo consolidado",
        contributors=["Ana", "Bruno"],
        contributors_ok=2,
        contributors_total=2,
        phase_ok=True,
    )


async def test_create_and_get_session(prepared_db):
    await store.create_session("s1", "Squad X", "ideation-workshop-v2", "desafio", TENANT, hitl=True,
                               squad_slug="innovation-crew-v3",
                               models_effective={"geral": "stub:x"})
    s = await store.get_session("s1", TENANT)
    assert s is not None
    assert s.session_id == "s1"
    assert s.squad == "Squad X"
    assert s.recipe == "ideation-workshop-v2"
    assert s.challenge == "desafio"
    assert s.status == "running"
    assert s.artifacts == []


async def test_get_missing_session_is_none(prepared_db):
    assert await store.get_session("nope", TENANT) is None


async def test_resume_info_traz_squad_e_desafio(prepared_db):
    """Sem `models`: o override por sessão saiu do contrato, e a retomada roda sempre na
    config do operador — inclusive para sessões antigas que tenham a coluna gravada."""
    await store.create_session("s2", "Squad", "r", "c", TENANT, squad_slug="slug-x")
    info = await store.get_resume_info("s2", TENANT)
    assert info == {"squad_slug": "slug-x", "challenge": "c"}


async def test_client_key_idempotency_only_counts_alive(prepared_db):
    await store.create_session("alive", "Sq", "r", "c", TENANT, client_key="k::1")
    found = await store.find_alive_by_client_key("k::1", TENANT)
    assert found == {"id": "alive", "status": "running"}
    # terminada não conta
    await store.set_status("alive", "done")
    assert await store.find_alive_by_client_key("k::1", TENANT) is None


async def test_artifacts_ordinal_and_readback(prepared_db):
    await store.create_session("s3", "Sq", "r", "c", TENANT)
    await store.add_artifact("s3", _artifact("1", "Fase 1"))
    await store.add_artifact("s3", _artifact("2", "Fase 2", primitive="debate"))
    s = await store.get_session("s3", TENANT)
    assert [a.phase_id for a in s.artifacts] == ["1", "2"]
    assert s.artifacts[0].contributors == ["Ana", "Bruno"]
    assert s.artifacts[0].contributors_ok == 2
    assert s.artifacts[0].phase_ok is True


async def test_gate_flow_awaiting_and_adjustments(prepared_db):
    await store.create_session("s4", "Sq", "r", "c", TENANT, hitl=True)
    await store.set_gate("s4", "framing", "1")
    await store.set_status("s4", "awaiting")
    s = await store.get_session("s4", TENANT)
    assert s.status == "awaiting"
    assert s.paused_gate is not None
    assert s.paused_gate.kind == "framing"
    assert s.paused_gate.phase_id == "1"

    await store.add_adjustment("s4", "1", "criérios ajustados")
    await store.add_adjustment("s4", "2", "outra fase")
    assert await store.get_adjustments("s4") == {"1": "criérios ajustados", "2": "outra fase"}

    await store.clear_gate("s4")
    await store.set_status("s4", "running")
    s2 = await store.get_session("s4", TENANT)
    assert s2.paused_gate is None
    assert s2.status == "running"


async def test_hitl_toggle(prepared_db):
    await store.create_session("s5", "Sq", "r", "c", TENANT, hitl=False)
    assert await store.get_hitl("s5") is False
    await store.set_hitl("s5", True, TENANT)
    assert await store.get_hitl("s5") is True


async def test_deliverable_html_readback(prepared_db):
    await store.create_session("s6", "Sq", "r", "c", TENANT)
    await store.set_readout("s6", "<h1>Entregável</h1>")
    await store.set_deliverable("s6", "html", degraded=True, panel_ok=3, panel_total=5,
                                data={"meta": {"titulo": "X"}})
    s = await store.get_session("s6", TENANT)
    assert s.readout_format == "html"
    assert s.deliverable is not None
    assert s.deliverable.degraded is True
    assert s.deliverable.panel_ok == 3
    assert s.deliverable.panel_total == 5
    assert s.deliverable.data == {"meta": {"titulo": "X"}}


async def test_rename_and_list(prepared_db):
    await store.create_session("s7", "Sq", "r", "primeiro", TENANT)
    assert await store.rename_session("s7", "renomeado", TENANT) is True
    assert await store.rename_session("inexistente", "x", TENANT) is False
    rows = await store.list_sessions(TENANT)
    ids = {r["id"]: r for r in rows}
    assert ids["s7"]["challenge"] == "renomeado"


async def test_list_sessions_devolve_o_slug_do_time_alem_do_nome(prepared_db):
    """⚠ REGRESSÃO REAL: o "rodar novamente" do card respondia
    `404 time 'Comitê de Oportunidades' não encontrado`.

    `squad` e `squad_slug` são coisas diferentes, e a criação grava o NOME DE EXIBIÇÃO em
    `squad` (`squad.name` do YAML). Quem identifica o time é o slug: é o que
    `POST /sessions` aceita e o que `loader.load_squad()` abre como arquivo. A listagem
    devolvia só o nome, então o front recriava a sessão mandando "Comitê de Oportunidades"
    onde se espera `opportunity-committee`.

    Nada no caminho tinha tipo errado — os dois são `str` —, então só uma asserção sobre os
    VALORES pega isto. Por isso os dois campos entram aqui com conteúdo distinguível, e a
    última linha exige que sejam diferentes entre si: com nome e slug iguais na fixture, o
    teste passaria mesmo lendo a coluna trocada.
    """
    await store.create_session(
        "s7b", "Comitê de Oportunidades", "r", "c", TENANT,
        squad_slug="opportunity-committee",
    )
    linha = {r["id"]: r for r in await store.list_sessions(TENANT)}["s7b"]

    assert linha["squad_slug"] == "opportunity-committee"
    assert linha["squad"] == "Comitê de Oportunidades"
    assert linha["squad_slug"] != linha["squad"]


async def test_list_sessions_devolve_slug_vazio_quando_a_coluna_e_nula(prepared_db):
    """A coluna é nullable no modelo. O contrato com o front é campo PRESENTE — um `None`
    atravessando viraria "undefined" na tela e o guard do card não teria o que checar.

    ⚠ O NULL entra por UPDATE, não por `create_session`: o default do parâmetro é `""`, e
    a criação grava string vazia. Escrito com a criação "sem slug", este caso passava com
    o `or ""` REMOVIDO — media o default do Python, não a coluna nula.
    """
    import db as _db
    from sqlalchemy import update
    from models import SessionORM

    await store.create_session("s7c", "Sq", "r", "c", TENANT)

    async def _anular(s):
        await s.execute(update(SessionORM).where(SessionORM.id == "s7c").values(squad_slug=None))

    await _db.write(_anular)

    linha = {r["id"]: r for r in await store.list_sessions(TENANT)}["s7c"]
    assert linha["squad_slug"] == ""


async def test_chat_roundtrip(prepared_db):
    await store.create_session("s8", "Sq", "r", "c", TENANT)
    await store.add_chat("s8", "user", "pergunta")
    await store.add_chat("s8", "assistant", "resposta")
    assert await store.get_chat("s8", TENANT) == [
        {"role": "user", "text": "pergunta"},
        {"role": "assistant", "text": "resposta"},
    ]


async def test_delete_cascades_artifacts_and_chat(prepared_db):
    await store.create_session("s9", "Sq", "r", "c", TENANT)
    await store.add_artifact("s9", _artifact())
    await store.add_chat("s9", "user", "oi")
    assert await store.delete_session("s9", TENANT) is True
    assert await store.get_session("s9", TENANT) is None
    # `None`, e não `[]`: a sessão deixou de existir. `[]` continua sendo a resposta de uma
    # sessão que existe e ainda não tem conversa — a distinção é o que a rota traduz em 404.
    assert await store.get_chat("s9", TENANT) is None
    assert await store.delete_session("s9", TENANT) is False


async def test_reconcile_interrupted_marks_running_as_error(prepared_db):
    await store.create_session("r1", "Sq", "r", "c", TENANT)
    await store.create_session("r2", "Sq", "r", "c", TENANT)
    await store.set_status("r2", "done")
    n = await store.reconcile_interrupted()
    assert n == 1
    s = await store.get_session("r1", TENANT)
    assert s.status == "error"
    assert "interrompida" in (s.error or "")


async def test_reconcile_ignores_awaiting(prepared_db):
    """Só 'running' é órfã no boot. 'awaiting' (parada num gate) não é reconciliada."""
    await store.create_session("aw", "Sq", "r", "c", TENANT)
    await store.set_status("aw", "awaiting")
    await store.reconcile_interrupted()
    s = await store.get_session("aw", TENANT)
    assert s.status == "awaiting"
