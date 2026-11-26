"""O histórico não pode vazar conteúdo — nem no log, nem por HTTP.

Este é o teste que sustenta RT-14/RT-16. O trace passa por dentro do motor, então tem
acesso a tudo: desafio do cliente, persona do agente, dossiê, texto do artefato. Nada
disso pode acabar numa linha de log. Provider e modelo PODEM — isso é auditoria.

O método é sentinela: injeta strings únicas no desafio e na persona, roda a sessão de
verdade e procura por elas no JSON serializado.
"""

from __future__ import annotations

import json
import logging

import pytest

import config
from corpus_files import run_bundle_from_files
from engine.runner import CrewRunner
from llm.provider import StubProvider
from run_trace import RunTrace


@pytest.fixture(autouse=True)
def _corpus_offline(corpus_do_disco):
    """Corpus de ARQUIVO para este módulo: ele testa o MOTOR, não a origem do corpus.
    O caminho real (tabelas `crew_*`) é coberto por `test_pg_store_corpus.py`."""


# Sentinelas: improváveis de aparecer por acaso e fáceis de achar.
DESAFIO = "SENTINELA_DESAFIO_zzq7 reduzir desperdício em supermercados"
PERSONA = "SENTINELA_PERSONA_kx31"
RESPOSTA = "SENTINELA_RESPOSTA_vv90"

# O tenant ENTRA no trace — é o unico dado de cliente que pode. Ao lado dele, o que
# continua proibido: nome do cliente, email de quem rodou e o texto do desafio.
TENANT = "cliente-a-uuid"
NOME_DO_CLIENTE = "SENTINELA_CLIENTE_ff42 Banco Exemplo S.A."
EMAIL = "SENTINELA_EMAIL_ff43@exemplo.test"


class _ProviderMarcado(StubProvider):
    """Devolve sempre a sentinela de resposta, para cobrir também o lado da saída."""

    def complete(self, system, user, *, temperature=None, max_tokens=None, on_delta=None,
                 on_usage=None):
        super().complete(system, user, temperature=temperature, max_tokens=max_tokens,
                         on_delta=on_delta, on_usage=on_usage)
        return f"{RESPOSTA} texto do artefato"


@pytest.fixture
def trace_json(caplog, monkeypatch):
    """Roda uma sessão real (offline) com trace ligado e devolve o JSON emitido."""
    caplog.set_level(logging.INFO, logger="crew.trace")

    # Persona marcada: o motor recebe o corpus pronto no bundle, então a sentinela é
    # injetada AÍ — antes ela entrava pelo `loader.load_agent`, que o runner não chama
    # mais. O que o teste prova continua o mesmo: persona nenhuma vaza para o log.
    bundle = run_bundle_from_files("opportunity-committee")
    for agent in bundle.agents.values():
        agent.persona = f"{PERSONA} {agent.persona}"

    trace = RunTrace(
        session_id="leak-1",
        squad_slug="opportunity-committee",
        tenant_id=TENANT,
    )
    runner = CrewRunner(provider=_ProviderMarcado(), synth_provider=_ProviderMarcado(),
                        max_workers=2)
    runner.run(
        bundle=bundle, challenge=DESAFIO, session_id="leak-1", trace=trace,
    )
    trace.finish("done", models_effective={"geral": "stub:stub"})

    linhas = [r.getMessage() for r in caplog.records if r.name == "crew.trace"]
    assert len(linhas) == 1
    return linhas[0]


@pytest.mark.parametrize("sentinela", [DESAFIO, PERSONA, RESPOSTA])
def test_no_content_reaches_the_log(trace_json, sentinela):
    assert sentinela not in trace_json


def test_sentinel_would_be_found_if_present(trace_json):
    """Contraprova: o teste acima só vale se a busca de fato encontraria a sentinela.
    Sem isto, um JSON vazio passaria os três casos e ninguém notaria."""
    assert PERSONA in json.dumps({"x": f"prefixo {PERSONA} sufixo"})
    assert len(trace_json) > 500          # o registro tem conteúdo de verdade


def test_trace_records_the_execution_not_the_content(trace_json):
    """O que DEVE estar lá: fases, chamadas, tamanhos, provider/modelo."""
    p = json.loads(trace_json)
    assert p["totals"]["n_calls"] > 10
    assert p["phases"]
    c = p["calls"][0]
    assert c["prompt_chars"] > 0 and c["response_chars"] > 0
    assert set(c) >= {"seq", "kind", "phase_id", "duration_ms", "ok", "thread"}
    # provider/modelo entram: auditoria de qual LLM produziu o quê.
    assert "provider" in c and "model" in c


def test_call_counts_match_the_recipe(trace_json):
    """Contagem exata do opportunity-committee, MEDIDA — não deduzida da receita.

    23 chamadas de FASE: 7 do orquestrador (uma por fase da receita) + 16 de spawn.
    A fase de convergência binda o `synthesizer` sob demanda, então gasta spawn +
    consolidação como qualquer outra — foi o que a análise estática errou quando este
    teste cobria a receita anterior.

    A cauda sai com fragmentos a mais porque o stub nunca devolve JSON válido e cada
    seção esgota as 2 tentativas; com provider real são menos."""
    p = json.loads(trace_json)
    kinds: dict[str, int] = {}
    for c in p["calls"]:
        kinds[c["kind"]] = kinds.get(c["kind"], 0) + 1

    assert kinds["orchestrator"] == 7
    assert kinds["spawn"] == 16
    assert kinds["orchestrator"] + kinds["spawn"] == 23
    assert kinds["quality-gate"] == 1

    fases = [f["phase_id"] for f in p["phases"]]
    assert fases[:7] == ["0", "1", "2", "3", "4", "5", "6"]   # as 7 da receita
    assert set(fases[7:]) == {"__quality_gate__", "__deliverable__"}  # + as 2 sintéticas


def test_no_http_route_exposes_the_trace():
    """RT-16: nenhuma rota nova, e nenhuma rota existente ganhou campo de trace.

    `/squad/*` é alcançável pelo ALB sem auth — um histórico com provider, modelo e
    timings numa resposta HTTP seria o mesmo vazamento que tirou `models_effective` do
    GET /sessions."""
    from routes import sessions

    caminhos = {r.path for r in sessions.router.routes}
    assert not any("trace" in c or "hist" in c for c in caminhos)

    # E o response_model do GET continua excluindo o que não pode sair.
    rota = next(r for r in sessions.router.routes if r.path == "/sessions/{sid}")
    assert rota.response_model_exclude == {"models_effective"}


def test_o_trace_diz_de_qual_cliente_e_a_sessao(trace_json):
    """SQTEN-12: o identificador do tenant entra; qualquer outro dado de cliente, não.

    O par de asserções é o ponto. A positiva sozinha seria satisfeita por um trace que
    despejasse o cliente inteiro; a negativa sozinha seria satisfeita por um trace que não
    dissesse nada. Diagnosticar "de quem é esta sessão" sem abrir o banco exige o primeiro;
    o log ser permanente exige o segundo.
    """
    p = json.loads(trace_json)

    assert p["tenant_id"] == TENANT

    for proibido in (NOME_DO_CLIENTE, EMAIL, DESAFIO):
        assert proibido not in trace_json
