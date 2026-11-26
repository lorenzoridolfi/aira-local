"""A sessão da v2 vive nas tabelas da v1 — CA-3.

É a afirmação que sustenta a feature inteira: se o motor novo grava onde o antigo grava,
todas as rotas de leitura da v1 já servem as sessões dele — e por isso bastaram TRÊS rotas
novas em vez de dezesseis.

Exige Postgres real (`AI_SQUAD_TEST_DB`), porque o que se mede é justamente a ida ao banco;
com store dublê o teste afirmaria o dublê.

⚠ TOPOLOGIA: o worker da v2 é uma THREAD, e fala com o banco pela ponte `db.db_call`
(marshala a corrotina para o loop do app). A fixture `loop_do_app` reproduz isso — loop num
lado, chamador no outro. Chamar `db_call` de dentro do loop bateria na guarda anti-deadlock
de `src/db.py`, corretamente.
"""

from __future__ import annotations

import pytest

import db
import store
from v2.engine.models import PhaseArtifact as PhaseArtifactV2
from v2.routes import sessions as v2s

pytestmark = pytest.mark.pg

# Tenant destes casos. A sessao da v2 nasce carimbada (a rota resolve o tenant efetivo do
# chamador); aqui o worker e chamado direto, sem rota, entao o valor entra explicito. O que
# estes casos afirmam e que a sessao da v2 vive nas tabelas da v1 — e agora tambem que ela
# nasce COM tenant, condicao para as rotas de leitura da v1 a servirem.
TENANT = "tenant-da-v2"


def test_a_sessao_criada_pela_v2_e_lida_pelas_rotas_da_v1(prepared_db, loop_do_app):
    def _worker():
        # 1. A rota da v2 cria a sessão — pelo store da V1.
        db.db_call(store.create_session(
            "v2sess000001", "Comitê", "opportunity-committee", "desafio da v2", TENANT,
            hitl=False, squad_slug="opportunity-committee",
            models_effective=v2s._modelos_efetivos(),
        ))
        # 2. O worker grava uma fase produzida pelo motor do DEMO.
        artefato_do_demo = PhaseArtifactV2(
            phase_id="1", name="Enquadramento", primitive="frame-challenge",
            text="briefing", contributors=["Facilitador"],
            contributors_ok=2, contributors_total=3, phase_ok=True,
            # Campos que só o demo tem — não há coluna para eles (RN-5).
            artifact="00-briefing",
        )
        db.db_call(store.add_artifact("v2sess000001", v2s._para_v1(artefato_do_demo)))
        db.db_call(store.set_readout("v2sess000001", "<p>entregável</p>"))
        db.db_call(store.set_deliverable("v2sess000001", "html", True, 2, 3, {"titulo": "T"}))
        db.db_call(store.set_status("v2sess000001", "done"))
        # 3. E a leitura acontece pelo MESMO store que as rotas da v1 usam.
        return db.db_call(store.get_session("v2sess000001", TENANT))

    s = loop_do_app(_worker)

    assert s is not None and s.status == "done"
    assert s.challenge == "desafio da v2"
    assert s.readout_format == "html"
    assert s.deliverable.degraded is True
    assert (s.deliverable.panel_ok, s.deliverable.panel_total) == (2, 3)
    assert s.deliverable.data == {"titulo": "T"}
    # A fase do motor do demo virou artefato da v1, com a degradação preservada.
    assert len(s.artifacts) == 1
    a = s.artifacts[0]
    assert (a.phase_id, a.name, a.primitive) == ("1", "Enquadramento", "frame-challenge")
    assert (a.contributors_ok, a.contributors_total, a.phase_ok) == (2, 3, True)


def test_a_sessao_da_v2_aparece_na_listagem_da_v1(prepared_db, loop_do_app):
    def _worker():
        db.db_call(store.create_session(
            "v2sess000002", "Comitê", "opportunity-committee", "listar isto", TENANT,
            hitl=False, squad_slug="opportunity-committee", models_effective={},
        ))
        return db.db_call(store.list_sessions(TENANT))

    ids = [s["id"] for s in loop_do_app(_worker)]
    assert "v2sess000002" in ids


def test_os_campos_sem_coluna_sao_descartados_sem_quebrar(prepared_db, loop_do_app):
    """`contributions` e `artifact` do demo não têm destino nas tabelas atuais (RN-5). O
    que importa é que a ausência seja SILENCIOSA e total: nada de coluna improvisada, nada
    de exceção no meio de uma sessão."""
    v1a = v2s._para_v1(PhaseArtifactV2(
        phase_id="1", name="Fase", primitive="synthesis", text="t",
        artifact="04-refinamento",
    ))
    assert not hasattr(v1a, "artifact")
    assert not hasattr(v1a, "contributions")
